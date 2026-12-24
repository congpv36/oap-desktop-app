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
import { parseSuperList, type SuperRow } from '@renderer/pages/AbnormalBet/superList'
import { formatClock, useFormatDuration } from '@renderer/pages/CreateAccount/PaceControl'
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
import { cn } from '@renderer/lib/utils'

const PACE_LEVEL_KEY = 'superCredential.paceLevel'
const SAVE_SUPERS_KEY = 'superCredential.saveSupers'

const supersKey = (banker: string) => `superCredential.supers.${banker}`

const readSaveSupers = () => localStorage.getItem(SAVE_SUPERS_KEY) === 'true'

const readSavedSupers = (banker: string) =>
  readSaveSupers() ? (localStorage.getItem(supersKey(banker)) ?? '') : ''

const clearSavedSupers = () =>
  SUPER_CREDENTIAL_BANKERS.forEach((banker) => localStorage.removeItem(supersKey(banker)))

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

const rowKey = (row: SuperRow) => row.loginName.toLowerCase()

type NewValues = Record<SuperCredentialMode, Record<string, string>>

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
  const [supersText, setSupersText] = useState(() => readSavedSupers(SUPER_CREDENTIAL_BANKERS[0]))
  const [saveSupers, setSaveSupers] = useState(readSaveSupers)
  const [newValues, setNewValues] = useState<NewValues>({ password: {}, code: {} })
  const [fillValue, setFillValue] = useState('')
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

  const rows = useMemo(() => parseSuperList(supersText), [supersText])
  const values = newValues[mode]
  const items = useMemo(
    () =>
      rows.map(
        (row): SuperCredentialItem => ({
          id: row.id,
          loginName: row.loginName,
          password: row.password,
          securityCode: row.securityCode,
          newValue: (values[rowKey(row)] ?? '').trim()
        })
      ),
    [rows, values]
  )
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

  const updateSupers = (value: string) => {
    if (locked) return
    setSupersText(value)
    if (saveSupers) localStorage.setItem(supersKey(banker), value)
    resetResult()
  }

  const changeBanker = (value: SuperCredentialBanker) => {
    if (locked || value === banker) return
    setBanker(value)
    setSupersText(readSavedSupers(value))
    setNewValues({ password: {}, code: {} })
    setFillValue('')
    resetResult()
  }

  const toggleSaveSupers = (checked: boolean) => {
    setSaveSupers(checked)
    localStorage.setItem(SAVE_SUPERS_KEY, String(checked))
    if (checked) localStorage.setItem(supersKey(banker), supersText)
    else clearSavedSupers()
  }

  const changeMode = (value: SuperCredentialMode) => {
    if (locked) return
    setMode(value)
    setFillValue('')
    resetResult()
  }

  const setNewValue = (row: SuperRow, value: string) => {
    if (locked) return
    setNewValues((prev) => ({ ...prev, [mode]: { ...prev[mode], [rowKey(row)]: value } }))
    resetResult()
  }

  const fillEmpty = (overwrite: boolean) => {
    const value = fillValue.trim()
    if (locked || !value) return
    setNewValues((prev) => ({
      ...prev,
      [mode]: {
        ...prev[mode],
        ...Object.fromEntries(
          rows
            .filter((row) => overwrite || !(prev[mode][rowKey(row)] ?? '').trim())
            .map((row) => [rowKey(row), value])
        )
      }
    }))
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

  const currentLines = (onlyChanged = false) =>
    items
      .filter((item) => !onlyChanged || statuses[item.id] === 'changed')
      .map((item) => {
        const changed = statuses[item.id] === 'changed'
        const password = changed && mode === 'password' ? item.newValue : item.password
        const code = changed && mode === 'code' ? item.newValue : item.securityCode
        return `${item.loginName}\t${password}\t${code}`
      })

  const handleCopy = async () => {
    const lines = currentLines(true)
    if (!lines.length) return
    await navigator.clipboard.writeText(lines.join('\n'))
    setCopied(true)
  }

  const handleApply = () => {
    if (running) return
    const changedKeys = new Set(
      rows.filter((row) => statuses[row.id] === 'changed').map((row) => rowKey(row))
    )
    const next = currentLines().join('\n')
    setSupersText(next)
    if (saveSupers) localStorage.setItem(supersKey(banker), next)
    setNewValues((prev) => ({
      ...prev,
      [mode]: Object.fromEntries(
        Object.entries(prev[mode]).filter(([key]) => !changedKeys.has(key))
      )
    }))
    setHasRun(false)
    resetResult()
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
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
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
              <label className="flex w-fit cursor-pointer items-center gap-2 text-[11px] text-slate-600">
                <Checkbox
                  checked={saveSupers}
                  onCheckedChange={(checked) => toggleSaveSupers(checked === true)}
                />
                {t('save_supers')}
              </label>
            </Field>

            <Field label={t(`fill_${mode}`)}>
              <div className="flex gap-2">
                <input
                  value={fillValue}
                  onChange={(e) => setFillValue(e.target.value)}
                  placeholder={t(`new_${mode}_placeholder`)}
                  disabled={locked || !rows.length}
                  spellCheck={false}
                  inputMode={isCode ? 'numeric' : undefined}
                  maxLength={isCode ? 6 : 16}
                  className={cn(
                    controlClass,
                    'font-mono disabled:bg-slate-50 disabled:text-slate-500'
                  )}
                />
                <Button
                  variant="outline"
                  disabled={locked || !rows.length || !fillValue.trim()}
                  onClick={() => fillEmpty(false)}
                  className="h-8 shrink-0 px-3 text-[12px]"
                >
                  {t('fill_empty')}
                </Button>
                <Button
                  variant="outline"
                  disabled={locked || !rows.length || !fillValue.trim()}
                  onClick={() => fillEmpty(true)}
                  className="h-8 shrink-0 px-3 text-[12px]"
                >
                  {t('fill_all')}
                </Button>
              </div>
              <span className="text-[11px] text-slate-500">{t(`rule_${mode}_${banker}`)}</span>
            </Field>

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
                      <th className="w-44 px-2 py-1.5">{t(`col_new_${mode}`)}</th>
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
                          <td className="px-2 py-1">
                            <input
                              value={values[rowKey(row)] ?? ''}
                              onChange={(e) => setNewValue(row, e.target.value)}
                              placeholder={t(`new_${mode}_placeholder`)}
                              disabled={locked || !!row.error}
                              spellCheck={false}
                              inputMode={isCode ? 'numeric' : undefined}
                              maxLength={isCode ? 6 : 16}
                              className={cn(
                                controlClass,
                                'h-7 font-mono text-xs disabled:bg-slate-50 disabled:text-slate-500',
                                invalid && (values[rowKey(row)] ?? '') && 'border-red-400'
                              )}
                            />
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
