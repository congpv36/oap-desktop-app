import type { AbnormalBetPayload, AbnormalBetResult, AbnormalSuperEvent } from '@shared/abnormalBet'
import { bankerRules } from '@shared/createAccount'
import { DEFAULT_PACE_LEVEL, paceScale } from '@shared/pacing'

import { FieldError } from '../createAccount/errors'
import { pace, startPacing } from '../createAccount/pacing'
import { isStopRequested, requestStop } from '../lib/stopSignal'
import { checkCancelledBets } from './cancelledBets'
import type { AbnormalBetWorkerRequest, AbnormalBetWorkerResponse } from './types'

const post = (message: AbnormalBetWorkerResponse) => {
  process.parentPort.postMessage(message)
}

const report = (event: AbnormalSuperEvent) => {
  post({ type: 'status', event })
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const noteText = (error: unknown) => errorText(error).replace(/^(?:Login )?\S+:\s*/i, '')

const run = async (payload: AbnormalBetPayload): Promise<AbnormalBetResult> => {
  console.log(
    `[AbnormalBet:Worker] Start VIVA88 ${payload.supers.length} supers`,
    JSON.stringify(payload.filter)
  )
  startPacing(bankerRules('VIVA88').pacing, paceScale(DEFAULT_PACE_LEVEL))

  const failures: string[] = []
  let stopped = 0
  for (const item of payload.supers) {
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
      const result = await checkCancelledBets(
        item.loginName,
        item.password,
        item.securityCode,
        payload.filter,
        isStopRequested
      )
      report({
        id: item.id,
        status: 'done',
        fromDate: result.fromDate,
        toDate: result.toDate,
        checked: result.checked,
        tickets: result.tickets
      })
    } catch (error) {
      const message = noteText(error)
      console.log(`[AbnormalBet:Worker] ${item.loginName} failed: ${message}`)
      failures.push(item.loginName)
      report({
        id: item.id,
        status: 'failed',
        message,
        retryable: !(error instanceof FieldError)
      })
    }
  }

  if (stopped) {
    return {
      success: false,
      stopped: true,
      message: `Stopped by user, ${stopped}/${payload.supers.length} supers not checked`
    }
  }
  if (!failures.length) return { success: true }
  return {
    success: false,
    message: `${failures.length}/${payload.supers.length} failed: ${failures.join(', ')}`
  }
}

process.parentPort.on('message', async (event) => {
  const message = event.data as AbnormalBetWorkerRequest
  if (message?.type === 'stop') {
    console.log('[AbnormalBet:Worker] Stop requested')
    requestStop()
    return
  }
  if (message?.type !== 'start') return

  try {
    const result = await run(message.payload)
    console.log('[AbnormalBet:Worker] Done:', JSON.stringify(result))
    post({ type: 'done', result })
  } catch (error) {
    const text = errorText(error)
    console.log('[AbnormalBet:Worker] Error:', text)
    post({ type: 'done', result: { success: false, message: text } })
  }
})
