import type { CreateAccountCredentials } from '@shared/createAccount'
import { paceScale } from '@shared/pacing'
import {
  type MasterLog,
  MAX_WITHDRAW_SUPERS,
  WITHDRAW_CLOSE_BANKERS,
  WITHDRAW_CLOSE_CHANNEL,
  WITHDRAW_CLOSE_GAP,
  type WithdrawCloseItem,
  type WithdrawClosePayload,
  type WithdrawCloseResult,
  type WithdrawCloseStatusEvent,
  type WithdrawCloseSuper,
  type WithdrawCloseSuperEvent
} from '@shared/withdrawClose'
import { ipcMain, type WebContents } from 'electron'

import {
  type AgentSession,
  isSessionAlive as isThreeInOneAlive
} from '../createAccount/threeInOne/auth'
import { loginSuper as loginThreeInOneSuper } from '../createAccount/threeInOne/superLogin'
import { isSessionAlive as isViva88Alive } from '../createAccount/viva88/auth'
import { loginSuper as loginViva88Super } from '../createAccount/viva88/superLogin'
import { control, errorText, type MasterReporter, StopError, wait } from './control'
import { DuplicateMasterError, logout as logoutThreeInOne } from './threeInOne'
import { locateThreeInOneMaster, processThreeInOneMaster } from './threeInOneFlow'
import type { ViVaSession } from './viva88'
import { locateViva88Master, processViva88Master } from './viva88Flow'

type Banker = 'VIVA88' | '3IN1BET'

type SiteSession = { auth: CreateAccountCredentials; upline: string; checkedAt: number } & (
  | { banker: 'VIVA88'; site: ViVaSession }
  | { banker: '3IN1BET'; site: AgentSession }
)

const ALIVE_CHECK_MS = 120_000

let running = false

const isBanker = (banker: string): banker is Banker => WITHDRAW_CLOSE_BANKERS.includes(banker)

const openSession = async (
  banker: Banker,
  auth: CreateAccountCredentials
): Promise<SiteSession> => {
  const checkedAt = Date.now()
  if (banker === '3IN1BET') {
    const superSession = await loginThreeInOneSuper(auth)
    return {
      banker,
      auth,
      checkedAt,
      upline: superSession.upline,
      site: { session: superSession.session, origin: superSession.origin }
    }
  }
  const superSession = await loginViva88Super(auth)
  return {
    banker,
    auth,
    checkedAt,
    upline: superSession.upline,
    site: {
      session: superSession.session,
      origin: superSession.origin,
      custId: superSession.custId,
      securityCode: auth.securityCode
    }
  }
}

const isAlive = (current: SiteSession) =>
  current.banker === '3IN1BET' ? isThreeInOneAlive(current.site) : isViva88Alive(current.site)

const validatePayload = (payload: WithdrawClosePayload) => {
  if (!isBanker(payload?.banker)) return `Banker ${payload?.banker} is not supported`
  if (payload.level !== 'super') return `Level ${payload.level} is not supported yet`
  if (!payload.supers?.length) return 'No super accounts'
  if (payload.supers.length > MAX_WITHDRAW_SUPERS) {
    return `At most ${MAX_WITHDRAW_SUPERS} super accounts per run`
  }
  const invalid = payload.supers.find(
    (item) => !item.loginName?.trim() || !item.password || !item.securityCode?.trim()
  )
  if (invalid) {
    return `Missing login name, password or security code (${invalid.loginName || 'empty'})`
  }
  if (!payload.items?.length) return 'No master accounts'
  const superIds = new Set(payload.supers.map((item) => item.id))
  const orphan = payload.items.find((item) => !superIds.has(item.superId))
  if (orphan) return `Master ${orphan.master} has no Super account in the Super list`
  return null
}

type Emit = (event: WithdrawCloseStatusEvent) => void
type EmitSuper = (event: WithdrawCloseSuperEvent) => void

const credentialsOf = (item: WithdrawCloseSuper): CreateAccountCredentials => ({
  loginName: item.loginName.trim(),
  password: item.password,
  securityCode: item.securityCode.trim()
})

