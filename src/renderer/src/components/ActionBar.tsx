import type { ReactNode } from 'react'

export default function ActionBar({
  progress,
  message,
  actions
}: {
  progress?: ReactNode
  message?: ReactNode
  actions: ReactNode
}) {
  return (
    <div className="sticky -bottom-6 z-20 -mx-6 -mb-6 mt-auto border-t border-border-default bg-white/95 px-6 py-3 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur">
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {progress}
          {message && <div className="min-w-0 text-[11px]">{message}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>
    </div>
  )
}
