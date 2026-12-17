import type {
  CreateAccountPayload,
  CreateAccountResult,
  CreateAccountStatusEvent,
  SiteSession
} from '@shared/createAccount'
import type { BatchSuperEvent, CreateAccountBatchPayload } from '@shared/createAccountBatch'

export type CreateAccountWorkerRequest =
  | {
      type: 'start'
      payload: CreateAccountPayload
      session?: SiteSession
    }
  | {
      type: 'startBatch'
      payload: CreateAccountBatchPayload
    }
  | {
      type: 'stop'
    }

export type CreateAccountWorkerResponse =
  | {
      type: 'done'
      result: CreateAccountResult
    }
  | {
      type: 'status'
      event: CreateAccountStatusEvent
    }
  | {
      type: 'batchSuper'
      event: BatchSuperEvent
    }

export type ReportStatus = (event: CreateAccountStatusEvent) => void

export type ReportBatchSuper = (event: BatchSuperEvent) => void