const processMaster = async (session: SiteSession, item: WithdrawCloseItem, emit: Emit) => {
  const log: MasterLog = { closed: false, accounts: [] }
  const reporter: MasterReporter = {
    log,
    report: (status, message) => emit({ id: item.id, status, message, log: structuredClone(log) }),
    skip: (status, message) => emit({ id: item.id, status, message })
  }

  reporter.report('processing')
  try {
    if (session.banker === '3IN1BET') {
      const master = await locateThreeInOneMaster(session.site, item.master)
      if (master) await processThreeInOneMaster(session.site, item, master, reporter)
      else reporter.skip('not_found')
      return
    }
    const master = await locateViva88Master(session.site, item.master)
    if (master) await processViva88Master(session.site, session.upline, item, master, reporter)
    else reporter.skip('not_found')
  } catch (error) {
    if (error instanceof StopError) reporter.report('stopped')
    else if (error instanceof DuplicateMasterError) {
      emit({ id: item.id, status: 'failed', message: error.message, retryable: false })
    } else reporter.report('failed', errorText(error))
  }
}

const logoutSession = async (session: SiteSession) => {
  if (session.banker !== '3IN1BET') return
  try {
    await logoutThreeInOne(session.site)
    console.log(`[WithdrawClose] 3IN1BET super ${session.upline} logged out`)
  } catch (error) {
    console.log('[WithdrawClose] 3IN1BET logout failed:', errorText(error))
  }
}

const processSuper = async (
  banker: Banker,
  superItem: WithdrawCloseSuper,
  items: WithdrawCloseItem[],
  emit: Emit,
  emitSuper: EmitSuper
) => {
  const auth = credentialsOf(superItem)
  emitSuper({ id: superItem.id, state: 'logging_in' })
  let session: SiteSession
  try {
    session = await openSession(banker, auth)
  } catch (error) {
    const message = errorText(error)
    console.log(`[WithdrawClose] ${banker} super ${auth.loginName} login failed:`, message)
    emitSuper({ id: superItem.id, state: 'failed', message })
    items.forEach((item) =>
      emit({ id: item.id, status: 'failed', message: `Super login failed: ${message}` })
    )
    return
  }
  console.log(`[WithdrawClose] ${banker} super ${session.upline} logged in`)
  emitSuper({ id: superItem.id, state: 'ready', accountName: session.upline })

  const ensureAlive = async () => {
    if (Date.now() - session.checkedAt < ALIVE_CHECK_MS) return session
    if (await isAlive(session)) {
      session.checkedAt = Date.now()
      return session
    }
    console.log(`[WithdrawClose] ${banker} super ${auth.loginName} expired, logging in again`)
    session = await openSession(banker, auth)
    return session
  }

  try {
    for (const [index, item] of items.entries()) {
      if (index > 0) await wait(WITHDRAW_CLOSE_GAP.master)
      if (control.stopRequested) {
        emit({ id: item.id, status: 'stopped' })
        continue
      }
      try {
        await processMaster(await ensureAlive(), item, emit)
      } catch (error) {
        emit({ id: item.id, status: 'failed', message: errorText(error) })
      }
    }
  } finally {
    await logoutSession(session)
  }
}

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: WithdrawClosePayload
): Promise<WithdrawCloseResult> => {
  if (running) return { success: false, message: 'Withdraw & close is already running' }
  const error = validatePayload(payload)
  if (error) {
    console.log('[WithdrawClose] Invalid payload:', error)
    return { success: false, message: error }
  }

  const sender: WebContents = event.sender
  const emit: Emit = (status) => {
    if (!sender.isDestroyed()) sender.send(WITHDRAW_CLOSE_CHANNEL.status, status)
  }
  const emitSuper: EmitSuper = (status) => {
    if (!sender.isDestroyed()) sender.send(WITHDRAW_CLOSE_CHANNEL.superStatus, status)
  }

  const groups = payload.supers
    .map((superItem) => ({
      superItem,
      items: payload.items.filter((item) => item.superId === superItem.id)
    }))
    .filter((group) => group.items.length > 0)

  running = true
  control.stopRequested = false
  control.scale = paceScale(payload.paceLevel)
  try {
    for (const [index, { superItem, items }] of groups.entries()) {
      if (index > 0) await wait(WITHDRAW_CLOSE_GAP.master)
      if (control.stopRequested) {
        items.forEach((item) => emit({ id: item.id, status: 'stopped' }))
        continue
      }
      await processSuper(payload.banker as Banker, superItem, items, emit, emitSuper)
    }
    return { success: true, stopped: control.stopRequested }
  } finally {
    running = false
    control.stopRequested = false
  }
}

const handleStop = () => {
  if (running) control.stopRequested = true
}

export const registerWithdrawCloseHandlers = () => {
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.start)
  ipcMain.removeHandler(WITHDRAW_CLOSE_CHANNEL.stop)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.start, handleStart)
  ipcMain.handle(WITHDRAW_CLOSE_CHANNEL.stop, handleStop)
}
