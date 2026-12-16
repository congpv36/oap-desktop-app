import {
  CHANGE_PASSWORD_BANKERS,
  CHANGE_PASSWORD_CHANNEL,
  type ChangePasswordPayload,
  type ChangePasswordResult
} from '@shared/changePassword'
import { ipcMain, type UtilityProcess, utilityProcess, type WebContents } from 'electron'

import type { ChangePasswordWorkerRequest, ChangePasswordWorkerResponse } from './types'
import workerPath from './worker?modulePath'

let activeWorker: UtilityProcess | null = null

const validatePayload = (payload: ChangePasswordPayload) => {
  if (!CHANGE_PASSWORD_BANKERS.includes(payload?.banker)) {
    return `Banker ${payload?.banker} is not supported`
  }
  if (!payload.items?.length) return 'No members to change password'
  const invalid = payload.items.find(
    (item) => !item.account?.trim() || !item.oldPassword || !item.newPassword
  )
  if (invalid) return `Missing account or password (${invalid.account || 'empty'})`
  return null
}

const runInWorker = (payload: ChangePasswordPayload, sender: WebContents) =>
  new Promise<ChangePasswordResult>((resolve) => {
    const worker = utilityProcess.fork(workerPath, [], {
      serviceName: 'ChangePasswordWorker',
      stdio: 'inherit'
    })
    activeWorker = worker

    let settled = false
    const finish = (result: ChangePasswordResult) => {
      if (settled) return
      settled = true
      activeWorker = null
      resolve(result)
    }

    worker.on('message', (message: ChangePasswordWorkerResponse) => {
      if (message?.type === 'status') {
        if (!sender.isDestroyed()) sender.send(CHANGE_PASSWORD_CHANNEL.status, message.event)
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
      const request: ChangePasswordWorkerRequest = { type: 'start', payload }
      worker.postMessage(request)
    })
  })

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: ChangePasswordPayload
): Promise<ChangePasswordResult> => {
  const error = validatePayload(payload)
  if (error) {
    console.log('[ChangePassword] Invalid payload:', error)
    return { success: false, message: error }
  }
  if (activeWorker) return { success: false, message: 'Change password is already running' }
  return runInWorker(payload, event.sender)
}

const handleStop = () => {
  if (!activeWorker) return
  const request: ChangePasswordWorkerRequest = { type: 'stop' }
  activeWorker.postMessage(request)
}

export const stopChangePasswordWorker = () => {
  activeWorker?.kill()
  activeWorker = null
}

export const registerChangePasswordHandlers = () => {
  ipcMain.removeHandler(CHANGE_PASSWORD_CHANNEL.start)
  ipcMain.removeHandler(CHANGE_PASSWORD_CHANNEL.stop)
  ipcMain.handle(CHANGE_PASSWORD_CHANNEL.start, handleStart)
  ipcMain.handle(CHANGE_PASSWORD_CHANNEL.stop, handleStop)
}
