import type {
  CreateAccountPayload,
  CreateAccountResult,
  CreateAccountStatusEvent,
  SiteSession
} from '@shared/createAccount'

export type CreateAccountWorkerRequest =
  | {
      type: 'start'
      payload: CreateAccountPayload
      session?: SiteSession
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

export type ReportStatus = (event: CreateAccountStatusEvent) => void
