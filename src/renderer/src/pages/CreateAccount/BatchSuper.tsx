import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ChevronRightIcon,
  ClipboardCopyIcon,
  CrossCircledIcon,
  PlayIcon,
  ReloadIcon,
  StopIcon
} from '@radix-ui/react-icons'
import {
  type AccountStatus,
  buildAccountPlan,
  countPaceActions,
  isSecurityCodeValid,
  SECURITY_CODE_LENGTH,
  type Tier,
  TIER_STYLES,
  type TierParams,
  TIERS_BY_LEVEL
} from '@renderer/pages/CreateAccount/accountPlan'
import { interleaveMembers } from '@renderer/pages/CreateAccount/interleave'
import PaceControl, {
  formatClock,
  readPaceLevel,
  useFormatDuration,
  writePaceLevel
} from '@renderer/pages/CreateAccount/PaceControl'
import ParamsTable, { DEFAULT_PARAMS } from '@renderer/pages/CreateAccount/ParamsTable'
import {
  parseSuperList,
  type SuperRow,
  type SuperRowError,
  toBatchSupers
} from '@renderer/pages/CreateAccount/superList'
import {
  bankerRules,
  CREATE_ACCOUNT_CHANNEL,
  type CreateAccountResult,
  type CreateAccountStatusEvent,
  FIRST_LOGIN_PASSWORD,
  type Level
} from '@shared/createAccount'
import {
  BATCH_ACTIVE_STATUSES,
  type BatchAccountRow,
  type BatchSuperEvent,
  type BatchSuperStatus,
  CREATE_ACCOUNT_BATCH_CHANNEL,
  type CreateAccountBatchPayload,
  MAX_BATCH_SUPERS
} from '@shared/createAccountBatch'
import {
  createPaceScale,
  DEFAULT_PACE_LEVEL,
  estimateDuration,
  type PaceActionCounts,
  type PaceLevel
} from '@shared/pacing'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { copyTable } from '@renderer/lib/clipboard'
import { cn } from '@renderer/lib/utils'

const BANKERS = ['VIVA88', '3IN1BET']
const LEVEL: Level = 'super'
const MAX_VISIBLE_ROWS = 200

const SAVE_LIST_KEY = 'createAccount.batch.saveList'
const listKey = (banker: string) => `createAccount.batch.list.${banker}`

const readSaveList = () => localStorage.getItem(SAVE_LIST_KEY) === 'true'
const readSavedList = (banker: string) =>
  readSaveList() ? (localStorage.getItem(listKey(banker)) ?? '') : ''
const clearSavedLists = () => BANKERS.forEach((banker) => localStorage.removeItem(listKey(banker)))

const SUPER_STATUS_STYLES: Record<BatchSuperStatus, string> = {
  pending: 'bg-slate-100 text-slate-600',
  logging_in: 'bg-amber-50 text-amber-700',
  checking_prefix: 'bg-amber-50 text-amber-700',
  processing: 'bg-amber-50 text-amber-700',
  success: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-600',
  stopped: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-300'
}

const ACCOUNT_STATUS_STYLES: Record<AccountStatus, string> = {
  pending: 'bg-slate-100 text-slate-600',
  processing: 'bg-amber-50 text-amber-700',
  success: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-600',
  stopped: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-300'
}

interface SuperState {
  status: BatchSuperStatus
  upline?: string
  password?: string
  message?: string
  rows: BatchAccountRow[]
}

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

const isBatchId = (id: string) => id.includes('|')

const lineIndexOf = (superId: string) => Number.parseInt(superId.split(':')[0], 10)

const replaceLinePassword = (text: string, superId: string, password: string) => {
  const lines = text.split(/\r?\n/)
  const index = lineIndexOf(superId)
  const raw = lines[index]
  if (raw === undefined) return text
  const [loginName, , securityCode = ''] = raw.trim().split(/[\s|]+/)
  lines[index] = [loginName, password, securityCode].filter(Boolean).join(' ')
  return lines.join('\n')
}

const Badge = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span
    className={cn(
      'inline-flex whitespace-nowrap rounded-full px-2 py-px text-[11px] font-medium',
      className
    )}
  >
    {children}
  </span>
)

