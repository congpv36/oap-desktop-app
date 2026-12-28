import { useTranslation } from 'react-i18next'
import { ChevronRightIcon } from '@radix-ui/react-icons'
import type {
  DownlineLog,
  DownlineRole,
  MasterLog,
  SuperLoginState,
  WithdrawCloseStatus,
  WithdrawCloseSuperEvent
} from '@shared/withdrawClose'

import type { SuperCredentialRow } from '@renderer/lib/superList'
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

export type MasterRowError = 'duplicate'

export interface MasterRow {
  id: string
  account: string
  error?: MasterRowError
}

export const parseMasterRows = (text: string): MasterRow[] => {
  const seen = new Set<string>()
  return text
    .split(/[\s,;|]+/)
    .filter(Boolean)
    .map((account, index) => {
      const key = account.toLowerCase()
      const error: MasterRowError | undefined = seen.has(key) ? 'duplicate' : undefined
      seen.add(key)
      return { id: `${index}:${key}`, account, error }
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

const SUPER_STATE_STYLES: Record<SuperLoginState, string> = {
  logging_in: 'text-amber-600',
  ready: 'text-emerald-600',
  failed: 'text-red-600'
}

export default function MasterLogList({
  supers,
  rows,
  expected,
  owners,
  superStates,
  statuses,
  messages,
  logs,
  expanded,
  onToggle
}: {
  supers: SuperCredentialRow[]
  rows: MasterRow[]
  expected: Record<string, string>
  owners: Record<string, string>
  superStates: Record<string, WithdrawCloseSuperEvent>
  statuses: Record<string, WithdrawCloseStatus>
  messages: Record<string, string>
  logs: Record<string, MasterLog>
  expanded: Record<string, boolean>
  onToggle: (id: string) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })

  const statusText = (row: MasterRow) => {
    if (row.error) return { text: t(`error_${row.error}`), className: 'font-bold text-red-600' }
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

  const superNames = new Map(supers.map((superRow) => [superRow.id, superRow.loginName]))
  const activeSupers = supers.filter((superRow) => superStates[superRow.id])
  const foundCounts = rows.reduce<Record<string, number>>((result, row) => {
    const owner = owners[row.id]
    if (owner) result[owner] = (result[owner] ?? 0) + 1
    return result
  }, {})

  const renderRow = (row: MasterRow) => {
    const status = statusText(row)
    const rowStatus = statuses[row.id]
    const log =
      rowStatus === 'not_found' || rowStatus === 'already_closed' ? undefined : logs[row.id]
    const logSummary = log ? summary(log) : ''
    const message = messages[row.id]
    const open = !!expanded[row.id]
    const owner = superNames.get(owners[row.id])
    const superName = owner ?? superNames.get(expected[row.id])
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
          {superName && (
            <span
              title={t(owner ? 'super_found' : 'super_expected')}
              className={cn(
                'rounded px-1 text-[11px]',
                owner
                  ? 'bg-slate-100 text-slate-600'
                  : 'text-slate-400 ring-1 ring-inset ring-slate-200'
              )}
            >
              {superName}
            </span>
          )}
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
  }

  return (
    <>
      {activeSupers.length > 0 && (
        <ul className="mb-1 flex flex-col gap-1">
          {activeSupers.map((superRow) => {
            const { state, message } = superStates[superRow.id]
            return (
              <li
                key={superRow.id}
                className="flex flex-wrap items-center gap-x-1.5 rounded bg-slate-100 px-1.5 py-0.5"
              >
                <span className="font-semibold text-text-default">{superRow.loginName}</span>
                <span className="text-slate-400">-</span>
                <span
                  className={cn('font-sans text-[11px] font-medium', SUPER_STATE_STYLES[state])}
                >
                  {t(`super_state_${state}`)}
                </span>
                {state === 'failed' && message && (
                  <span className="break-words font-sans text-[11px] text-red-500">
                    ({message})
                  </span>
                )}
                <span className="ml-auto font-sans text-[11px] tabular-nums text-slate-500">
                  {t('super_found_count', { count: foundCounts[superRow.id] ?? 0 })}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <ul>{rows.slice(0, MAX_LOG_ROWS).map(renderRow)}</ul>
      {rows.length > MAX_LOG_ROWS && (
        <p className="pt-1 font-sans text-[11px] text-slate-500">
          {t('more_rows', { count: rows.length - MAX_LOG_ROWS })}
        </p>
      )}
    </>
  )
}
