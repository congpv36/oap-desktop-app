import { useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ClipboardCopyIcon,
  CrossCircledIcon,
  FileTextIcon,
  PlayIcon,
  ReloadIcon,
  StopIcon
} from '@radix-ui/react-icons'
import { formatClock, useFormatDuration } from '@renderer/pages/CreateAccount/PaceControl'
import {
  parseSuperList,
  splitLegacyList,
  type SuperRow,
  toItems,
  trimNewValues
} from '@renderer/pages/SuperCredential/superList'
import { bankerRules } from '@shared/createAccount'
import {
  DEFAULT_PACE_LEVEL,
  estimateDuration,
  isPaceLevel,
  PACE_LEVELS,
  type PaceLevel,
  paceScale
} from '@shared/pacing'
import {
  checkNewValue,
  MAX_CREDENTIAL_SUPERS,
  SUPER_CREDENTIAL_BANKERS,
  SUPER_CREDENTIAL_CHANNEL,
  SUPER_CREDENTIAL_MODES,
  type SuperCredentialBanker,
  type SuperCredentialItem,
  type SuperCredentialMode,
  type SuperCredentialPayload,
  type SuperCredentialResult,
  type SuperCredentialStatus,
  type SuperCredentialStatusEvent
} from '@shared/superCredential'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { copyTable } from '@renderer/lib/clipboard'
import { cn } from '@renderer/lib/utils'

const PACE_LEVEL_KEY = 'superCredential.paceLevel'
const SAVE_SUPERS_KEY = 'superCredential.saveSupers'

const supersKey = (banker: string) => `superCredential.supers.${banker}`

const newValuesKey = (banker: string) => `superCredential.newValues.${banker}`

const readSaveSupers = () => localStorage.getItem(SAVE_SUPERS_KEY) === 'true'

const readSavedLists = (banker: string) => {
  if (!readSaveSupers()) return { supers: '', newValues: '' }
  const supers = localStorage.getItem(supersKey(banker)) ?? ''
  const newValues = localStorage.getItem(newValuesKey(banker))
  if (newValues === null) return splitLegacyList(supers)
  return { supers, newValues }
}

const saveLists = (banker: string, supers: string, newValues: string) => {
  localStorage.setItem(supersKey(banker), supers)
  localStorage.setItem(newValuesKey(banker), newValues)
}

const clearSavedLists = () =>
  SUPER_CREDENTIAL_BANKERS.forEach((banker) => {
    localStorage.removeItem(supersKey(banker))
    localStorage.removeItem(newValuesKey(banker))
  })

const readPaceLevel = (): PaceLevel => {
  const saved = localStorage.getItem(PACE_LEVEL_KEY)
  return isPaceLevel(saved) ? saved : DEFAULT_PACE_LEVEL
}

const STATUS_STYLES: Record<SuperCredentialStatus, string> = {
  pending: 'text-slate-500',
  processing: 'text-amber-600',
  changed: 'font-bold text-blue-700',
  failed: 'font-bold text-red-600',
  stopped: 'font-medium text-slate-500'
}

const PROGRESS_SEGMENTS: {
  status: Exclude<SuperCredentialStatus, 'pending'>
  color: string
}[] = [
  { status: 'changed', color: 'bg-blue-600' },
  { status: 'failed', color: 'bg-red-500' },
  { status: 'stopped', color: 'bg-slate-400' },
  { status: 'processing', color: 'bg-amber-400' }
]

const INVALID_LOGIN = /invalid username or password/i

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

