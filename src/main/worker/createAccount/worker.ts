import {
  bankerRules,
  type CreateAccountPayload,
  type CreateAccountResult,
  type SiteSession
} from '@shared/createAccount'
import { createPaceScale } from '@shared/pacing'

import { runBatch } from './batch'
import { startPacing } from './pacing'
import { runBanker } from './runner'
import { requestStop } from './stop'
import type {
  CreateAccountWorkerRequest,
  CreateAccountWorkerResponse,
  ReportBatchSuper,
  ReportStatus
} from './types'

const post = (message: CreateAccountWorkerResponse) => {
  process.parentPort.postMessage(message)
}

const report: ReportStatus = (event) => {
  post({ type: 'status', event })
}

const reportSuper: ReportBatchSuper = (event) => {
  post({ type: 'batchSuper', event })
}

const run = async (
  payload: CreateAccountPayload,
  session?: SiteSession
): Promise<CreateAccountResult> => {
  console.log(
    `[CreateAccount:Worker] Start ${payload.banker} ${payload.level}`,
    JSON.stringify(payload.summary),
    `pace ${payload.paceLevel}`
  )
  startPacing(bankerRules(payload.banker).pacing, createPaceScale(payload.paceLevel))

  return runBanker(payload, report, session)
}

const execute = (message: CreateAccountWorkerRequest): Promise<CreateAccountResult> => {
  if (message.type === 'startBatch') {
    console.log(
      `[CreateAccount:Worker] Start batch ${message.payload.banker} with ${message.payload.supers.length} supers`,
      `pace ${message.payload.paceLevel}`
    )
    startPacing(
      bankerRules(message.payload.banker).pacing,
      createPaceScale(message.payload.paceLevel)
    )
    return runBatch(message.payload, report, reportSuper)
  }
  if (message.type === 'start') return run(message.payload, message.session)
  return Promise.resolve({ success: false, message: 'Unknown request' })
}

process.parentPort.on('message', async (event) => {
  const message = event.data as CreateAccountWorkerRequest
  if (message?.type === 'stop') {
    console.log('[CreateAccount:Worker] Stop requested')
    requestStop()
    return
  }
  if (message?.type !== 'start' && message?.type !== 'startBatch') return

  try {
    const result = await execute(message)
    console.log('[CreateAccount:Worker] Done:', JSON.stringify(result))
    post({ type: 'done', result })
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    console.log('[CreateAccount:Worker] Error:', text)
    post({ type: 'done', result: { success: false, message: text } })
  }
})
