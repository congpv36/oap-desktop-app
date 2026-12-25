import type {
  SuperCredentialPayload,
  SuperCredentialResult,
  SuperCredentialStatusEvent
} from '@shared/superCredential'

export type SuperCredentialWorkerRequest =
  | {
      type: 'start'
      payload: SuperCredentialPayload
    }
  | {
      type: 'stop'
    }

export type SuperCredentialWorkerResponse =
  | {
      type: 'done'
      result: SuperCredentialResult
    }
  | {
      type: 'status'
      event: SuperCredentialStatusEvent
    }
