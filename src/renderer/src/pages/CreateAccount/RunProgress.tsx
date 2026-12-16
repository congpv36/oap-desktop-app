import { useTranslation } from 'react-i18next'
import type { AccountStatus } from '@renderer/pages/CreateAccount/accountPlan'
import { formatClock } from '@renderer/pages/CreateAccount/PaceControl'

import RunProgress from '@renderer/components/RunProgress'

const SEGMENTS: { status: Exclude<AccountStatus, 'pending'>; color: string }[] = [
  { status: 'success', color: 'bg-emerald-500' },
  { status: 'failed', color: 'bg-red-500' },
  { status: 'stopped', color: 'bg-slate-400' },
  { status: 'processing', color: 'bg-amber-400' }
]

interface CreateAccountProgressProps {
  ids: string[]
  statuses: Record<string, AccountStatus>
  running: boolean
  stopping: boolean
  elapsed: number
  remaining: number
  formatDuration: (ms: number) => string
}

export default function CreateAccountProgress({
  ids,
  statuses,
  running,
  stopping,
  elapsed,
  remaining,
  formatDuration
}: CreateAccountProgressProps) {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })

  const counts: Record<AccountStatus, number> = {
    success: 0,
    failed: 0,
    stopped: 0,
    processing: 0,
    pending: 0
  }
  ids.forEach((id) => {
    counts[statuses[id] ?? 'pending']++
  })
  const total = ids.length
  const done = counts.success + counts.failed

  const stateText = stopping
    ? t('progress_stopping')
    : running
      ? remaining > 0
        ? t('running_elapsed', {
            elapsed: formatClock(elapsed),
            remaining: formatDuration(remaining)
          })
        : t('running_overtime', { elapsed: formatClock(elapsed) })
      : counts.stopped
        ? t('progress_stopped')
        : counts.failed
          ? t('progress_done_with_errors')
          : t('progress_done')

  return (
    <RunProgress
      title={t('progress')}
      countText={t('progress_count', { done, total })}
      stateText={stateText}
      stateTone={!running && !counts.stopped && counts.failed ? 'error' : 'muted'}
      total={total}
      done={done}
      segments={SEGMENTS.map(({ status, color }) => ({
        key: status,
        label: t(`status_${status}`),
        count: counts[status],
        color,
        active: status === 'processing',
        hideInBar: status === 'stopped'
      }))}
      pending={{ label: t('status_pending'), count: counts.pending }}
    />
  )
}