export default function SuperCredential({
  onRunningChange
}: {
  onRunningChange?: (running: boolean) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'super_credential_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState<SuperCredentialBanker>(SUPER_CREDENTIAL_BANKERS[0])
  const [mode, setMode] = useState<SuperCredentialMode>('password')
  const [lists, setLists] = useState(() => readSavedLists(SUPER_CREDENTIAL_BANKERS[0]))
  const { supers: supersText, newValues: newValuesText } = lists
  const [saveSupers, setSaveSupers] = useState(readSaveSupers)
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(readPaceLevel)
  const [statuses, setStatuses] = useState<Record<string, SuperCredentialStatus>>({})
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [retryable, setRetryable] = useState<Record<string, boolean>>({})
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [runMessage, setRunMessage] = useState<RunMessage | null>(null)
  const [stoppedRun, setStoppedRun] = useState(false)
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [elapsedBefore, setElapsedBefore] = useState(0)
  const [runEstimate, setRunEstimate] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [copied, setCopied] = useState(false)

  const locked = running || hasRun

  useEffect(() => onRunningChange?.(running), [running, onRunningChange])

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        SUPER_CREDENTIAL_CHANNEL.status,
        (_event, { id, status, message, retryable }: SuperCredentialStatusEvent) => {
          setStatuses((prev) => ({ ...prev, [id]: status }))
          setMessages((prev) => {
            if (message) return { ...prev, [id]: message }
            const { [id]: _removed, ...rest } = prev
            return rest
          })
          setRetryable((prev) => ({ ...prev, [id]: !!retryable }))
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

  const rows = useMemo(() => parseSuperList(supersText, newValuesText), [supersText, newValuesText])
  const items = useMemo(() => toItems(rows), [rows])
  const valueErrors = useMemo(
    () =>
      Object.fromEntries(
        items.map((item, index) => [
          item.id,
          rows[index].error ? null : checkNewValue(banker, mode, item)
        ])
      ),
    [items, rows, mode, banker]
  )
  const invalidRows = rows.filter((row) => row.error)
  const invalidValues = items.filter((item) => valueErrors[item.id])
  const rules = useMemo(() => bankerRules(banker), [banker])
  const estimateFor = (count: number) =>
    estimateDuration(
      rules.pacing,
      { create: 0, login: count, memberLogin: 0 },
      paceScale(paceLevel)
    ).avg
  const estimate = useMemo(
    () =>
      estimateDuration(
        rules.pacing,
        { create: 0, login: rows.length, memberLogin: 0 },
        paceScale(paceLevel)
      ),
    [rules, rows.length, paceLevel]
  )

  const segmentElapsed = runStartedAt === null ? 0 : now - runStartedAt
  const elapsed = elapsedBefore + segmentElapsed
  const remaining = runEstimate - segmentElapsed
  const counts = useMemo(() => {
    const result: Record<SuperCredentialStatus, number> = {
      pending: 0,
      processing: 0,
      changed: 0,
      failed: 0,
      stopped: 0
    }
    rows.forEach((row) => {
      const status = statuses[row.id]
      if (status) result[status]++
    })
    return result
  }, [rows, statuses])

  const canStart = !locked && rows.length > 0 && !invalidRows.length && !invalidValues.length
  const continueItems = useMemo(
    () =>
      items.filter(
        (item) =>
          statuses[item.id] === 'stopped' || (statuses[item.id] === 'failed' && retryable[item.id])
      ),
    [items, statuses, retryable]
  )
  const canContinue = hasRun && !running && continueItems.length > 0

  const resetResult = () => {
    setStatuses({})
    setMessages({})
    setRetryable({})
    setElapsedBefore(0)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)
  }

  const applyLists = (supers: string, values: string) => {
    const newValues = trimNewValues(supers, values)
    setLists({ supers, newValues })
    if (saveSupers) saveLists(banker, supers, newValues)
    resetResult()
  }

  const updateSupers = (value: string) => {
    if (!locked) applyLists(value, newValuesText)
  }

  const updateNewValues = (value: string) => {
    if (!locked) applyLists(supersText, value)
  }

  const changeBanker = (value: SuperCredentialBanker) => {
    if (locked || value === banker) return
    setBanker(value)
    setLists(readSavedLists(value))
    resetResult()
  }

  const toggleSaveSupers = (checked: boolean) => {
    setSaveSupers(checked)
    localStorage.setItem(SAVE_SUPERS_KEY, String(checked))
    if (checked) saveLists(banker, supersText, newValuesText)
    else clearSavedLists()
  }

  const changeMode = (value: SuperCredentialMode) => {
    if (locked) return
    setMode(value)
    resetResult()
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    localStorage.setItem(PACE_LEVEL_KEY, value)
  }

  const runItems = async (list: SuperCredentialItem[], before: number) => {
    const ids = new Set(list.map((item) => item.id))
    const forget = <T,>(prev: Record<string, T>) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id)))
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(list.map((item) => [item.id, 'pending']))
    }))
    setMessages(forget)
    setRetryable(forget)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)

    const payload: SuperCredentialPayload = { banker, mode, paceLevel, items: list }
    const startedAt = Date.now()
    setRunning(true)
    setElapsedBefore(before)
    setRunEstimate(estimateFor(list.length))
    setRunStartedAt(startedAt)
    try {
      const result: SuperCredentialResult = await window.electron.ipcRenderer.invoke(
        SUPER_CREDENTIAL_CHANNEL.start,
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
        setRunMessage({
          tone: 'success',
          text: t(`run_success_${mode}`, { count: list.length })
        })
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
    await runItems(items, 0)
  }

  const handleContinue = async () => {
    if (!canContinue) return
    await runItems(continueItems, elapsed)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(SUPER_CREDENTIAL_CHANNEL.stop)
  }

  const handleReset = () => {
    if (running) return
    setHasRun(false)
    resetResult()
  }

  const currentRow = (item: SuperCredentialItem) => {
    const changed = statuses[item.id] === 'changed'
    return [
      item.loginName,
      changed && mode === 'password' ? item.newValue : item.password,
      changed && mode === 'code' ? item.newValue : item.securityCode,
      ...(changed ? [] : [item.newValue])
    ]
  }

  const handleCopy = async () => {
    const changed = items.filter((item) => statuses[item.id] === 'changed')
    if (!changed.length) return
    await copyTable(changed.map(currentRow))
    setCopied(true)
  }

  const handleApply = () => {
    if (running) return
    const next = items.map(currentRow)
    setHasRun(false)
    applyLists(
      next.map((cells) => cells.slice(0, 3).join('\t')).join('\n'),
      next.map((cells) => cells[3] ?? '').join('\n')
    )
  }

  const rowStatus = (row: SuperRow) => {
    if (row.error) {
      return {
        text: t(`error_${row.error}`, { max: MAX_CREDENTIAL_SUPERS }),
        className: 'text-red-600'
      }
    }
    const status = statuses[row.id]
    if (status) return { text: t(`status_${mode}_${status}`), className: STATUS_STYLES[status] }
    const valueError = valueErrors[row.id]
    if (valueError) return { text: t(`value_error_${valueError}`), className: 'text-red-500' }
    return { text: t('status_ready'), className: 'text-slate-500' }
  }

  const runningText =
    remaining > 0
      ? t('running_elapsed', {
          elapsed: formatClock(elapsed),
          remaining: formatDuration(remaining)
        })
      : t('running_overtime', { elapsed: formatClock(elapsed) })

  const finished = counts.changed + counts.failed
  const progressState = stopping
    ? t('stopping')
    : running
      ? runningText
      : stoppedRun
        ? t('run_stopped')
        : counts.failed
          ? t('progress_done_with_errors')
          : t('progress_done')

  const isCode = mode === 'code'

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card title={t('title')} description={t('title_desc')}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600">{t('banker')}:</span>
              <div className="w-40">
                <Select
                  value={banker}
                  options={[...SUPER_CREDENTIAL_BANKERS]}
                  disabled={locked}
                  onChange={changeBanker}
                  renderLabel={(value) => value}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600">{t('mode')}:</span>
              <div className="inline-flex w-fit overflow-hidden rounded-md border border-border-default bg-slate-50 p-0.5">
                {SUPER_CREDENTIAL_MODES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    disabled={locked}
                    onClick={() => changeMode(item)}
                    className={cn(
                      'rounded px-3 py-1 text-[12px] font-medium text-slate-600 transition-colors hover:text-text-default disabled:pointer-events-none',
                      item === mode
                        ? 'bg-white text-main-color shadow-sm ring-1 ring-inset ring-border-default'
                        : locked && 'opacity-50'
                    )}
                  >
                    {t(`mode_${item}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
              <Field label={t('super_list')} required>
                <div className="relative">
                  <textarea
                    value={supersText}
                    onChange={(e) => updateSupers(e.target.value)}
                    placeholder={t('super_list_placeholder')}
                    disabled={locked}
                    spellCheck={false}
                    rows={14}
                    className={cn(
                      controlClass,
                      'custom-scrollbar h-auto resize-y whitespace-pre py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                    )}
                  />
                  {supersText && !locked && (
                    <button
                      type="button"
                      tabIndex={-1}
                      title={t('clear_supers')}
                      onClick={() => updateSupers('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
                    >
                      <CrossCircledIcon className="size-4" />
                    </button>
                  )}
                </div>
                <span className="flex justify-between gap-3 text-[11px] text-slate-500">
                  <span>{t('super_list_hint', { max: MAX_CREDENTIAL_SUPERS })}</span>
                  <span className="shrink-0 tabular-nums">
                    {t('super_count', { count: rows.length, max: MAX_CREDENTIAL_SUPERS })}
                  </span>
                </span>
              </Field>
              <Field label={t(`col_new_${mode}`)} required>
                <div className="relative">
                  <textarea
                    value={newValuesText}
                    onChange={(e) => updateNewValues(e.target.value)}
                    disabled={locked || !rows.length}
                    spellCheck={false}
                    rows={14}
                    className={cn(
                      controlClass,
                      'custom-scrollbar h-auto resize-y whitespace-pre py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                    )}
                  />
                  {newValuesText && !locked && (
                    <button
                      type="button"
                      tabIndex={-1}
                      title={t('clear_supers')}
                      onClick={() => updateNewValues('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
                    >
                      <CrossCircledIcon className="size-4" />
                    </button>
                  )}
                </div>
                <span className="text-right text-[11px] tabular-nums text-slate-500">
                  {`${rows.filter((row) => row.newValue).length}/${rows.length}`}
                </span>
              </Field>
            </div>
            <span className="-mt-2 text-[11px] text-slate-500">{t(`rule_${mode}_${banker}`)}</span>
            <label className="-mt-2 flex w-fit cursor-pointer items-center gap-2 text-[11px] text-slate-600">
              <Checkbox
                checked={saveSupers}
                onCheckedChange={(checked) => toggleSaveSupers(checked === true)}
              />
              {t('save_supers')}
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600">{t('pace_title')}:</span>
              <div className="inline-flex w-fit overflow-hidden rounded-md border border-border-default bg-slate-50 p-0.5">
                {PACE_LEVELS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    disabled={locked}
                    onClick={() => changePaceLevel(item.key)}
                    className={cn(
                      'rounded px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:text-text-default disabled:pointer-events-none',
                      item.key === paceLevel
                        ? 'bg-white text-main-color shadow-sm ring-1 ring-inset ring-border-default'
                        : locked && 'opacity-50'
                    )}
                  >
                    {t(`pace_${item.key}`)}
                  </button>
                ))}
              </div>
            </div>
            {rows.length > 0 && !invalidRows.length && (
              <p className="-mt-1 text-[11px] tabular-nums text-slate-600">
                <Trans
                  t={t}
                  i18nKey={`start_summary_${mode}`}
                  values={{ count: rows.length }}
                  components={{ b: <b className="font-semibold text-main-color" /> }}
                />{' '}
                ·{' '}
                <Trans
                  t={t}
                  i18nKey="eta_summary"
                  values={{ time: formatDuration(estimate.avg) }}
                  components={{ b: <b className="font-semibold text-main-color" /> }}
                />
              </p>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default/70 pb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                {t('table_title')}
              </span>
              <div className="flex items-center gap-2 text-[11px] tabular-nums">
                {(running || hasRun) && (
                  <>
                    <span className="font-semibold text-blue-700">
                      {t('count_changed', { count: counts.changed })}
                    </span>
                    <span className="font-semibold text-red-600">
                      {t('count_failed', { count: counts.failed })}
                    </span>
                    <span className="text-slate-500">
                      {finished}/{rows.length}
                    </span>
                  </>
                )}
                {hasRun && !running && counts.changed > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleCopy}
                    title={t(`copy_success_${mode}_hint`)}
                    className="h-6 px-2"
                  >
                    {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
                    {copied ? t('copied') : t(`copy_success_${mode}`, { count: counts.changed })}
                  </Button>
                )}
              </div>
            </div>

            <div className="custom-scrollbar h-[22rem] overflow-auto lg:h-auto lg:max-h-[62vh] lg:min-h-[22rem]">
              {!rows.length ? (
                <p className="pt-2 text-[11px] text-slate-400">{t('table_empty')}</p>
              ) : (
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-white">
                    <tr className="text-left text-[11px] font-semibold text-slate-500">
                      <th className="w-8 px-1 py-1.5 text-right">#</th>
                      <th className="px-2 py-1.5">{t('col_super')}</th>
                      <th className="px-2 py-1.5">{t(`col_current_${mode}`)}</th>
                      <th className="px-2 py-1.5">{t(`col_new_${mode}`)}</th>
                      <th className="px-2 py-1.5">{t('col_status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const status = rowStatus(row)
                      const raw = messages[row.id]
                      const message =
                        raw && INVALID_LOGIN.test(raw) ? t('error_invalid_login') : raw
                      const invalid = !row.error && !!valueErrors[row.id] && !statuses[row.id]
                      return (
                        <tr
                          key={row.id}
                          className={cn(
                            'border-t border-border-default/60 align-middle',
                            statuses[row.id] === 'processing' && 'bg-amber-50',
                            row.error && 'bg-red-50/60'
                          )}
                        >
                          <td className="px-1 py-1 text-right tabular-nums text-slate-400">
                            {index + 1}
                          </td>
                          <td className="px-2 py-1 font-mono text-text-default">{row.loginName}</td>
                          <td className="px-2 py-1 font-mono text-slate-600">
                            {(isCode ? row.securityCode : row.password) || '—'}
                          </td>
                          <td
                            className={cn(
                              'break-all px-2 py-1 font-mono',
                              invalid ? 'text-red-600' : 'font-semibold text-text-default'
                            )}
                          >
                            {row.newValue || '—'}
                          </td>
                          <td className="px-2 py-1">
                            <span className={status.className}>{status.text}</span>
                            {message && (
                              <span className="block break-words text-[11px] text-red-500">
                                {message}
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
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
            <span className="text-slate-500">{t(`start_hint_${mode}`)}</span>
          ) : invalidRows.length ? (
            <span className="text-red-500">
              {t('start_list_error', { count: invalidRows.length })}
            </span>
          ) : invalidValues.length ? (
            <span className="text-red-500">
              {t(`start_value_error_${mode}`, { count: invalidValues.length })}
            </span>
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
                  {t('continue', { count: continueItems.length })}
                </Button>
              )}
              {counts.changed > 0 && (
                <Button
                  variant="outline"
                  onClick={handleApply}
                  title={t('apply_list_hint')}
                  className="h-8 min-w-28 text-[13px]"
                >
                  <FileTextIcon />
                  {t('apply_list')}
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
