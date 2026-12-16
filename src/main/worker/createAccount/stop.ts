import type { CreateAccountNode } from '@shared/createAccount'

import type { ReportStatus } from './types'

export { isStopRequested, requestStop, sleepUnlessStopped } from '../lib/stopSignal'

export const reportStopped = (node: CreateAccountNode, report: ReportStatus): number => {
  report({ planId: node.planId, status: 'stopped' })
  return node.children.reduce((count, child) => count + reportStopped(child, report), 1)
}
