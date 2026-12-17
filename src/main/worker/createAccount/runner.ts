import type { CreateAccountPayload, CreateAccountResult, SiteSession } from '@shared/createAccount'

import { run3In1Bet } from './threeInOne'
import type { ReportStatus } from './types'
import { runViva88 } from './viva88'

export const runBanker = (
  payload: CreateAccountPayload,
  report: ReportStatus,
  session?: SiteSession
): Promise<CreateAccountResult> => {
  switch (payload.banker) {
    case 'VIVA88':
      return runViva88(payload, report, session)
    case '3IN1BET':
      return run3In1Bet(payload, report, session)
    default:
      return Promise.resolve({
        success: false,
        message: `Banker ${payload.banker} is not supported`
      })
  }
}
