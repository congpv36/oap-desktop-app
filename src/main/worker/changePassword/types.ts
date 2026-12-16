import type {
  ChangePasswordPayload,
  ChangePasswordResult,
  ChangePasswordStatusEvent
} from '@shared/changePassword'

export type ChangePasswordWorkerRequest =
  | {
      type: 'start'
      payload: ChangePasswordPayload
    }
  | {
      type: 'stop'
    }

export type ChangePasswordWorkerResponse =
  | {
      type: 'done'
      result: ChangePasswordResult
    }
  | {
      type: 'status'
      event: ChangePasswordStatusEvent
    }
