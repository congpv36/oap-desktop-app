import { useTranslation } from 'react-i18next'
import { CheckIcon, Cross2Icon, ExclamationTriangleIcon, ReloadIcon } from '@radix-ui/react-icons'
import { PREFIX_CHARS, type PrefixCheckStatus } from '@shared/createAccount'

import { cn } from '@renderer/lib/utils'

const CHARS = [...PREFIX_CHARS]

interface PrefixSelectProps {
  value: string
  width: number
  status?: PrefixCheckStatus
  message?: string
  invalid?: boolean
  disabled?: boolean
  showStatus?: boolean
  onChange: (value: string) => void
  onRetry?: () => void
}

const StatusIcon = ({
  status,
  message,
  onRetry
}: Pick<PrefixSelectProps, 'status' | 'message' | 'onRetry'>) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })

  if (status === 'available') {
    return (
      <span
        title={t('prefix_available')}
        className="flex size-4 shrink-0 items-center justify-center rounded-full bg-green-color text-white"
      >
        <CheckIcon className="size-3" />
      </span>
    )
  }
  if (status === 'taken') {
    return (
      <span
        title={t('prefix_unavailable')}
        className="flex size-4 shrink-0 items-center justify-center rounded-full bg-red-500 text-white"
      >
        <Cross2Icon className="size-2.5" />
      </span>
    )
  }
  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={onRetry}
        title={`${t('prefix_check_failed')}${message ? `: ${message}` : ''}`}
        className="flex size-4 shrink-0 items-center justify-center text-amber-500 transition-colors hover:text-amber-600"
      >
        <ExclamationTriangleIcon className="size-3.5" />
      </button>
    )
  }
  return <ReloadIcon className="size-3.5 shrink-0 animate-spin text-slate-400" />
}

export default function PrefixSelect({
  value,
  width,
  status,
  message,
  invalid,
  disabled,
  showStatus,
  onChange,
  onRetry
}: PrefixSelectProps) {
  const chars = Array.from({ length: width }, (_, index) => value[index] ?? '')
  const showError = invalid || status === 'taken'

  const update = (index: number, char: string) => {
    const next = [...chars]
    next[index] = char
    onChange(next.join(''))
  }

  return (
    <div className="flex items-center gap-1.5">
      <div
        className={cn(
          'flex overflow-hidden rounded-md border bg-white',
          showError ? 'border-red-500' : 'border-border-default',
          disabled && 'bg-slate-50'
        )}
      >
        {chars.map((char, index) => (
          <select
            key={index}
            value={char}
            disabled={disabled}
            onChange={(e) => update(index, e.target.value)}
            className={cn(
              'h-7 w-11 cursor-pointer bg-transparent px-1.5 font-mono text-xs outline-none focus:bg-main-color-light disabled:cursor-default',
              index > 0 && 'border-l',
              showError ? 'border-red-200 text-red-600' : 'border-border-default/70'
            )}
          >
            {!char && <option value="">-</option>}
            {CHARS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        ))}
      </div>
      {showStatus && value.length === width && (
        <StatusIcon status={status} message={message} onRetry={onRetry} />
      )}
    </div>
  )
}
