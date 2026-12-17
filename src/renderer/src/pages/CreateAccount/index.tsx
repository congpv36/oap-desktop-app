import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import BatchSuper from '@renderer/pages/CreateAccount/BatchSuper'
import SingleSuper from '@renderer/pages/CreateAccount/SingleSuper'

import { cn } from '@renderer/lib/utils'

type Mode = 'single' | 'batch'

const MODES: Mode[] = ['single', 'batch']

export default function CreateAccount() {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const [mode, setMode] = useState<Mode>('single')
  const [busy, setBusy] = useState<Record<Mode, boolean>>({ single: false, batch: false })

  const onSingleRunning = useCallback(
    (running: boolean) => setBusy((prev) => ({ ...prev, single: running })),
    []
  )
  const onBatchRunning = useCallback(
    (running: boolean) => setBusy((prev) => ({ ...prev, batch: running })),
    []
  )

  return (
    <div className="flex min-h-full flex-col gap-3">
      <div className="inline-flex w-fit overflow-hidden rounded-lg border border-border-default bg-white p-0.5 shadow-sm">
        {MODES.map((item) => (
          <button
            key={item}
            type="button"
            disabled={busy[mode] && item !== mode}
            onClick={() => setMode(item)}
            title={busy[mode] && item !== mode ? t('mode_locked') : undefined}
            className={cn(
              'rounded-md px-4 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:text-text-default disabled:cursor-not-allowed disabled:opacity-50',
              item === mode && 'bg-main-color text-white hover:text-white'
            )}
          >
            {t(`mode_${item}`)}
            {busy[item] && item !== mode && (
              <span className="ml-1.5 inline-block size-1.5 animate-pulse rounded-full bg-amber-400 align-middle" />
            )}
          </button>
        ))}
      </div>
      <div className={cn('flex flex-1 flex-col', mode !== 'single' && 'hidden')}>
        <SingleSuper onRunningChange={onSingleRunning} />
      </div>
      <div className={cn('flex flex-1 flex-col', mode !== 'batch' && 'hidden')}>
        <BatchSuper onRunningChange={onBatchRunning} />
      </div>
    </div>
  )
}
