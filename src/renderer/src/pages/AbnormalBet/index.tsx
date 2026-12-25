import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CalendarIcon,
  CheckIcon,
  ClipboardCopyIcon,
  CrossCircledIcon,
  PlayIcon,
  ReloadIcon,
  StopIcon
} from '@radix-ui/react-icons'
import DateInput from '@renderer/pages/AbnormalBet/DateInput'
import ExportFileButton from '@renderer/pages/AbnormalBet/ExportFileButton'
import {
  parseSuperList,
  type SuperRow,
  toPayloadSupers
} from '@renderer/pages/AbnormalBet/superList'
import SuperSummaryCard from '@renderer/pages/AbnormalBet/SuperSummaryCard'
import TicketTable from '@renderer/pages/AbnormalBet/TicketTable'
import { formatClock } from '@renderer/pages/CreateAccount/PaceControl'
import {
  ABNORMAL_BET_CHANNEL,
  type AbnormalBetPayload,
  type AbnormalBetResult,
  type AbnormalSuperEvent,
  type AbnormalSuperStatus,
  type CancelledBetsFilter,
  type CancelledTicket,
  DATE_RANGES,
  type DateRangeKey,
  defaultFilter,
  filterError,
  formatPoints,
  formatRange,
  isAbnormal,
  isoToSiteDate,
  MAX_ABNORMAL_SUPERS,
  resolveDateRange,
  siteDateToIso,
  siteToday,
  summarizeBySuper,
  TICKET_COLUMNS,
  toDayFirst
} from '@shared/abnormalBet'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { copyTable } from '@renderer/lib/clipboard'
import { cn } from '@renderer/lib/utils'

const STATUS_STYLES: Record<AbnormalSuperStatus, string> = {
  pending: 'text-slate-500',
  processing: 'text-amber-600',
  done: 'font-bold text-emerald-600',
  failed: 'font-bold text-red-600',
  stopped: 'font-medium text-slate-500'
}

const PROGRESS_SEGMENTS: { status: Exclude<AbnormalSuperStatus, 'pending'>; color: string }[] = [
  { status: 'done', color: 'bg-emerald-500' },
  { status: 'failed', color: 'bg-red-500' },
  { status: 'stopped', color: 'bg-slate-400' },
  { status: 'processing', color: 'bg-amber-400' }
]

interface SiteRange {
  fromDate: string
  toDate: string
}

const previewRange = (filter: CancelledBetsFilter, now: number): SiteRange | null => {
  if (filterError(filter)) return null
  try {
    return resolveDateRange(filter, siteToday(now))
  } catch {
    return null
  }
}

const SAVE_SUPERS_KEY = 'abnormalBet.saveSupers'
const SUPERS_KEY = 'abnormalBet.supers'

const readSaveSupers = () => localStorage.getItem(SAVE_SUPERS_KEY) === 'true'

const readSavedSupers = () => (readSaveSupers() ? (localStorage.getItem(SUPERS_KEY) ?? '') : '')

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

