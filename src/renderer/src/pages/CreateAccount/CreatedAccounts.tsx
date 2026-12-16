import { type ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRightIcon, ExclamationTriangleIcon } from '@radix-ui/react-icons'
import {
  type AccountPlan,
  type AccountStatus,
  type PlannedAccount,
  type Tier,
  TIER_STYLES
} from '@renderer/pages/CreateAccount/accountPlan'
import PrefixSelect from '@renderer/pages/CreateAccount/PrefixSelect'
import type { CheckPrefixResult, PrefixCheckStatus } from '@shared/createAccount'

import { cn } from '@renderer/lib/utils'

const MAX_VISIBLE_ROWS = 100
const AUTO_EXPAND_ROWS = 100

const STATUS_STYLES: Record<AccountStatus, string> = {
  pending: 'bg-slate-100 text-slate-600',
  processing: 'bg-amber-50 text-amber-700',
  success: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-600',
  stopped: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-300'
}

const HEADERS = [
  'col_parent',
  'col_prefix',
  'col_created_account',
  'col_login_name',
  'col_password',
  'col_code',
  'col_status'
] as const

const cellClass = 'px-3 py-1'

export type PrefixCheckEntry = { status: PrefixCheckStatus } & Partial<
  Pick<CheckPrefixResult, 'message'>
>

export interface MasterPrefixControl {
  width: number
  checks: Record<string, PrefixCheckEntry>
  onRetry: (account: string) => void
}

interface RowProps {
  statuses: Record<string, AccountStatus>
  onPrefixChange: (id: string, value: string) => void
  masterPrefix?: MasterPrefixControl
  readOnly?: boolean
}

const TierBadge = ({ tier }: { tier: Tier }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset',
        TIER_STYLES[tier]
      )}
    >
      {t(`tier_${tier}`)}
    </span>
  )
}

const TableHead = ({ labelWidth }: { labelWidth: string }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  return (
    <thead>
      <tr className="text-left text-[11px] text-slate-500">
        <th className={cn(cellClass, labelWidth, 'py-1.5 pl-3 font-medium')}>#</th>
        {HEADERS.map((header) => (
          <th key={header} className={cn(cellClass, 'py-1.5 font-medium')}>
            {t(header)}
          </th>
        ))}
      </tr>
    </thead>
  )
}

const selectContents = (element: HTMLElement) => {
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
}

const SelectableCell = ({ children, className }: { children: ReactNode; className?: string }) => (
  <td className={cn(cellClass, className)}>
    <span
      onDoubleClick={(e) => selectContents(e.currentTarget)}
      className="cursor-text select-text selection:bg-main-color/20"
    >
      {children}
    </span>
  </td>
)