export default function BatchSuper({
  onRunningChange
}: {
  onRunningChange: (running: boolean) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState(BANKERS[0])
  const [text, setText] = useState(() => readSavedList(BANKERS[0]))
  const [saveList, setSaveList] = useState(readSaveList)
  const [params, setParams] = useState(DEFAULT_PARAMS)
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(() => readPaceLevel(DEFAULT_PACE_LEVEL))
  const [supers, setSupers] = useState<Record<string, SuperState>>({})
  const [statuses, setStatuses] = useState<Record<string, AccountStatus>>({})
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [runMessage, setRunMessage] = useState<RunMessage | null>(null)
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [elapsedBefore, setElapsedBefore] = useState(0)
  const [runEstimate, setRunEstimate] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [copiedCounts, setCopiedCounts] = useState<Partial<Record<Tier, number>>>({})
  const persistRef = useRef({ banker, saveList })
  persistRef.current = { banker, saveList }

  const locked = running || hasRun

  useEffect(() => {
    onRunningChange(running)
  }, [onRunningChange, running])

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        CREATE_ACCOUNT_CHANNEL.status,
        (_event, { planId, status, message }: CreateAccountStatusEvent) => {
          if (!isBatchId(planId)) return
          setStatuses((prev) => ({ ...prev, [planId]: status }))
          if (message) console.error(`[CreateAccount:Batch] ${planId}: ${message}`)
        }
      ),
    []
  )

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        CREATE_ACCOUNT_BATCH_CHANNEL.super,
        (_event, { superId, status, upline, password, message, rows }: BatchSuperEvent) => {
          setSupers((prev) => {
            const current = prev[superId] ?? { status: 'pending', rows: [] }
            return {
              ...prev,
              [superId]: {
                status,
                upline: upline ?? current.upline,
                password: password ?? current.password,
                message: message ?? (status === current.status ? current.message : undefined),
                rows: rows ?? current.rows
              }
            }
          })
          if (rows) {
            setStatuses((prev) => ({
              ...prev,
              ...Object.fromEntries(rows.map((row) => [row.id, 'pending' as AccountStatus]))
            }))
          }
          if (password) {
            setText((prev) => {
              const next = replaceLinePassword(prev, superId, password)
              const { banker: current, saveList: save } = persistRef.current
              if (save) localStorage.setItem(listKey(current), next)
              return next
            })
          }
        }
      ),
    []
  )

  useEffect(() => {
    if (runStartedAt === null) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [runStartedAt])

  const tiers = TIERS_BY_LEVEL[LEVEL]
  const rules = useMemo(() => bankerRules(banker), [banker])
  const rows = useMemo(() => parseSuperList(text), [text])
  const invalidRows = rows.filter((row) => row.error)
  const invalidCodeTiers = tiers.filter((tier) => !isSecurityCodeValid(tier, params[tier].code))

  const perSuper = useMemo(() => {
    const plan = buildAccountPlan({
      banker,
      rootAccount: 'SUPER',
      tiers,
      params,
      prefixes: {},
      seed: 0
    })
    return {
      accounts: tiers.reduce((sum, tier) => sum + plan[tier].length, 0),
      counts: countPaceActions(banker, tiers, plan)
    }
  }, [banker, tiers, params])

  const countsFor = (count: number): PaceActionCounts => ({
    create: perSuper.counts.create * count,
    login: (perSuper.counts.login + 1) * count,
    memberLogin: perSuper.counts.memberLogin * count
  })
  const paceCounts = countsFor(rows.length)
  const estimate = estimateDuration(rules.pacing, paceCounts, createPaceScale(paceLevel))

  const segmentElapsed = runStartedAt === null ? 0 : now - runStartedAt
  const elapsed = elapsedBefore + segmentElapsed
  const remaining = runEstimate - segmentElapsed

  const allAccounts = useMemo(
    () => rows.flatMap((row) => supers[row.id]?.rows ?? []),
    [rows, supers]
  )
  const successByTier = tiers
    .map((tier) => ({
      tier,
      items: allAccounts.filter((item) => item.tier === tier && statuses[item.id] === 'success')
    }))
    .filter(({ items }) => items.length > 0)
  const successAccounts = allAccounts.filter((item) => statuses[item.id] === 'success').length

  const superCounts = useMemo(() => {
    const result = { success: 0, failed: 0, stopped: 0, active: 0, pending: 0 }
    rows.forEach((row) => {
      const status = supers[row.id]?.status ?? 'pending'
      if (BATCH_ACTIVE_STATUSES.includes(status)) result.active++
      else result[status as 'success' | 'failed' | 'stopped' | 'pending']++
    })
    return result
  }, [rows, supers])

  const resumable = rows.filter((row) => {
    const state = supers[row.id]
    if (!state || (state.status !== 'stopped' && state.status !== 'failed')) return false
    return !state.rows.some((item) => statuses[item.id] === 'success')
  })
  const canResume = hasRun && !running && resumable.length > 0

  const canStart =
    !locked &&
    rows.length > 0 &&
    !invalidRows.length &&
    !invalidCodeTiers.length &&
    perSuper.accounts > 0

  const resetResult = () => {
    setSupers({})
    setStatuses({})
    setExpanded({})
    setCopiedCounts({})
    setRunMessage(null)
    setElapsedBefore(0)
  }

  const updateText = (value: string) => {
    if (locked) return
    setText(value)
    if (saveList) localStorage.setItem(listKey(banker), value)
  }

  const toggleSaveList = (checked: boolean) => {
    setSaveList(checked)
    localStorage.setItem(SAVE_LIST_KEY, String(checked))
    if (checked) localStorage.setItem(listKey(banker), text)
    else clearSavedLists()
  }

  const changeBanker = (value: string) => {
    if (locked) return
    setBanker(value)
    if (saveList) setText(readSavedList(value))
    resetResult()
  }

  const updateParam = (tier: Tier, key: keyof TierParams, value: string) => {
    if (locked) return
    setParams((prev) => ({ ...prev, [tier]: { ...prev[tier], [key]: value } }))
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    writePaceLevel(value)
  }

  const runItems = async (items: SuperRow[], before: number) => {
    const ids = new Set(items.map((row) => row.id))
    const ownsAccount = (accountId: string) => ids.has(accountId.split('|')[0])
    setSupers((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((row) => [row.id, { status: 'pending', rows: [] }]))
    }))
    setStatuses((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ownsAccount(id)))
    )
    setRunMessage(null)
    setCopiedCounts({})

    const payload: CreateAccountBatchPayload = {
      banker,
      level: LEVEL,
      tiers,
      params,
      paceLevel,
      supers: toBatchSupers(items)
    }
    const startedAt = Date.now()
    setRunning(true)
    setElapsedBefore(before)
    setRunEstimate(
      estimateDuration(rules.pacing, countsFor(items.length), createPaceScale(paceLevel)).avg
    )
    setRunStartedAt(startedAt)
    try {
      const result: CreateAccountResult = await window.electron.ipcRenderer.invoke(
        CREATE_ACCOUNT_BATCH_CHANNEL.start,
        payload
      )
      if (result.stopped) {
        setRunMessage({ tone: 'info', text: result.message || t('run_stopped') })
        setSupers((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([id, state]) => [
              id,
              ids.has(id) &&
              (state.status === 'pending' || BATCH_ACTIVE_STATUSES.includes(state.status))
                ? { ...state, status: 'stopped' }
                : state
            ])
          )
        )
        setStatuses((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([id, status]) => [
              id,
              ownsAccount(id) && (status === 'pending' || status === 'processing')
                ? 'stopped'
                : status
            ])
          )
        )
      } else if (!result.success) {
        setRunMessage({ tone: 'error', text: result.message || t('start_failed') })
      } else {
        setRunMessage({ tone: 'success', text: result.message || t('progress_done') })
      }
    } catch (error) {
      setRunMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setRunning(false)
      setStopping(false)
      setElapsedBefore(before + Date.now() - startedAt)
      setRunStartedAt(null)
      setHasRun(true)
    }
  }

  const handleStart = async () => {
    if (!canStart) return
    resetResult()
    await runItems(rows, 0)
  }

  const handleResume = async () => {
    if (!canResume) return
    await runItems(resumable, elapsed)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(CREATE_ACCOUNT_CHANNEL.stop)
  }

  const handleClear = () => {
    if (running) return
    setHasRun(false)
    resetResult()
  }

  const copySuccess = async (tier: Tier, items: BatchAccountRow[]) => {
    const ordered = tier === 'member' ? interleaveMembers(items) : items
    await copyTable(
      ordered.map((item) => [
        item.loginName,
        item.password,
        ...(tier === 'member' ? [] : [item.code])
      ])
    )
    setCopiedCounts((prev) => ({ ...prev, [tier]: items.length }))
  }

  const rowErrorText = (error: SuperRowError) =>
    error === 'over_limit'
      ? t('batch_error_over_limit', { max: MAX_BATCH_SUPERS })
      : t(`batch_error_${error}`)

  const stateText = stopping
    ? t('progress_stopping')
    : running
      ? remaining > 0
        ? t('running_elapsed', {
            elapsed: formatClock(elapsed),
            remaining: formatDuration(remaining)
          })
        : t('running_overtime', { elapsed: formatClock(elapsed) })
      : superCounts.stopped
        ? t('progress_stopped')
        : superCounts.failed
          ? t('progress_done_with_errors')
          : t('progress_done')

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card
        title={t('batch_section_title')}
        description={t('batch_section_desc', { max: MAX_BATCH_SUPERS })}
        footer={
          <>
            <span className="text-[11px] text-slate-500">
              {invalidRows.length
                ? t('batch_invalid_rows', { count: invalidRows.length })
                : t('batch_list_hint')}
            </span>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-600">
              <Checkbox
                checked={saveList}
                onCheckedChange={(checked) => toggleSaveList(checked === true)}
              />
              {t('batch_save_list')}
            </label>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-x-6 gap-y-3 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <Field label={t('banker')}>
              <Select
                value={banker}
                options={BANKERS}
                disabled={locked}
                onChange={changeBanker}
                renderLabel={(value) => value}
              />
            </Field>
            <Field label={t('level')}>
              <Select
                value={LEVEL}
                options={[LEVEL]}
                onChange={() => undefined}
                renderLabel={(value) => t(`level_${value}`)}
              />
            </Field>
            <div className="mt-1 rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-600 ring-1 ring-inset ring-border-default/70">
              <div className="flex justify-between gap-2">
                <span>{t('batch_super_count')}</span>
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    rows.length > MAX_BATCH_SUPERS ? 'text-red-500' : 'text-text-default'
                  )}
                >
                  {rows.length}/{MAX_BATCH_SUPERS}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>{t('batch_accounts_per_super')}</span>
                <span className="font-semibold tabular-nums text-text-default">
                  {perSuper.accounts}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>{t('batch_accounts_total')}</span>
                <span className="font-semibold tabular-nums text-main-color">
                  {perSuper.accounts * rows.length}
                </span>
              </div>
            </div>
          </div>

          <Field label={t('batch_super_list')} required>
            <div className="relative">
              <textarea
                value={text}
                onChange={(e) => updateText(e.target.value)}
                placeholder={t('batch_super_list_placeholder')}
                disabled={locked}
                spellCheck={false}
                rows={8}
                className={cn(
                  controlClass,
                  'custom-scrollbar h-auto resize-y py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                )}
              />
              {text && !locked && (
                <button
                  type="button"
                  tabIndex={-1}
                  title={t('batch_clear_list')}
                  onClick={() => updateText('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
                >
                  <CrossCircledIcon className="size-4" />
                </button>
              )}
            </div>
            {invalidRows.length > 0 && (
              <ul className="custom-scrollbar max-h-24 overflow-auto text-[11px] text-red-500">
                {invalidRows.map((row) => (
                  <li key={row.id}>
                    {t('batch_line', { line: row.line })} · {row.loginName}:{' '}
                    {row.error && rowErrorText(row.error)}
                  </li>
                ))}
              </ul>
            )}
          </Field>
        </div>
      </Card>

      <Card
        title={t('parameters')}
        description={t('batch_parameters_desc')}
        extra={
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex flex-wrap items-center gap-1.5 rounded-md bg-amber-50 px-3 py-1 text-xs text-amber-800 ring-1 ring-inset ring-amber-200">
              <span>
                {t('first_login_password', {
                  tiers: rules.firstLoginTiers.map((tier) => t(`tier_${tier}`)).join(', ')
                })}
                :
              </span>
              <code className="select-all rounded bg-white px-1.5 py-px font-mono font-semibold text-amber-900 ring-1 ring-inset ring-amber-200">
                {FIRST_LOGIN_PASSWORD}
              </code>
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => !locked && setParams(DEFAULT_PARAMS)}
              disabled={locked}
            >
              <ReloadIcon />
              {t('reset_default')}
            </Button>
          </div>
        }
      >
        <ParamsTable tiers={tiers} params={params} disabled={locked} onChange={updateParam} />
        <div className="-mx-4 -mb-4 mt-4 border-t border-border-default/70 px-4 py-3">
          <PaceControl
            level={paceLevel}
            pacing={rules.pacing}
            counts={paceCounts}
            estimate={estimate}
            disabled={locked}
            onChange={changePaceLevel}
          />
        </div>
      </Card>

      {(running || hasRun) && (
        <Card
          title={t('batch_result_title')}
          description={t('batch_result_desc', { count: rows.length, accounts: successAccounts })}
          extra={
            <div className="flex items-center gap-1">
              {successByTier.map(({ tier, items }) => {
                const copied = copiedCounts[tier] === items.length
                return (
                  <Button
                    key={tier}
                    variant="ghost"
                    size="sm"
                    onClick={() => copySuccess(tier, items)}
                  >
                    {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
                    {copied
                      ? t('copied_tier', { tier: t(`tier_${tier}`) })
                      : t('copy_success_tier', { count: items.length, tier: t(`tier_${tier}`) })}
                  </Button>
                )
              })}
            </div>
          }
        >
          <div className="custom-scrollbar -m-4 overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-[13px] text-text-default">
              <thead>
                <tr className="bg-slate-50 text-left text-[11px] text-slate-500">
                  <th className="w-10 px-3 py-1.5 font-medium">#</th>
                  <th className="px-3 py-1.5 font-medium">{t('login_name')}</th>
                  <th className="px-3 py-1.5 font-medium">{t('batch_col_super')}</th>
                  <th className="px-3 py-1.5 font-medium">{t('col_status')}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{t('batch_col_created')}</th>
                  <th className="px-3 py-1.5 font-medium">{t('batch_col_note')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const state = supers[row.id]
                  const status = state?.status ?? 'pending'
                  const items = state?.rows ?? []
                  const created = items.filter((item) => statuses[item.id] === 'success').length
                  const open = !!expanded[row.id]
                  return (
                    <Fragment key={row.id}>
                      <tr
                        onClick={() =>
                          items.length && setExpanded((prev) => ({ ...prev, [row.id]: !open }))
                        }
                        className={cn(
                          'border-t border-border-default/50',
                          items.length && 'cursor-pointer hover:bg-slate-50/60',
                          BATCH_ACTIVE_STATUSES.includes(status) && 'bg-amber-50/30'
                        )}
                      >
                        <td className="px-3 py-1 text-[11px] text-slate-500">
                          <span className="flex items-center gap-1">
                            <ChevronRightIcon
                              className={cn(
                                'size-3.5 text-slate-400 transition-transform',
                                open && 'rotate-90',
                                !items.length && 'invisible'
                              )}
                            />
                            {index + 1}
                          </span>
                        </td>
                        <td className="px-3 py-1 font-medium">{row.loginName}</td>
                        <td className="px-3 py-1">{state?.upline ?? '—'}</td>
                        <td className="px-3 py-1">
                          <Badge className={SUPER_STATUS_STYLES[status]}>
                            {t(`batch_status_${status}`)}
                          </Badge>
                        </td>
                        <td className="px-3 py-1 text-right tabular-nums">
                          {items.length ? `${created}/${items.length}` : '—'}
                        </td>
                        <td className="max-w-md px-3 py-1 text-[11px]">
                          {state?.password && (
                            <span className="block text-amber-700">
                              {t('batch_password_changed', { password: state.password })}
                            </span>
                          )}
                          {state?.message && (
                            <span
                              className={cn(
                                'block break-all',
                                status === 'failed' ? 'text-red-500' : 'text-slate-500'
                              )}
                            >
                              {state.message}
                            </span>
                          )}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/50">
                          <td colSpan={6} className="px-3 pb-2 pt-1">
                            <table className="w-full border-collapse overflow-hidden rounded-md bg-white text-[12px] ring-1 ring-inset ring-border-default/70">
                              <thead>
                                <tr className="text-left text-[11px] text-slate-500">
                                  <th className="px-3 py-1 font-medium">{t('col_tier')}</th>
                                  <th className="px-3 py-1 font-medium">{t('col_parent')}</th>
                                  <th className="px-3 py-1 font-medium">
                                    {t('col_created_account')}
                                  </th>
                                  <th className="px-3 py-1 font-medium">{t('col_login_name')}</th>
                                  <th className="px-3 py-1 font-medium">{t('col_password')}</th>
                                  <th className="px-3 py-1 font-medium">{t('col_code')}</th>
                                  <th className="px-3 py-1 font-medium">{t('col_status')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {items.slice(0, MAX_VISIBLE_ROWS).map((item) => {
                                  const itemStatus = statuses[item.id]
                                  return (
                                    <tr
                                      key={item.id}
                                      className="select-text border-t border-border-default/50"
                                    >
                                      <td className="px-3 py-0.5">
                                        <span
                                          className={cn(
                                            'inline-flex rounded-full px-2 py-px text-[10px] font-medium ring-1 ring-inset',
                                            TIER_STYLES[item.tier]
                                          )}
                                        >
                                          {item.label}
                                        </span>
                                      </td>
                                      <td className="px-3 py-0.5 text-slate-600">{item.parent}</td>
                                      <td className="px-3 py-0.5 font-medium">
                                        {item.tier === 'member' ? '' : item.account}
                                      </td>
                                      <td className="px-3 py-0.5">{item.loginName}</td>
                                      <td className="px-3 py-0.5 font-mono text-xs">
                                        {item.password}
                                      </td>
                                      <td className="px-3 py-0.5 font-mono text-xs">{item.code}</td>
                                      <td className="px-3 py-0.5">
                                        {itemStatus ? (
                                          <Badge className={ACCOUNT_STATUS_STYLES[itemStatus]}>
                                            {t(`status_${itemStatus}`)}
                                          </Badge>
                                        ) : (
                                          <span className="text-slate-400">—</span>
                                        )}
                                      </td>
                                    </tr>
                                  )
                                })}
                              </tbody>
                            </table>
                            {items.length > MAX_VISIBLE_ROWS && (
                              <p className="mt-1 text-[11px] text-slate-500">
                                {t('more_rows', { count: items.length - MAX_VISIBLE_ROWS })}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ActionBar
        progress={
          (running || hasRun) && (
            <RunProgress
              title={t('progress')}
              countText={t('batch_progress_count', {
                done: superCounts.success + superCounts.failed,
                total: rows.length,
                accounts: successAccounts
              })}
              stateText={stateText}
              stateTone={!running && !superCounts.stopped && superCounts.failed ? 'error' : 'muted'}
              total={rows.length}
              done={superCounts.success + superCounts.failed}
              segments={[
                {
                  key: 'success',
                  label: t('batch_status_success'),
                  count: superCounts.success,
                  color: 'bg-emerald-500'
                },
                {
                  key: 'failed',
                  label: t('batch_status_failed'),
                  count: superCounts.failed,
                  color: 'bg-red-500'
                },
                {
                  key: 'stopped',
                  label: t('batch_status_stopped'),
                  count: superCounts.stopped,
                  color: 'bg-slate-400',
                  hideInBar: true
                },
                {
                  key: 'active',
                  label: t('batch_status_processing'),
                  count: superCounts.active,
                  color: 'bg-amber-400',
                  active: true
                }
              ]}
              pending={{ label: t('batch_status_pending'), count: superCounts.pending }}
            />
          )
        }
        message={
          runMessage ? (
            <span
              className={cn(
                'break-all',
                runMessage.tone === 'error'
                  ? 'text-red-500'
                  : runMessage.tone === 'success'
                    ? 'text-emerald-600'
                    : 'text-amber-600'
              )}
            >
              {runMessage.text}
            </span>
          ) : running || hasRun ? null : !rows.length ? (
            <span className="text-slate-500">{t('batch_start_hint')}</span>
          ) : invalidRows.length ? (
            <span className="text-red-500">
              {t('batch_invalid_rows', { count: invalidRows.length })}
            </span>
          ) : invalidCodeTiers.length ? (
            <span className="text-red-500">
              {t('start_code_error', {
                tiers: invalidCodeTiers.map((tier) => t(`tier_${tier}`)).join(', '),
                length: SECURITY_CODE_LENGTH
              })}
            </span>
          ) : (
            <span className="tabular-nums text-slate-600">
              {t('batch_start_summary', {
                supers: rows.length,
                accounts: perSuper.accounts * rows.length,
                time: formatDuration(estimate.avg)
              })}
            </span>
          )
        }
        actions={
          running ? (
            <Button
              variant="outline"
              onClick={handleStop}
              disabled={stopping}
              className="h-8 min-w-28 text-[13px]"
            >
              <StopIcon />
              {t(stopping ? 'stopping' : 'stop')}
            </Button>
          ) : hasRun ? (
            <div className="flex items-center gap-2">
              {canResume && (
                <Button onClick={handleResume} className="h-8 min-w-28 text-[13px]">
                  <PlayIcon />
                  {t('batch_resume', { count: resumable.length })}
                </Button>
              )}
              <Button variant="outline" onClick={handleClear} className="h-8 min-w-28 text-[13px]">
                <ReloadIcon />
                {t('clear')}
              </Button>
            </div>
          ) : (
            <Button onClick={handleStart} disabled={!canStart} className="h-8 min-w-28 text-[13px]">
              <PlayIcon />
              {t('start')}
            </Button>
          )
        }
      />
    </div>
  )
}
