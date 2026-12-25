import {
  checkNewValue,
  MAX_CREDENTIAL_SUPERS,
  SUPER_CREDENTIAL_BANKERS,
  SUPER_CREDENTIAL_CHANNEL,
  SUPER_CREDENTIAL_MODES,
  type SuperCredentialPayload,
  type SuperCredentialResult
} from '@shared/superCredential'
import { ipcMain, type UtilityProcess, utilityProcess, type WebContents } from 'electron'

import type { SuperCredentialWorkerRequest, SuperCredentialWorkerResponse } from './types'
import workerPath from './worker?modulePath'

let activeWorker: UtilityProcess | null = null

const validatePayload = (payload: SuperCredentialPayload) => {
  if (!SUPER_CREDENTIAL_BANKERS.includes(payload?.banker)) {
    return `Banker ${payload?.banker} is not supported`
  }
  if (!SUPER_CREDENTIAL_MODES.includes(payload?.mode))
    return `Mode ${payload?.mode} is not supported`
  if (!payload.items?.length) return 'No supers to process'
  if (payload.items.length > MAX_CREDENTIAL_SUPERS) {
    return `At most ${MAX_CREDENTIAL_SUPERS} supers per run`
  }
  const missing = payload.items.find(
    (item) => !item.loginName?.trim() || !item.password || !item.securityCode
  )
  if (missing) return `Missing login, password or security code (${missing.loginName || 'empty'})`
  const invalid = payload.items.find((item) => checkNewValue(payload.banker, payload.mode, item))
  if (invalid) return `Invalid new ${payload.mode} for ${invalid.loginName}`
  return null
}

const runInWorker = (payload: SuperCredentialPayload, sender: WebContents) =>
  new Promise<SuperCredentialResult>((resolve) => {
    const worker = utilityProcess.fork(workerPath, [], {
      serviceName: 'SuperCredentialWorker',
      stdio: 'inherit'
    })
    activeWorker = worker

    let settled = false
    const finish = (result: SuperCredentialResult) => {
      if (settled) return
      settled = true
      activeWorker = null
      resolve(result)
    }

    worker.on('message', (message: SuperCredentialWorkerResponse) => {
      if (message?.type === 'status') {
        if (!sender.isDestroyed()) sender.send(SUPER_CREDENTIAL_CHANNEL.status, message.event)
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
      const request: SuperCredentialWorkerRequest = { type: 'start', payload }
      worker.postMessage(request)
    })
  })

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: SuperCredentialPayload
): Promise<SuperCredentialResult> => {
  const error = validatePayload(payload)
  if (error) {
    console.log('[SuperCredential] Invalid payload:', error)
    return { success: false, message: error }
  }
  if (activeWorker)
    return { success: false, message: 'Super password/code change is already running' }
  return runInWorker(payload, event.sender)
}

const handleStop = () => {
  if (!activeWorker) return
  const request: SuperCredentialWorkerRequest = { type: 'stop' }
  activeWorker.postMessage(request)
}

export const stopSuperCredentialWorker = () => {
  activeWorker?.kill()
  activeWorker = null
}

export const registerSuperCredentialHandlers = () => {
  ipcMain.removeHandler(SUPER_CREDENTIAL_CHANNEL.start)
  ipcMain.removeHandler(SUPER_CREDENTIAL_CHANNEL.stop)
  ipcMain.handle(SUPER_CREDENTIAL_CHANNEL.start, handleStart)
  ipcMain.handle(SUPER_CREDENTIAL_CHANNEL.stop, handleStop)
}
