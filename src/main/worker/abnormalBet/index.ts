import { promises as fs } from 'fs'
import { join } from 'path'

import {
  ABNORMAL_BET_CHANNEL,
  type AbnormalBetPayload,
  type AbnormalBetResult,
  type AbnormalExportInput,
  type AbnormalExportResult,
  filterError,
  isAbnormal,
  MAX_ABNORMAL_SUPERS,
  summarizeBySuper,
  TICKET_COLUMNS,
  toDayFirst
} from '@shared/abnormalBet'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  type UtilityProcess,
  utilityProcess,
  type WebContents
} from 'electron'

import type { AbnormalBetWorkerRequest, AbnormalBetWorkerResponse } from './types'
import workerPath from './worker?modulePath'
import { buildXlsx, type XlsxCell, type XlsxSheet } from './xlsx'

let activeWorker: UtilityProcess | null = null

const validatePayload = (payload: AbnormalBetPayload) => {
  if (!payload?.supers?.length) return 'No super accounts to check'
  const invalidFilter = filterError(payload.filter)
  if (invalidFilter) return `Invalid filter: ${invalidFilter}`
  if (payload.supers.length > MAX_ABNORMAL_SUPERS) {
    return `At most ${MAX_ABNORMAL_SUPERS} super accounts per run`
  }
  const invalid = payload.supers.find(
    (item) => !item.loginName?.trim() || !item.password || !item.securityCode?.trim()
  )
  if (invalid) {
    return `Missing login name, password or security code (${invalid.loginName || 'empty'})`
  }
  return null
}

const runInWorker = (payload: AbnormalBetPayload, sender: WebContents) =>
  new Promise<AbnormalBetResult>((resolve) => {
    const worker = utilityProcess.fork(workerPath, [], {
      serviceName: 'AbnormalBetWorker',
      stdio: 'inherit'
    })
    activeWorker = worker

    let settled = false
    const finish = (result: AbnormalBetResult) => {
      if (settled) return
      settled = true
      activeWorker = null
      resolve(result)
    }

    worker.on('message', (message: AbnormalBetWorkerResponse) => {
      if (message?.type === 'status') {
        if (!sender.isDestroyed()) sender.send(ABNORMAL_BET_CHANNEL.status, message.event)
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
      const request: AbnormalBetWorkerRequest = { type: 'start', payload }
      worker.postMessage(request)
    })
  })

const handleStart = async (
  event: Electron.IpcMainInvokeEvent,
  payload: AbnormalBetPayload
): Promise<AbnormalBetResult> => {
  const error = validatePayload(payload)
  if (error) {
    console.log('[AbnormalBet] Invalid payload:', error)
    return { success: false, message: error }
  }
  if (activeWorker) return { success: false, message: 'Abnormal bet check is already running' }
  return runInWorker(payload, event.sender)
}

const handleStop = () => {
  if (!activeWorker) return
  const request: AbnormalBetWorkerRequest = { type: 'stop' }
  activeWorker.postMessage(request)
}

const NUMERIC_COLUMNS = new Set(['odds', 'stake'])

const toCell = (key: string, raw: string): XlsxCell => {
  if (!NUMERIC_COLUMNS.has(key)) return toDayFirst(raw)
  const value = Number(raw.replace(/,/g, ''))
  return raw && Number.isFinite(value) ? value : raw
}

const fileStamp = (rangeLabel: string) =>
  toDayFirst(rangeLabel)
    .replace(/\//g, '-')
    .replace(/\s+/g, '')
    .replace(/[^0-9A-Za-z_-]/g, '_')

const handleExportFile = async (
  event: Electron.IpcMainInvokeEvent,
  input: AbnormalExportInput
): Promise<AbnormalExportResult> => {
  try {
    const tickets = (input?.tickets ?? []).filter(isAbnormal)
    if (!tickets.length) return { success: false, message: 'No Abnormal Bet tickets to export' }

    const window = BrowserWindow.fromWebContents(event.sender)
    const defaultPath = join(
      app.getPath('downloads'),
      `Viva88_Abnormal_Bet_${fileStamp(input.rangeLabel || 'export')}.xlsx`
    )
    const options = { defaultPath, filters: [{ name: 'Excel', extensions: ['xlsx'] }] }
    const picked = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return { success: false, canceled: true }

    const filePath = /\.xlsx$/i.test(picked.filePath) ? picked.filePath : `${picked.filePath}.xlsx`
    const header = ['#', ...TICKET_COLUMNS.map((column) => column.label)]
    const rows = tickets.map((ticket, index) => [
      index + 1,
      ...TICKET_COLUMNS.map((column) => toCell(column.key, ticket[column.key]))
    ])
    const sheets: XlsxSheet[] = [{ name: 'Abnormal Bet', header, rows }]
    const labels = input.summaryLabels
    if (labels) {
      const summary = summarizeBySuper(tickets)
      sheets.push({
        name: labels.sheet,
        header: ['#', labels.superName, labels.count, labels.points],
        rows: summary.rows.map((row, index) => [index + 1, row.superName, row.count, row.stake]),
        footer: ['', labels.total, summary.count, summary.stake]
      })
    }
    await fs.writeFile(filePath, buildXlsx(sheets))
    console.log(`[AbnormalBet] Exported ${tickets.length} tickets to ${filePath}`)
    return { success: true, path: filePath, count: tickets.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.log('[AbnormalBet] Export failed:', message)
    return { success: false, message }
  }
}

const handleShowFile = (_event: Electron.IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath === 'string' && /\.xlsx$/i.test(filePath)) shell.showItemInFolder(filePath)
}

export const stopAbnormalBetWorker = () => {
  activeWorker?.kill()
  activeWorker = null
}

export const registerAbnormalBetHandlers = () => {
  ipcMain.removeHandler(ABNORMAL_BET_CHANNEL.start)
  ipcMain.removeHandler(ABNORMAL_BET_CHANNEL.stop)
  ipcMain.removeHandler(ABNORMAL_BET_CHANNEL.exportFile)
  ipcMain.removeHandler(ABNORMAL_BET_CHANNEL.showFile)
  ipcMain.handle(ABNORMAL_BET_CHANNEL.start, handleStart)
  ipcMain.handle(ABNORMAL_BET_CHANNEL.stop, handleStop)
  ipcMain.handle(ABNORMAL_BET_CHANNEL.exportFile, handleExportFile)
  ipcMain.handle(ABNORMAL_BET_CHANNEL.showFile, handleShowFile)
}
