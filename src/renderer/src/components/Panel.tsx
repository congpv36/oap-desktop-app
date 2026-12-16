import type { ReactNode } from 'react'
import { ChevronDownIcon } from '@radix-ui/react-icons'

import { cn } from '@renderer/lib/utils'

export const controlClass =
  'h-8 w-full rounded-md border border-border-default bg-white px-2.5 text-[13px] text-text-default outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-main-color focus:ring-2 focus:ring-main-color/15'

export const errorClass =
  'border-red-500 hover:border-red-500 focus:border-red-500 focus:ring-red-500/15'

export const Card = ({
  title,
  description,
  extra,
  footer,
  children,
  className
}: {
  title?: string
  description?: string
  extra?: ReactNode
  footer?: ReactNode
  children: ReactNode
  className?: string
}) => (
  <section
    className={cn(
      'overflow-hidden rounded-xl border border-border-default bg-white shadow-sm',
      className
    )}
  >
    {title && (
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-default/70 px-4 py-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-text-default">{title}</h3>
          {description && <p className="text-[11px] text-slate-500">{description}</p>}
        </div>
        {extra}
      </header>
    )}
    <div className="p-4">{children}</div>
    {footer && (
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default/70 bg-slate-50/70 px-4 py-2">
        {footer}
      </footer>
    )}
  </section>
)

export const Field = ({
  label,
  required,
  error,
  children
}: {
  label: string
  required?: boolean
  error?: string
  children: ReactNode
}) => (
  <label className="flex min-w-0 flex-col gap-1">
    <span className="text-[11px] font-medium text-slate-600">
      {label}
      {required && <span className="ml-0.5 text-red-500">*</span>}
    </span>
    {children}
    {error && <span className="text-[11px] text-red-500">{error}</span>}
  </label>
)

export const Select = <T extends string>({
  value,
  options,
  onChange,
  renderLabel,
  disabledOptions = [],
  disabled
}: {
  value: T
  options: T[]
  onChange: (value: T) => void
  renderLabel: (value: T) => string
  disabledOptions?: T[]
  disabled?: boolean
}) => (
  <div className="relative">
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      disabled={disabled || options.length < 2}
      className={cn(
        controlClass,
        'cursor-pointer appearance-none truncate pr-9 disabled:cursor-default disabled:bg-slate-50'
      )}
    >
      {options.map((option) => (
        <option key={option} value={option} disabled={disabledOptions.includes(option)}>
          {renderLabel(option)}
        </option>
      ))}
    </select>
    <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
  </div>
)