const AccountRow = ({
  row,
  depth,
  label,
  statuses,
  onPrefixChange,
  masterPrefix,
  readOnly
}: RowProps & { row: PlannedAccount; depth: number; label: string }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const status = statuses[row.id]
  const check = masterPrefix?.checks[row.account]

  return (
    <tr
      className={cn(
        'border-t border-border-default/50 hover:bg-slate-50/60',
        depth === 0 && 'bg-violet-50/30'
      )}
    >
      <td className={cn(cellClass, 'pl-3')}>
        <div className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 18}px` }}>
          {!!depth && <span className="text-slate-300">└</span>}
          <TierBadge tier={row.tier} />
          <span className="text-[11px] font-semibold text-slate-600">{label}</span>
        </div>
      </td>
      <SelectableCell className="text-slate-600">{row.parent}</SelectableCell>
      <td className={cn(cellClass, 'w-36')}>
        {row.tier === 'master' && masterPrefix ? (
          <PrefixSelect
            value={row.prefix}
            width={masterPrefix.width}
            status={check?.status}
            message={check?.message}
            invalid={!!row.error && row.error !== 'prefix_pending'}
            disabled={readOnly}
            showStatus
            onChange={(value) => onPrefixChange(row.id, value)}
            onRetry={() => masterPrefix.onRetry(row.account)}
          />
        ) : (
          <PrefixSelect
            value={row.prefix}
            width={row.width}
            invalid={!!row.error}
            disabled={readOnly}
            onChange={(value) => onPrefixChange(row.id, value)}
          />
        )}
        {row.error && (
          <span
            className={cn(
              'block text-[10px] leading-4',
              row.error === 'prefix_pending'
                ? 'text-slate-400'
                : row.error === 'prefix_check_failed'
                  ? 'text-amber-600'
                  : 'text-red-500'
            )}
          >
            {t(row.error)}
          </span>
        )}
      </td>
      {row.tier === 'member' ? (
        <td className={cellClass} />
      ) : (
        <SelectableCell className="font-medium">{row.account}</SelectableCell>
      )}
      <SelectableCell>{row.loginName}</SelectableCell>
      <SelectableCell className="font-mono text-xs">{row.password}</SelectableCell>
      {row.code ? (
        <SelectableCell className="font-mono text-xs">{row.code}</SelectableCell>
      ) : (
        <td className={cellClass} />
      )}
      <td className={cellClass}>
        {status ? (
          <span
            className={cn(
              'inline-flex rounded-full px-2 py-px text-[11px] font-medium',
              STATUS_STYLES[status]
            )}
          >
            {t(`status_${status}`)}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        )}
      </td>
    </tr>
  )
}

const MoreRows = ({ count }: { count: number }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  if (count <= 0) return null
  return (
    <div className="border-t border-border-default/70 bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-500">
      {t('more_rows', { count })}
    </div>
  )
}

interface GroupData {
  root: PlannedAccount
  rows: { row: PlannedAccount; depth: number; label: string }[]
  counts: { tier: Tier; count: number }[]
  hasError: boolean
}

const buildGroups = (tiers: Tier[], plan: AccountPlan): GroupData[] => {
  const children = new Map<string, PlannedAccount[]>()
  tiers.forEach((tier) =>
    plan[tier].forEach((row) => {
      const list = children.get(row.parentId) ?? []
      list.push(row)
      children.set(row.parentId, list)
    })
  )

  return plan[tiers[0]].map((root) => {
    const rows: GroupData['rows'] = []
    const counters: Partial<Record<Tier, number>> = {}
    const walk = (row: PlannedAccount, depth: number) => {
      const order = (counters[row.tier] ?? 0) + 1
      counters[row.tier] = order
      rows.push({ row, depth, label: depth ? `${row.tier.toUpperCase()}${order}` : row.label })
      children.get(row.id)?.forEach((child) => walk(child, depth + 1))
    }
    walk(root, 0)

    return {
      root,
      rows,
      counts: tiers.slice(1).map((tier) => ({
        tier,
        count: rows.filter(({ row }) => row.tier === tier).length
      })),
      hasError: rows.some(({ row }) => row.error)
    }
  })
}

const AccountGroup = ({
  group,
  expanded,
  onToggle,
  ...rowProps
}: RowProps & { group: GroupData; expanded: boolean; onToggle: () => void }) => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const { root, rows, counts, hasError } = group

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border',
        hasError ? 'border-red-300' : 'border-border-default'
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 bg-slate-50/70 px-3 py-1.5 text-left transition-colors hover:bg-slate-100/70"
      >
        <ChevronRightIcon
          className={cn('size-4 text-slate-400 transition-transform', expanded && 'rotate-90')}
        />
        <TierBadge tier={root.tier} />
        <span className="text-[11px] font-semibold text-slate-600">{root.label}</span>
        <span className="truncate text-[13px] font-medium text-text-default">{root.account}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-[11px] text-slate-500">
          {hasError && (
            <span className="flex items-center gap-1 text-red-500">
              <ExclamationTriangleIcon className="size-3" />
              {t('group_has_error')}
            </span>
          )}
          {counts.map(({ tier, count }) => `${count} ${t(`tier_${tier}`)}`).join(' · ')}
        </span>
      </button>
      {expanded && (
        <>
          <div className="custom-scrollbar overflow-x-auto border-t border-border-default/70">
            <table className="w-full min-w-[1040px] border-collapse text-[13px] text-text-default">
              <TableHead labelWidth="w-48" />
              <tbody>
                {rows.slice(0, MAX_VISIBLE_ROWS).map(({ row, depth, label }) => (
                  <AccountRow key={row.id} row={row} depth={depth} label={label} {...rowProps} />
                ))}
              </tbody>
            </table>
          </div>
          <MoreRows count={rows.length - MAX_VISIBLE_ROWS} />
        </>
      )}
    </div>
  )
}

export default function CreatedAccounts({
  tiers,
  plan,
  ...rowProps
}: RowProps & { tiers: Tier[]; plan: AccountPlan }) {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const groups = useMemo(() => buildGroups(tiers, plan), [tiers, plan])
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  if (!groups.length) {
    return (
      <div className="rounded-md border border-dashed border-border-default bg-slate-50 px-4 py-4 text-center text-[11px] text-slate-500">
        {t('no_created_accounts')}
      </div>
    )
  }

  const isExpanded = (group: GroupData) =>
    toggled[group.root.id] ?? group.rows.length <= AUTO_EXPAND_ROWS

  const setAll = (value: boolean) =>
    setToggled(Object.fromEntries(groups.map((group) => [group.root.id, value])))

  return (
    <div className="flex flex-col gap-2">
      {groups.length > 1 && (
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>{t('group_title', { count: groups.length, tier: t(`tier_${tiers[0]}`) })}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAll(true)}
              className="transition-colors hover:text-main-color"
            >
              {t('expand_all')}
            </button>
            <button
              type="button"
              onClick={() => setAll(false)}
              className="transition-colors hover:text-main-color"
            >
              {t('collapse_all')}
            </button>
          </div>
        </div>
      )}
      {groups.map((group) => (
        <AccountGroup
          key={group.root.id}
          group={group}
          expanded={isExpanded(group)}
          onToggle={() => setToggled((prev) => ({ ...prev, [group.root.id]: !isExpanded(group) }))}
          {...rowProps}
        />
      ))}
    </div>
  )
}
