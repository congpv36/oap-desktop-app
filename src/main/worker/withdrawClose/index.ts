import type { CreateAccountCredentials } from '@shared/createAccount'
import { type PaceRange, paceScale } from '@shared/pacing'
import {
  type DownlineLog,
  type MasterLog,
  WITHDRAW_CLOSE_BANKERS,
  WITHDRAW_CLOSE_CHANNEL,
  WITHDRAW_CLOSE_GAP,
  type WithdrawCloseItem,
  type WithdrawCloseLoginRequest,
  type WithdrawCloseLoginResult,
  type WithdrawClosePayload,
  type WithdrawCloseResult,
  type WithdrawCloseStatusEvent
} from '@shared/withdrawClose'
import { ipcMain, type WebContents } from 'electron'

import { FieldError } from '../createAccount/errors'
import { sleep } from '../createAccount/http'
import { isSessionAlive } from '../createAccount/viva88/auth'
import { loginSuper } from '../createAccount/viva88/superLogin'
import {
  closeAccount,
  type CreditRow,
  findMaster,
  listDownlines,
  ROLE_OF,
  type ViVaSession,
  withdrawCredit
} from './viva88'

const STOP_POLL = 200

interface ActiveSession extends ViVaSession {
  auth: CreateAccountCredentials
  upline: string
}

let active: ActiveSession | null = null
let attempt = 0
let running = false
let stopRequested = false
let scale = 1

class StopError extends Error {
  constructor() {
    super('Stopped')
    this.name = 'StopError'
  }
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const wait = async ([low, high]: PaceRange) => {
  const until = Date.now() + (low + Math.random() * (high - low)) * scale
  while (!stopRequested && Date.now() < until) {
    await sleep(Math.min(STOP_POLL, until - Date.now()))
  }
}

const gap = () => wait(WITHDRAW_CLOSE_GAP.action)

const checkStop = () => {
  if (stopRequested) throw new StopError()
}

const openSession = async (auth: CreateAccountCredentials) => {
  const superSession = await loginSuper(auth)
  return {
    session: superSession.session,
    origin: superSession.origin,
    custId: superSession.custId,
    securityCode: auth.securityCode,
    upline: superSession.upline,
    auth
  }
}

const handleLogout = () => {
  if (running) return
  attempt++
  active = null
}

const handleLogin = async (
  _event: Electron.IpcMainInvokeEvent,
  request: WithdrawCloseLoginRequest
): Promise<WithdrawCloseLoginResult> => {
  if (running) return { success: false, message: 'Withdraw & close is running' }
  handleLogout()
  const current = attempt

  if (!WITHDRAW_CLOSE_BANKERS.includes(request.banker)) {
    return { success: false, message: `Banker ${request.banker} is not supported` }
  }
  if (request.level !== 'super') {
    return { success: false, message: `Level ${request.level} is not supported yet` }
  }

  try {
    const session = await openSession(request.auth)
    if (current !== attempt) return { success: false, message: 'Login was cancelled' }
    active = session
    console.log(`[WithdrawClose] Super ${session.upline} logged in`)
    return { success: true, accountName: session.upline }
  } catch (error) {
    const message = errorText(error)
    console.log('[WithdrawClose] Super login failed:', message)
    return {
      success: false,
      message,
      field: error instanceof FieldError ? error.field : undefined
    }
  }
}

const ensureAlive = async () => {
  if (!active) throw new Error('Please login with the Super account first')
  if (await isSessionAlive(active)) return active
  console.log('[WithdrawClose] Super session expired, logging in again')
  active = await openSession(active.auth)
  return active
}

const processMaster = async (
  item: WithdrawCloseItem,
  emit: (event: WithdrawCloseStatusEvent) => void
) => {
  const log: MasterLog = { closed: false, accounts: [] }
  const report = (status: WithdrawCloseStatusEvent['status'], message?: string) =>
    emit({ id: item.id, status, message, log: structuredClone(log) })

  report('processing')
  try {
    const site = await ensureAlive()
    const master = await findMaster(site, item.master.trim())
    if (!master) {
      console.log(`[WithdrawClose] Master ${item.master} not found under ${site.upline}`)
      emit({ id: item.id, status: 'not_found' })
      return
    }

    if (master.closed && !item.closedByRun) {
      console.log(`[WithdrawClose] Master ${master.username} is already closed, skipped`)
      emit({ id: item.id, status: 'already_closed' })
      return
    }

    if (!master.closed) {
      checkStop()
      await closeAccount(site, master)
      await gap()
    }
    log.closed = true
    report('processing')

    const tree: { row: CreditRow; parent: string }[] = []
    const agents = await listDownlines(site, master)
    for (const agent of agents) {
      checkStop()
      await wait(WITHDRAW_CLOSE_GAP.read)
      const members = await listDownlines(site, agent)
      members.forEach((member) => tree.push({ row: member, parent: agent.username }))
      tree.push({ row: agent, parent: master.username })
    }
    tree.push({ row: master, parent: site.upline })

    log.accounts = tree.map<DownlineLog>(({ row, parent }) => ({
      account: row.username,
      role: ROLE_OF[row.roleId] ?? 'member',
      parent,
      credit: row.credit,
      result: 'pending'
    }))
    report('processing')

    let failed = 0
    for (const [index, { row }] of tree.entries()) {
      checkStop()
      const entry = log.accounts[index]
      try {
        const withdrawn = row.credit === 0 ? 0 : await withdrawCredit(site, row)
        entry.credit = withdrawn || entry.credit
        entry.result = withdrawn ? 'withdrawn' : 'zero'
        if (withdrawn) await gap()
      } catch (error) {
        failed++
        entry.result = 'failed'
        entry.message = errorText(error)
      }
      report('processing')
    }

    if (failed) report('failed', `${failed} accounts could not be withdrawn`)
    else report('success')
  } catch (error) {
    if (error instanceof StopError) report('stopped')
    else report('failed', errorText(error))
  }
}

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: WithdrawClosePayload
): Promise<WithdrawCloseResult> => {
  if (running) return { success: false, message: 'Withdraw & close is already running' }
  if (!active) return { success: false, message: 'Please login with the Super account first' }
  if (!payload?.items?.length) return { success: false, message: 'No master accounts' }

  const sender: WebContents = event.sender
  const emit = (status: WithdrawCloseStatusEvent) => {
    if (!sender.isDestroyed()) sender.send(WITHDRAW_CLOSE_CHANNEL.status, status)
  }

  running = true
  stopRequested = false
  scale = paceScale(payload.paceLevel)
  try {
    for (const [index, item] of payload.items.entries()) {
      if (index > 0) await wait(WITHDRAW_CLOSE_GAP.master)
      if (stopRequested) {
        emit({ id: item.id, status: 'stopped' })
        continue
      }
      await processMaster(item, emit)
    }
    return { success: true, stopped: stopRequested }
  } finally {
    running = false
    stopRequested = false
  }
}

const handleStop = () => {
  if (running) stopRequested = true
}

export const registerWithdrawCloseHandlers = () => {
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.login)
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.logout)
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.start)
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.stop)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.login, handleLogin)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.logout, handleLogout)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.start, handleStart)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.stop, handleStop)
}
