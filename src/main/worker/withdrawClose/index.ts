import type { CreateAccountCredentials } from '@shared/createAccount'
import { paceScale } from '@shared/pacing'
import {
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
import {
  type AgentSession,
  isSessionAlive as isThreeInOneAlive
} from '../createAccount/threeInOne/auth'
import { loginSuper as loginThreeInOneSuper } from '../createAccount/threeInOne/superLogin'
import { isSessionAlive as isViva88Alive } from '../createAccount/viva88/auth'
import { loginSuper as loginViva88Super } from '../createAccount/viva88/superLogin'
import { control, errorText, type MasterReporter, StopError, wait } from './control'
import { DuplicateMasterError, logout as logoutThreeInOne } from './threeInOne'
import { processThreeInOneMaster } from './threeInOneFlow'
import type { ViVaSession } from './viva88'
import { processViva88Master } from './viva88Flow'

type ActiveSession = { auth: CreateAccountCredentials; upline: string } & (
  | { banker: 'VIVA88'; site: ViVaSession }
  | { banker: '3IN1BET'; site: AgentSession }
)

let active: ActiveSession | null = null
let attempt = 0
let running = false

const openSession = async (
  banker: ActiveSession['banker'],
  auth: CreateAccountCredentials
): Promise<ActiveSession> => {
  if (banker === '3IN1BET') {
    const superSession = await loginThreeInOneSuper(auth)
    return {
      banker,
      auth,
      upline: superSession.upline,
      site: { session: superSession.session, origin: superSession.origin }
    }
  }
  const superSession = await loginViva88Super(auth)
  return {
    banker,
    auth,
    upline: superSession.upline,
    site: {
      session: superSession.session,
      origin: superSession.origin,
      custId: superSession.custId,
      securityCode: auth.securityCode
    }
  }
}

const isAlive = (current: ActiveSession) =>
  current.banker === '3IN1BET' ? isThreeInOneAlive(current.site) : isViva88Alive(current.site)

const isBanker = (banker: string): banker is ActiveSession['banker'] =>
  WITHDRAW_CLOSE_BANKERS.includes(banker)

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

  if (!isBanker(request.banker)) {
    return { success: false, message: `Banker ${request.banker} is not supported` }
  }
  if (request.level !== 'super') {
    return { success: false, message: `Level ${request.level} is not supported yet` }
  }

  try {
    const session = await openSession(request.banker, request.auth)
    if (current !== attempt) return { success: false, message: 'Login was cancelled' }
    active = session
    console.log(`[WithdrawClose] ${session.banker} super ${session.upline} logged in`)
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
  if (await isAlive(active)) return active
  console.log(`[WithdrawClose] ${active.banker} super session expired, logging in again`)
  active = await openSession(active.banker, active.auth)
  return active
}

const processMaster = async (
  item: WithdrawCloseItem,
  emit: (event: WithdrawCloseStatusEvent) => void
) => {
  const log: MasterLog = { closed: false, accounts: [] }
  const reporter: MasterReporter = {
    log,
    report: (status, message) => emit({ id: item.id, status, message, log: structuredClone(log) }),
    skip: (status, message) => emit({ id: item.id, status, message })
  }

  reporter.report('processing')
  try {
    const current = await ensureAlive()
    if (current.banker === '3IN1BET') await processThreeInOneMaster(current.site, item, reporter)
    else await processViva88Master(current.site, current.upline, item, reporter)
  } catch (error) {
    if (error instanceof StopError) reporter.report('stopped')
    else if (error instanceof DuplicateMasterError) {
      emit({ id: item.id, status: 'failed', message: error.message, retryable: false })
    } else reporter.report('failed', errorText(error))
  }
}

const finishRun = async () => {
  if (active?.banker !== '3IN1BET') return
  try {
    await logoutThreeInOne(active.site)
    console.log(`[WithdrawClose] 3IN1BET super ${active.upline} logged out`)
  } catch (error) {
    console.log('[WithdrawClose] 3IN1BET logout failed:', errorText(error))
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
  control.stopRequested = false
  control.scale = paceScale(payload.paceLevel)
  try {
    for (const [index, item] of payload.items.entries()) {
      if (index > 0) await wait(WITHDRAW_CLOSE_GAP.master)
      if (control.stopRequested) {
        emit({ id: item.id, status: 'stopped' })
        continue
      }
      await processMaster(item, emit)
    }
    return { success: true, stopped: control.stopRequested }
  } finally {
    await finishRun()
    running = false
    control.stopRequested = false
  }
}

const handleStop = () => {
  if (running) control.stopRequested = true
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
