import type { PaceRange } from '@shared/pacing'
import { type MasterLog, WITHDRAW_CLOSE_GAP, type WithdrawCloseStatus } from '@shared/withdrawClose'

import { sleep } from '../createAccount/http'

const STOP_POLL = 200

export class StopError extends Error {
  constructor() {
    super('Stopped')
    this.name = 'StopError'
  }
}

export const control = { stopRequested: false, scale: 1 }

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

export const wait = async ([low, high]: PaceRange) => {
  const until = Date.now() + (low + Math.random() * (high - low)) * control.scale
  while (!control.stopRequested && Date.now() < until) {
    await sleep(Math.min(STOP_POLL, until - Date.now()))
  }
}

export const gap = () => wait(WITHDRAW_CLOSE_GAP.action)

export const checkStop = () => {
  if (control.stopRequested) throw new StopError()
}

export interface MasterReporter {
  log: MasterLog
  report: (status: WithdrawCloseStatus, message?: string) => void
  skip: (status: 'not_found' | 'already_closed', message?: string) => void
}
