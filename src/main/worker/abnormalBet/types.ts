import type { AbnormalBetPayload, AbnormalBetResult, AbnormalSuperEvent } from '@shared/abnormalBet'

export type AbnormalBetWorkerRequest =
  | {
      type: 'start'
      payload: AbnormalBetPayload
    }
  | {
      type: 'stop'
    }

export type AbnormalBetWorkerResponse =
  | {
      type: 'done'
      result: AbnormalBetResult
    }
  | {
      type: 'status'
      event: AbnormalSuperEvent
    }
