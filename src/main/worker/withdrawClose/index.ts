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
import { createMasterQueue, type MasterQueue } from './masterQueue'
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
const LOGOUT_BATCH = 5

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
  const orphan = payload.items.find((item) => item.superId && !superIds.has(item.superId))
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

const locateMaster = async (session: SiteSession, item: WithdrawCloseItem) => {
  if (session.banker === '3IN1BET') {
    const master = await locateThreeInOneMaster(session.site, item.master)
    return (
      master &&
      ((reporter: MasterReporter) => processThreeInOneMaster(session.site, item, master, reporter))
    )
  }
  const master = await locateViva88Master(session.site, item.master)
  return (
    master &&
    ((reporter: MasterReporter) =>
      processViva88Master(session.site, session.upline, item, master, reporter))
  )
}

const processMaster = async (
  item: WithdrawCloseItem,
  process: (reporter: MasterReporter) => Promise<void>,
  emit: Emit
) => {
  const log: MasterLog = { closed: false, accounts: [] }
  const reporter: MasterReporter = {
    log,
    report: (status, message) => emit({ id: item.id, status, message, log: structuredClone(log) }),
    skip: (status, message) => emit({ id: item.id, status, message })
  }

  reporter.report('processing')
  try {
    await process(reporter)
  } catch (error) {
    if (error instanceof StopError) reporter.report('stopped')
    else if (error instanceof DuplicateMasterError) {
      emit({ id: item.id, status: 'failed', message: error.message, retryable: false })
    } else reporter.report('failed', errorText(error))
  }
}

const reportUnresolved = (queue: MasterQueue, emit: Emit) => {
  for (const { id, message, retryable } of queue.remaining()) {
    if (control.stopRequested) emit({ id, status: 'stopped' })
    else if (message) emit({ id, status: 'failed', message, retryable })
    else emit({ id, status: 'not_found' })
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

const logoutAll = async (sessions: SiteSession[]) => {
  for (let index = 0; index < sessions.length; index += LOGOUT_BATCH) {
    await Promise.all(sessions.slice(index, index + LOGOUT_BATCH).map(logoutSession))
  }
}

const refreshSession = async (session: SiteSession) => {
  if (Date.now() - session.checkedAt < ALIVE_CHECK_MS) return session
  if (await isAlive(session)) {
    session.checkedAt = Date.now()
    return session
  }
  console.log(
    `[WithdrawClose] ${session.banker} super ${session.auth.loginName} expired, logging in again`
  )
  return openSession(session.banker, session.auth)
}

const processQueue = async (
  banker: Banker,
  queue: MasterQueue,
  sessions: Map<string, SiteSession>,
  emit: Emit,
  emitSuper: EmitSuper
) => {
  const failSuper = ({ id, loginName }: WithdrawCloseSuper, error: unknown) => {
    const message = errorText(error)
    console.log(`[WithdrawClose] ${banker} super ${loginName} login failed:`, message)
    queue.failed(id, message)
    emitSuper({ id, state: 'failed', message })
  }

  const login = async (superItem: WithdrawCloseSuper) => {
    emitSuper({ id: superItem.id, state: 'logging_in' })
    try {
      const session = await openSession(banker, credentialsOf(superItem))
      sessions.set(superItem.id, session)
      queue.opened(superItem.id, session.upline)
      console.log(`[WithdrawClose] ${banker} super ${session.upline} logged in`)
      emitSuper({ id: superItem.id, state: 'ready', accountName: session.upline })
    } catch (error) {
      failSuper(superItem, error)
    }
  }

  const visitSuper = async (
    superItem: WithdrawCloseSuper,
    current: SiteSession,
    items: WithdrawCloseItem[]
  ) => {
    let session = current
    let processedLast = false
    for (const [index, item] of items.entries()) {
      if (index > 0) {
        await wait(processedLast ? WITHDRAW_CLOSE_GAP.master : WITHDRAW_CLOSE_GAP.read)
      }
      if (control.stopRequested) return
      processedLast = false

      try {
        session = await refreshSession(session)
        sessions.set(superItem.id, session)
      } catch (error) {
        failSuper(superItem, error)
        return
      }

      emit({ id: item.id, status: 'processing' })
      let process: Awaited<ReturnType<typeof locateMaster>> = null
      try {
        process = await locateMaster(session, item)
        if (!process) queue.missed(item, superItem.id)
      } catch (error) {
        queue.lookupFailed(item, superItem, error)
      }
      if (!process) {
        emit({ id: item.id, status: 'pending' })
        continue
      }

      queue.found(item)
      emit({ id: item.id, status: 'processing', superId: superItem.id })
      await processMaster(item, process, emit)
      processedLast = true
    }
  }

  let started = false
  let justLoggedIn: string | null = null
  for (let visit = queue.next(); visit; visit = queue.next()) {
    const { superItem, items } = visit
    if (started && justLoggedIn !== superItem.id) await wait(WITHDRAW_CLOSE_GAP.master)
    if (control.stopRequested) return
    started = true
    justLoggedIn = null

    const session = sessions.get(superItem.id)
    if (session) await visitSuper(superItem, session, items)
    else {
      await login(superItem)
      justLoggedIn = superItem.id
    }
    if (control.stopRequested) return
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

  const queue = createMasterQueue(payload.supers, payload.items)
  const sessions = new Map<string, SiteSession>()

  running = true
  control.stopRequested = false
  control.scale = paceScale(payload.paceLevel)
  try {
    await processQueue(payload.banker as Banker, queue, sessions, emit, emitSuper)
    reportUnresolved(queue, emit)
    return { success: true, stopped: control.stopRequested }
  } finally {
    await logoutAll([...sessions.values()])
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
