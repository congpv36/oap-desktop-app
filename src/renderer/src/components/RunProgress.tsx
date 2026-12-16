import { cn } from '@renderer/lib/utils'

export interface ProgressSegment {
  key: string
  label: string
  count: number
  color: string
  active?: boolean
  hideInBar?: boolean
}

interface RunProgressProps {
  title: string
  countText: string
  stateText: string
  stateTone?: 'muted' | 'error'
  total: number
  done: number
  segments: ProgressSegment[]
  pending: { label: string; count: number }
}

export default function RunProgress({
  title,
  countText,
  stateText,
  stateTone = 'muted',
  total,
  done,
  segments,
  pending
}: RunProgressProps) {
  const percent = total ? Math.round((done / total) * 100) : 0

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-semibold text-text-default">{title}</span>
          <span className="text-[13px] tabular-nums text-slate-600">{countText}</span>
          <span className="text-lg font-semibold tabular-nums text-main-color">{percent}%</span>
        </div>
        <span
          className={cn(
            'text-[11px] tabular-nums',
            stateTone === 'error' ? 'text-red-500' : 'text-slate-500'
          )}
        >
          {stateText}
        </span>
      </div>

      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200">
        {segments.map(({ key, count, color, active, hideInBar }) =>
          count && total && !hideInBar ? (
            <div
              key={key}
              className={cn(
                'h-full transition-[width] duration-500 ease-out',
                color,
                active && 'animate-pulse'
              )}
              style={{ width: `${(count / total) * 100}%` }}
            />
          ) : null
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        {segments.map(({ key, label, count, color }) => (
          <span key={key} className="flex items-center gap-1.5">
            <span className={cn('size-2 rounded-full', color)} />
            {label}
            <span className="font-medium tabular-nums text-slate-700">{count}</span>
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-slate-200 ring-1 ring-inset ring-slate-300" />
          {pending.label}
          <span className="font-medium tabular-nums text-slate-700">{pending.count}</span>
        </span>
      </div>
    </div>
  )
}