export default function AbnormalBet() {
  const { t } = useTranslation('layout', { keyPrefix: 'abnormal_bet_page' })

  const [supersText, setSupersText] = useState(readSavedSupers)
  const [saveSupers, setSaveSupers] = useState(readSaveSupers)
  const [statuses, setStatuses] = useState<Record<string, AbnormalSuperStatus>>({})
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [retryable, setRetryable] = useState<Record<string, boolean>>({})
  const [checked, setChecked] = useState<Record<string, number>>({})
  const [tickets, setTickets] = useState<Record<string, CancelledTicket[]>>({})
  const [filter, setFilter] = useState<CancelledBetsFilter>(defaultFilter)
  const [siteRange, setSiteRange] = useState<SiteRange | null>(null)
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [runMessage, setRunMessage] = useState<RunMessage | null>(null)
  const [stoppedRun, setStoppedRun] = useState(false)
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [elapsedBefore, setElapsedBefore] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [copied, setCopied] = useState(false)

  const locked = running || hasRun

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        ABNORMAL_BET_CHANNEL.status,
        (_event, event: AbnormalSuperEvent) => {
          const { id, status } = event
          setStatuses((prev) => ({ ...prev, [id]: status }))
          setMessages((prev) => {
            if (event.message) return { ...prev, [id]: event.message }
            const { [id]: _removed, ...rest } = prev
            return rest
          })
          setRetryable((prev) => ({ ...prev, [id]: !!event.retryable }))
          const { fromDate, toDate } = event
          if (fromDate && toDate) setSiteRange({ fromDate, toDate })
          if (event.checked !== undefined) {
            setChecked((prev) => ({ ...prev, [id]: event.checked as number }))
          }
          if (event.tickets) setTickets((prev) => ({ ...prev, [id]: event.tickets ?? [] }))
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

  const rows = useMemo(() => parseSuperList(supersText), [supersText])
  const invalidRows = rows.filter((row) => row.error)
  const invalidFilter = filterError(filter)
  const range = siteRange ?? previewRange(filter, now)
  const rangeLabel = range ? formatRange(range.fromDate, range.toDate) : ''
  const elapsed = elapsedBefore + (runStartedAt === null ? 0 : now - runStartedAt)

  const counts = useMemo(() => {
    const result: Record<AbnormalSuperStatus, number> = {
      pending: 0,
      processing: 0,
      done: 0,
      failed: 0,
      stopped: 0
    }
    rows.forEach((row) => {
      const status = statuses[row.id]
      if (status) result[status]++
    })
    return result
  }, [rows, statuses])

  const abnormalTickets = useMemo(
    () => rows.flatMap((row) => (tickets[row.id] ?? []).filter(isAbnormal)),
    [rows, tickets]
  )
  const summary = useMemo(() => summarizeBySuper(abnormalTickets), [abnormalTickets])
  const totalChecked = rows.reduce((sum, row) => sum + (checked[row.id] ?? 0), 0)
  const superSummary = (id: string) => summarizeBySuper(tickets[id] ?? [])

  const canStart = !locked && rows.length > 0 && !invalidRows.length && !invalidFilter
  const continueRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          statuses[row.id] === 'stopped' || (statuses[row.id] === 'failed' && retryable[row.id])
      ),
    [rows, statuses, retryable]
  )
  const canContinue = hasRun && !running && continueRows.length > 0

  const resetResult = () => {
    setStatuses({})
    setMessages({})
    setRetryable({})
    setChecked({})
    setTickets({})
    setSiteRange(null)
    setElapsedBefore(0)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)
  }

  const toggleSaveSupers = (checked: boolean) => {
    setSaveSupers(checked)
    localStorage.setItem(SAVE_SUPERS_KEY, String(checked))
    if (checked) localStorage.setItem(SUPERS_KEY, supersText)
    else localStorage.removeItem(SUPERS_KEY)
  }

  const updateFilter = (patch: Partial<CancelledBetsFilter>) => {
    if (locked) return
    setFilter((prev) => ({ ...prev, ...patch }))
  }

  const changeRange = (value: DateRangeKey) => {
    if (locked) return
    setFilter((prev) => {
      if (value !== 'specific' || (prev.fromDate && prev.toDate)) return { ...prev, range: value }
      const current = previewRange(prev, Date.now())
      return {
        ...prev,
        range: value,
        fromDate: current?.fromDate ?? '',
        toDate: current?.toDate ?? ''
      }
    })
  }

  const editSupers = (value: string) => {
    if (locked) return
    setSupersText(value)
    if (saveSupers) localStorage.setItem(SUPERS_KEY, value)
    resetResult()
  }

  const runRows = async (items: SuperRow[], before: number) => {
    const ids = new Set(items.map((row) => row.id))
    const forget = <T,>(prev: Record<string, T>) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id)))
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((row) => [row.id, 'pending']))
    }))
    setMessages(forget)
    setRetryable(forget)
    setChecked(forget)
    setTickets(forget)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)

    const payload: AbnormalBetPayload = { supers: toPayloadSupers(items), filter }
    const startedAt = Date.now()
    setRunning(true)
    setElapsedBefore(before)
    setRunStartedAt(startedAt)
    try {
      const result: AbnormalBetResult = await window.electron.ipcRenderer.invoke(
        ABNORMAL_BET_CHANNEL.start,
        payload
      )
      if (result.stopped) {
        setStoppedRun(true)
        setRunMessage({ tone: 'info', text: result.message || t('run_stopped') })
        setStatuses((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([id, status]) => [
              id,
              ids.has(id) && (status === 'pending' || status === 'processing') ? 'stopped' : status
            ])
          )
        )
      } else if (!result.success) {
        setRunMessage({ tone: 'error', text: result.message || t('run_failed') })
      } else {
        setRunMessage({ tone: 'success', text: t('run_success', { count: items.length }) })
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
    await runRows(rows, 0)
  }

  const handleContinue = async () => {
    if (!canContinue) return
    await runRows(continueRows, elapsed)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(ABNORMAL_BET_CHANNEL.stop)
  }

  const handleReset = () => {
    if (running) return
    setHasRun(false)
    resetResult()
  }

  const handleCopy = async () => {
    if (!abnormalTickets.length) return
    await copyTable(
      abnormalTickets.map((ticket) =>
        TICKET_COLUMNS.map((column) => toDayFirst(ticket[column.key]))
      ),
      TICKET_COLUMNS.map((column) => column.label)
    )
    setCopied(true)
  }

  const buildExportInput = () => ({
    rangeLabel,
    tickets: abnormalTickets,
    summaryLabels: {
      sheet: t('summary_sheet'),
      superName: t('summary_col_super'),
      count: t('summary_col_count'),
      points: t('summary_col_points'),
      total: t('summary_total')
    }
  })

  const logStatus = (row: SuperRow) => {
    if (row.error) {
      return {
        text: t(`error_${row.error}`, { max: MAX_ABNORMAL_SUPERS }),
        className: 'text-red-600'
      }
    }
    const status = statuses[row.id] ?? 'pending'
    if (status === 'done') {
      const { count: found, stake } = superSummary(row.id)
      return {
        text: t('status_done_detail', { count: found, points: formatPoints(stake) }),
        className: found ? 'font-bold text-red-600' : STATUS_STYLES.done
      }
    }
    return { text: t(`status_${status}`), className: STATUS_STYLES[status] }
  }

  const finished = counts.done + counts.failed
  const progressState = stopping
    ? t('stopping')
    : running
      ? t('running_elapsed', { elapsed: formatClock(elapsed) })
      : stoppedRun
        ? t('run_stopped')
        : counts.failed
          ? t('progress_done_with_errors')
          : t('progress_done')

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card title={t('title')} description={t('title_desc')}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Field label={t('banker')}>
                <div
                  className={cn(
                    controlClass,
                    'flex items-center bg-slate-50 font-semibold hover:border-border-default'
                  )}
                >
                  VIVA88
                </div>
              </Field>
              <Field label={t('date_option')}>
                <Select
                  value={filter.range}
                  options={DATE_RANGES.map((item) => item.key)}
                  disabled={locked}
                  onChange={changeRange}
                  renderLabel={(value) => t(`range_${value}`)}
                />
              </Field>
              {filter.range === 'specific' && (
                <>
                  <Field label={t('from_date')}>
                    <DateInput
                      value={siteDateToIso(filter.fromDate)}
                      onChange={(value) => updateFilter({ fromDate: isoToSiteDate(value) })}
                      disabled={locked}
                    />
                  </Field>
                  <Field label={t('to_date')}>
                    <DateInput
                      value={siteDateToIso(filter.toDate)}
                      onChange={(value) => updateFilter({ toDate: isoToSiteDate(value) })}
                      disabled={locked}
                    />
                  </Field>
                </>
              )}
            </div>

            <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              {rangeLabel && (
                <span className="flex items-center gap-1.5 font-semibold text-main-color">
                  <CalendarIcon />
                  {t(`range_${filter.range}`)}
                  <span className="font-normal tabular-nums text-slate-600">
                    ({toDayFirst(rangeLabel)} · {t('site_timezone')})
                  </span>
                  <span className="group relative flex cursor-help items-center">
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3.5 w-3.5 text-slate-400 group-hover:text-main-color"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <circle cx="8" cy="8" r="6.5" />
                      <path d="M8 7.25v4" strokeLinecap="round" />
                      <circle cx="8" cy="4.9" r="0.4" fill="currentColor" />
                    </svg>
                    <span className="pointer-events-none invisible absolute left-1/2 top-full z-20 mt-1.5 w-72 -translate-x-1/2 rounded-md bg-slate-800 px-3 py-2 text-[11px] font-normal leading-relaxed text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100">
                      {t('site_timezone_hint')}
                    </span>
                  </span>
                </span>
              )}
              {invalidFilter && (
                <span className="text-red-500">{t(`filter_error_${invalidFilter}`)}</span>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-medium text-slate-600">
                  {t('super_list')}
                  <span className="ml-0.5 text-red-500">*</span>
                </span>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-600">
                  <Checkbox
                    checked={saveSupers}
                    onCheckedChange={(checked) => toggleSaveSupers(checked === true)}
                  />
                  {t('save_supers')}
                </label>
              </div>
              <div className="relative">
                <textarea
                  value={supersText}
                  onChange={(e) => editSupers(e.target.value)}
                  placeholder={t('super_list_placeholder')}
                  disabled={locked}
                  spellCheck={false}
                  rows={14}
                  className={cn(
                    controlClass,
                    'custom-scrollbar h-auto resize-y py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                  )}
                />
                {supersText && !locked && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('clear_list')}
                    onClick={() => editSupers('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
                  >
                    <CrossCircledIcon className="size-4" />
                  </button>
                )}
              </div>
              <span className="flex justify-between gap-3 text-[11px] text-slate-500">
                <span>{t('super_list_hint')}</span>
                <span
                  className={cn(
                    'shrink-0 tabular-nums',
                    rows.length > MAX_ABNORMAL_SUPERS && 'font-semibold text-red-600'
                  )}
                >
                  {rows.length}/{MAX_ABNORMAL_SUPERS}
                </span>
              </span>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default/70 pb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                {t('log_result')}
              </span>
              {(running || hasRun) && (
                <div className="flex items-center gap-2 text-[11px] tabular-nums">
                  <span className="font-semibold text-red-600">
                    {t('count_tickets', { count: abnormalTickets.length })}
                  </span>
                  <span className="font-semibold text-emerald-600">
                    {t('count_done', { count: counts.done })}
                  </span>
                  <span className="font-semibold text-red-600">
                    {t('count_failed', { count: counts.failed })}
                  </span>
                  <span className="text-slate-500">
                    {finished}/{rows.length}
                  </span>
                </div>
              )}
            </div>

            <div className="custom-scrollbar h-[22rem] overflow-y-auto pr-1 font-mono text-xs leading-5 lg:h-auto lg:max-h-[50vh] lg:min-h-[22rem]">
              {!rows.length ? (
                <p className="pt-2 font-sans text-[11px] text-slate-400">{t('log_empty')}</p>
              ) : (
                <ul>
                  {rows.map((row) => {
                    const status = logStatus(row)
                    const message = messages[row.id]
                    return (
                      <li
                        key={row.id}
                        className={cn(
                          'rounded px-1 py-px',
                          statuses[row.id] === 'processing' && 'bg-amber-50'
                        )}
                      >
                        <span className="text-text-default">{row.loginName}</span>
                        <span className="text-slate-400"> - </span>
                        <span className={status.className}>{status.text}</span>
                        {message && (
                          <span className="break-words font-sans text-[11px] text-red-500">
                            {' '}
                            ({message})
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </Card>

      {(hasRun || running) && <SuperSummaryCard summary={summary} />}

      <Card
        title={t('table_title')}
        description={
          hasRun || running
            ? t('table_desc', {
                range: toDayFirst(rangeLabel),
                total: totalChecked,
                count: abnormalTickets.length,
                supers: summary.rows.length
              })
            : t('table_desc_idle')
        }
        extra={
          <div className="flex items-start gap-2">
            {abnormalTickets.length > 0 && (
              <>
                <Button variant="ghost" size="sm" onClick={handleCopy} className="h-8 px-2">
                  {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
                  {t(copied ? 'copied' : 'copy_table')}
                </Button>
                <ExportFileButton disabled={!hasRun || running} buildInput={buildExportInput} />
              </>
            )}
          </div>
        }
      >
        <TicketTable tickets={abnormalTickets} />
      </Card>

      <ActionBar
        progress={
          (running || hasRun) && (
            <RunProgress
              title={t('progress')}
              countText={t('progress_count', { done: finished, total: rows.length })}
              stateText={progressState}
              stateTone={!running && !stoppedRun && counts.failed ? 'error' : 'muted'}
              total={rows.length}
              done={finished}
              segments={PROGRESS_SEGMENTS.map(({ status, color }) => ({
                key: status,
                label: t(`progress_${status}`),
                count: counts[status],
                color,
                active: status === 'processing',
                hideInBar: status === 'stopped'
              }))}
              pending={{
                label: t('progress_pending'),
                count: rows.length - finished - counts.processing - counts.stopped
              }}
            />
          )
        }
        message={
          runMessage ? (
            <span
              className={cn(
                'break-all',
                runMessage.tone === 'error' && 'text-red-500',
                runMessage.tone === 'info' && 'text-amber-600',
                runMessage.tone === 'success' && 'text-emerald-600'
              )}
            >
              {runMessage.text}
            </span>
          ) : running || hasRun ? null : !rows.length ? (
            <span className="text-slate-500">{t('start_hint')}</span>
          ) : invalidRows.length ? (
            <span className="text-red-500">
              {t('start_list_error', { count: invalidRows.length })}
            </span>
          ) : invalidFilter ? (
            <span className="text-red-500">{t(`filter_error_${invalidFilter}`)}</span>
          ) : null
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
              {canContinue && (
                <Button onClick={handleContinue} className="h-8 min-w-28 text-[13px]">
                  <PlayIcon />
                  {t('continue', { count: continueRows.length })}
                </Button>
              )}
              <Button variant="outline" onClick={handleReset} className="h-8 min-w-28 text-[13px]">
                <ReloadIcon />
                {t('reset')}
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
