import {
  bankerRules,
  type CreateAccountPayload,
  type CreateAccountResult,
  type SiteSession
} from '@shared/createAccount'
import { createPaceScale } from '@shared/pacing'

import { startPacing } from './pacing'
import { requestStop } from './stop'
import { run3In1Bet } from './threeInOne'
import type { CreateAccountWorkerRequest, CreateAccountWorkerResponse, ReportStatus } from './types'
import { runViva88 } from './viva88'

const post = (message: CreateAccountWorkerResponse) => {
  process.parentPort.postMessage(message)
}

const report: ReportStatus = (event) => {
  post({ type: 'status', event })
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

  switch (payload.banker) {
    case 'VIVA88':
      return runViva88(payload, report, session)
    case '3IN1BET':
      return run3In1Bet(payload, report, session)
    default:
      return { success: false, message: `Banker ${payload.banker} is not supported` }
  }
}

process.parentPort.on('message', async (event) => {
  const message = event.data as CreateAccountWorkerRequest
  if (message?.type === 'stop') {
    console.log('[CreateAccount:Worker] Stop requested')
    requestStop()
    return
  }
  if (message?.type !== 'start') return

  try {
    const result = await run(message.payload, message.session)
    console.log('[CreateAccount:Worker] Done:', JSON.stringify(result))
    post({ type: 'done', result })
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    console.log('[CreateAccount:Worker] Error:', text)
    post({ type: 'done', result: { success: false, message: text } })
  }
})
