import type {
  ChangePasswordPayload,
  ChangePasswordResult,
  ChangePasswordStatusEvent
} from '@shared/changePassword'
import { bankerRules } from '@shared/createAccount'
import { paceScale } from '@shared/pacing'

import { pace, startPacing } from '../createAccount/pacing'
import {
  InvalidLoginError,
  loginMemberAndChangeIfForced,
  type MemberPasswordOutcome
} from '../createAccount/threeInOne/member'
import { isStopRequested, requestStop } from '../lib/stopSignal'
import type { ChangePasswordWorkerRequest, ChangePasswordWorkerResponse } from './types'

type ChangeOne = (
  account: string,
  currentPassword: string,
  newPassword: string
) => Promise<MemberPasswordOutcome>

const CHANGERS: Record<string, ChangeOne> = {
  '3IN1BET': loginMemberAndChangeIfForced
}

const post = (message: ChangePasswordWorkerResponse) => {
  process.parentPort.postMessage(message)
}

const report = (event: ChangePasswordStatusEvent) => {
  post({ type: 'status', event })
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const noteText = (error: unknown) => errorText(error).replace(/^Member (?:login )?\S+:\s*/i, '')

const run = async (payload: ChangePasswordPayload): Promise<ChangePasswordResult> => {
  const change = CHANGERS[payload.banker]
  if (!change) return { success: false, message: `Banker ${payload.banker} is not supported` }

  console.log(
    `[ChangePassword:Worker] Start ${payload.banker} ${payload.items.length} members`,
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
      await pace('memberLogin', item.account, true)
      if (isStopRequested()) {
        stopped++
        report({ id: item.id, status: 'stopped' })
        continue
      }
      const outcome = await change(item.account, item.oldPassword, item.newPassword)
      report({ id: item.id, status: outcome })
    } catch (error) {
      const message = noteText(error)
      console.log(`[ChangePassword:Worker] ${item.account} failed: ${message}`)
      failures.push(item.account)
      report({
        id: item.id,
        status: 'failed',
        message,
        retryable: !(error instanceof InvalidLoginError)
      })
    }
  }

  if (stopped) {
    return {
      success: false,
      stopped: true,
      message: `Stopped by user, ${stopped}/${payload.items.length} members not processed`
    }
  }

  if (!failures.length) return { success: true }
  return {
    success: false,
    message: `${failures.length}/${payload.items.length} failed: ${failures.join(', ')}`
  }
}

process.parentPort.on('message', async (event) => {
  const message = event.data as ChangePasswordWorkerRequest
  if (message?.type === 'stop') {
    console.log('[ChangePassword:Worker] Stop requested')
    requestStop()
    return
  }
  if (message?.type !== 'start') return

  try {
    const result = await run(message.payload)
    console.log('[ChangePassword:Worker] Done:', JSON.stringify(result))
    post({ type: 'done', result })
  } catch (error) {
    const text = errorText(error)
    console.log('[ChangePassword:Worker] Error:', text)
    post({ type: 'done', result: { success: false, message: text } })
  }
})
