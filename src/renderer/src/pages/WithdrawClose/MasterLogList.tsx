import { useTranslation } from 'react-i18next'
import { ChevronRightIcon } from '@radix-ui/react-icons'
import type {
  DownlineLog,
  DownlineRole,
  MasterLog,
  WithdrawCloseStatus
} from '@shared/withdrawClose'

import { cn } from '@renderer/lib/utils'

export const MAX_LOG_ROWS = 500

export const STATUS_STYLES: Record<WithdrawCloseStatus, string> = {
  pending: 'text-slate-500',
  processing: 'text-amber-600',
  success: 'font-bold text-emerald-600',
  failed: 'font-bold text-red-600',
  not_found: 'font-bold text-orange-600',
  already_closed: 'font-bold text-purple-600',
  stopped: 'font-medium text-slate-500'
}

export interface MasterRow {
  id: string
  account: string
  duplicate: boolean
}

export const parseMasters = (text: string): MasterRow[] => {
  const seen = new Set<string>()
  return text.split(/\r?\n/).flatMap((raw, index) => {
    const account = raw.trim().split(/[\s,;|]+/)[0] ?? ''
    if (!account) return []
    const key = account.toLowerCase()
    const duplicate = seen.has(key)
    seen.add(key)
    return [{ id: `${index}:${key}`, account, duplicate }]
  })
}

const ROLE_STYLES: Record<DownlineRole, string> = {
  master: 'bg-violet-50 text-violet-700 ring-violet-200',
  agent: 'bg-sky-50 text-sky-700 ring-sky-200',
  member: 'bg-emerald-50 text-emerald-700 ring-emerald-200'
}

const ROLE_DEPTH: Record<DownlineRole, number> = { master: 0, agent: 1, member: 2 }

const displayOrder = (accounts: DownlineLog[]) => {
  const master = accounts.filter((entry) => entry.role === 'master')
  const agents = accounts.filter((entry) => entry.role === 'agent')
  const members = accounts.filter((entry) => entry.role === 'member')
  return [
    ...master,
    ...agents.flatMap((agent) => [
      agent,
      ...members.filter((member) => member.parent === agent.account)
    ])
  ]
}

const formatCredit = (value: number) => value.toLocaleString('en-US')

const DownlineLine = ({ entry }: { entry: DownlineLog }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })
  return (
    <li
      className="flex flex-wrap items-center gap-1.5 py-px"
      style={{ paddingLeft: `${ROLE_DEPTH[entry.role] * 16}px` }}
    >
      {ROLE_DEPTH[entry.role] > 0 && <span className="text-slate-300">└</span>}
      <span
        className={cn(
          'inline-flex rounded-full px-1.5 font-sans text-[10px] font-medium ring-1 ring-inset',
          ROLE_STYLES[entry.role]
        )}
      >
        {t(`role_${entry.role}`)}
      </span>
      <span className="text-text-default">{entry.account}</span>
      <span className="text-slate-400">-</span>
      {entry.result === 'withdrawn' ? (
        <span className="text-emerald-600">{formatCredit(entry.credit)} → 0</span>
      ) : entry.result === 'zero' ? (
        <span className="text-slate-500">{t('result_zero')}</span>
      ) : entry.result === 'failed' ? (
        <span className="font-sans text-[11px] text-red-500">
          {t('result_failed')}
          {entry.message ? ` (${entry.message})` : ''}
        </span>
      ) : (
        <span className="text-slate-400">
          {formatCredit(entry.credit)} · {t('result_pending')}
        </span>
      )}
    </li>
  )
}

export default function MasterLogList({
  rows,
  statuses,
  messages,
  logs,
  expanded,
  onToggle
}: {
  rows: MasterRow[]
  statuses: Record<string, WithdrawCloseStatus>
  messages: Record<string, string>
  logs: Record<string, MasterLog>
  expanded: Record<string, boolean>
  onToggle: (id: string) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })

  const statusText = (row: MasterRow) => {
    if (row.duplicate) return { text: t('error_duplicate'), className: 'font-bold text-red-600' }
    const status = statuses[row.id] ?? 'pending'
    return { text: t(`status_${status}`), className: STATUS_STYLES[status] }
  }

  const summary = (log: MasterLog) => {
    const withdrawn = log.accounts.filter((entry) => entry.result === 'withdrawn').length
    const failed = log.accounts.filter((entry) => entry.result === 'failed').length
    return [
      log.closed ? t('closed') : null,
      log.accounts.length ? t('summary_withdrawn', { count: withdrawn }) : null,
      failed ? t('summary_failed', { count: failed }) : null
    ]
      .filter(Boolean)
      .join(' · ')
  }

  if (!rows.length) {
    return <p className="pt-2 font-sans text-[11px] text-slate-400">{t('log_empty')}</p>
  }

  return (
    <>
      <ul>
        {rows.slice(0, MAX_LOG_ROWS).map((row) => {
          const status = statusText(row)
          const rowStatus = statuses[row.id]
          const log =
            rowStatus === 'not_found' || rowStatus === 'already_closed' ? undefined : logs[row.id]
          const logSummary = log ? summary(log) : ''
          const message = messages[row.id]
          const open = !!expanded[row.id]
          return (
            <li
              key={row.id}
              className={cn('rounded px-1 py-px', rowStatus === 'processing' && 'bg-amber-50')}
            >
              <button
                type="button"
                onClick={() => log && onToggle(row.id)}
                disabled={!log}
                className="flex w-full flex-wrap items-center gap-x-1 text-left disabled:cursor-default"
              >
                <ChevronRightIcon
                  className={cn(
                    'size-3.5 shrink-0 text-slate-400 transition-transform',
                    open && 'rotate-90',
                    !log && 'invisible'
                  )}
                />
                <span className="text-text-default">{row.account}</span>
                <span className="text-slate-400"> - </span>
                <span className={status.className}>{status.text}</span>
                {logSummary && (
                  <span className="font-sans text-[11px] text-slate-500">({logSummary})</span>
                )}
                {message && (
                  <span className="break-words font-sans text-[11px] text-red-500">{message}</span>
                )}
              </button>
              {open && log && (
                <ul className="mb-1 ml-5 mt-0.5 border-l border-border-default pl-2">
                  {displayOrder(log.accounts).map((entry) => (
                    <DownlineLine key={`${entry.role}:${entry.account}`} entry={entry} />
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {rows.length > MAX_LOG_ROWS && (
        <p className="pt-1 font-sans text-[11px] text-slate-500">
          {t('more_rows', { count: rows.length - MAX_LOG_ROWS })}
        </p>
      )}
    </>
  )
}
