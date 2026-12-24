import { bankerRules } from '@shared/createAccount'
import { paceScale } from '@shared/pacing'
import type {
  SuperCredentialBanker,
  SuperCredentialItem,
  SuperCredentialMode,
  SuperCredentialPayload,
  SuperCredentialResult,
  SuperCredentialStatusEvent
} from '@shared/superCredential'

import { FieldError } from '../createAccount/errors'
import { pace, startPacing } from '../createAccount/pacing'
import { isStopRequested, requestStop } from '../lib/stopSignal'
import { RejectedError } from './errors'
import { changeThreeInOneSuperCredential } from './threeInOne'
import type { SuperCredentialWorkerRequest, SuperCredentialWorkerResponse } from './types'
import { changeViva88SuperCredential } from './viva88'

type ChangeOne = (mode: SuperCredentialMode, item: SuperCredentialItem) => Promise<void>

const CHANGERS: Record<SuperCredentialBanker, ChangeOne> = {
  VIVA88: changeViva88SuperCredential,
  '3IN1BET': changeThreeInOneSuperCredential
}

const post = (message: SuperCredentialWorkerResponse) => {
  process.parentPort.postMessage(message)
}

const report = (event: SuperCredentialStatusEvent) => {
  post({ type: 'status', event })
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const noteText = (error: unknown) => errorText(error).replace(/^(?:Login )?\S+:\s*/i, '')

const run = async (payload: SuperCredentialPayload): Promise<SuperCredentialResult> => {
  const change = CHANGERS[payload.banker]
  if (!change) return { success: false, message: `Banker ${payload.banker} is not supported` }

  console.log(
    `[SuperCredential:Worker] Start ${payload.banker} ${payload.mode} ${payload.items.length} supers`,
    `pace ${payload.paceLevel}`
  )
  startPacing(bankerRules(payload.banker).pacing, paceScale(payload.paceLevel))

  const failures: string[] = []
  let stopped = 0
  for (const item of payload.items) {
    if (isStopRequested()) {
      stopped++
      report({ id: item.id, status: 'stopped' })
      continue
    }
    report({ id: item.id, status: 'processing' })
    try {
      await pace('login', item.loginName, true)
      if (isStopRequested()) {
        stopped++
        report({ id: item.id, status: 'stopped' })
        continue
      }
      await change(payload.mode, item)
      report({ id: item.id, status: 'changed' })
    } catch (error) {
      const message = noteText(error)
      console.log(`[SuperCredential:Worker] ${item.loginName} failed: ${message}`)
      failures.push(item.loginName)
      report({
        id: item.id,
        status: 'failed',
        message,
        retryable: !(error instanceof FieldError || error instanceof RejectedError)
      })
    }
  }

  if (stopped) {
    return {
      success: false,
      stopped: true,
      message: `Stopped by user, ${stopped}/${payload.items.length} supers not processed`
    }
  }
  if (!failures.length) return { success: true }
  return {
    success: false,
    message: `${failures.length}/${payload.items.length} failed: ${failures.join(', ')}`
  }
}

process.parentPort.on('message', async (event) => {
  const message = event.data as SuperCredentialWorkerRequest
  if (message?.type === 'stop') {
    console.log('[SuperCredential:Worker] Stop requested')
    requestStop()
    return
  }
  if (message?.type !== 'start') return

  try {
    const result = await run(message.payload)
    console.log('[SuperCredential:Worker] Done:', JSON.stringify(result))
    post({ type: 'done', result })
  } catch (error) {
    const text = errorText(error)
    console.log('[SuperCredential:Worker] Error:', text)
    post({ type: 'done', result: { success: false, message: text } })
  }
})
