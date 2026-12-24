import { useRef } from 'react'
import { CalendarIcon } from '@radix-ui/react-icons'

import { controlClass } from '@renderer/components/Panel'
import { cn } from '@renderer/lib/utils'

export default function DateInput({
  value,
  onChange,
  disabled
}: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)

  const openPicker = () => {
    if (disabled) return
    try {
      ref.current?.showPicker()
    } catch {
      ref.current?.focus()
    }
  }

  return (
    <div className="relative">
      <input
        ref={ref}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={openPicker}
        disabled={disabled}
        className={cn(
          controlClass,
          'cursor-pointer pr-9 tabular-nums text-transparent [&::-webkit-datetime-edit]:invisible disabled:cursor-default disabled:bg-slate-50',
          '[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0'
        )}
      />
      <span
        className={cn(
          'pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[13px] tabular-nums',
          !value ? 'text-slate-400' : disabled ? 'text-slate-500' : 'text-text-default'
        )}
      >
        {value ? value.split('-').reverse().join('/') : 'dd/mm/yyyy'}
      </span>
      <CalendarIcon
        className={cn(
          'pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2',
          disabled ? 'text-slate-300' : 'text-main-color'
        )}
      />
    </div>
  )
}
