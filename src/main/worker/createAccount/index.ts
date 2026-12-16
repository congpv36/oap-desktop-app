import {
  type CheckPrefixResult,
  CREATE_ACCOUNT_CHANNEL,
  type CreateAccountLoginRequest,
  type CreateAccountLoginResult,
  type CreateAccountPayload,
  type CreateAccountResult,
  type SiteSession
} from '@shared/createAccount'
import { ipcMain, type UtilityProcess, utilityProcess, type WebContents } from 'electron'

import {
  checkPrefix,
  getSiteSession,
  loginSuperSession,
  logoutSuperSession,
  refreshSuperSession
} from './superSession'
import type { CreateAccountWorkerRequest, CreateAccountWorkerResponse } from './types'
import workerPath from './worker?modulePath'

let activeWorker: UtilityProcess | null = null

const validatePayload = (payload: CreateAccountPayload) => {
  if (!payload?.auth) return 'Missing auth'
  const { accountName, loginName, password, securityCode } = payload.auth
  if (!accountName || !loginName || !password || !securityCode) return 'Missing credentials'
  if (!payload.accounts?.length) return 'No accounts to create'
  return null
}

const runInWorker = (payload: CreateAccountPayload, session: SiteSession, sender: WebContents) =>
  new Promise<CreateAccountResult>((resolve) => {
    const worker = utilityProcess.fork(workerPath, [], {
      serviceName: 'CreateAccountWorker',
      stdio: 'inherit'
    })
    activeWorker = worker

    let settled = false
    const finish = (result: CreateAccountResult) => {
      if (settled) return
      settled = true
      activeWorker = null
      resolve(result)
    }

    worker.on('message', (message: CreateAccountWorkerResponse) => {
      if (message?.type === 'status') {
        if (!sender.isDestroyed()) sender.send(CREATE_ACCOUNT_CHANNEL.status, message.event)
        return
      }
      if (message?.type !== 'done') return
      finish(message.result)
      worker.kill()
    })

    worker.once('exit', (code) => {
      finish({ success: false, message: `Worker exited unexpectedly (code ${code})` })
    })

    worker.once('spawn', () => {
      const request: CreateAccountWorkerRequest = { type: 'start', payload, session }
      worker.postMessage(request)
    })
  })

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: CreateAccountPayload
): Promise<CreateAccountResult> => {
  const error = validatePayload(payload)
  if (error) {
    console.log('[CreateAccount] Invalid payload:', error)
    return { success: false, message: error }
  }

  if (activeWorker) {
    return { success: false, message: 'Create account is already running' }
  }

  const session = getSiteSession(payload)
  if (!session) return { success: false, message: 'Please login with the Super account first' }

  return runInWorker(payload, session, event.sender)
}

const handleLogin = (
  _event: Electron.IpcMainInvokeEvent,
  request: CreateAccountLoginRequest
): Promise<CreateAccountLoginResult> => {
  if (activeWorker) {
    return Promise.resolve({ success: false, message: 'Create account is already running' })
  }
  return loginSuperSession(request)
}

const handleCheckPrefix = (
  _event: Electron.IpcMainInvokeEvent,
  account: string
): Promise<CheckPrefixResult> => checkPrefix(account)

const handleRefresh = (): Promise<CreateAccountLoginResult> => {
  if (activeWorker) {
    return Promise.resolve({ success: false, message: 'Create account is already running' })
  }
  return refreshSuperSession()
}

const handleLogout = () => {
  if (!activeWorker) logoutSuperSession()
}

const handleStop = () => {
  if (!activeWorker) return
  const request: CreateAccountWorkerRequest = { type: 'stop' }
  activeWorker.postMessage(request)
}

export const stopCreateAccountWorker = () => {
  activeWorker?.kill()
  activeWorker = null
}

export const registerCreateAccountHandlers = () => {
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.start)
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.stop)
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.login)
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.logout)
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.checkPrefix)
  ipcMain.removeHandler(CREATE_ACCOUNT_CHANNEL.refresh)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.start, handleStart)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.stop, handleStop)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.login, handleLogin)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.logout, handleLogout)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.checkPrefix, handleCheckPrefix)
  ipcMain.handle(CREATE_ACCOUNT_CHANNEL.refresh, handleRefresh)
}
