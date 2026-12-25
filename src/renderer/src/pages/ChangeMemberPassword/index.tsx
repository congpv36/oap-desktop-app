import { useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ClipboardCopyIcon,
  CrossCircledIcon,
  PlayIcon,
  ReloadIcon,
  StopIcon
} from '@radix-ui/react-icons'
import {
  type MemberRow,
  parseMemberList,
  toPayloadItems
} from '@renderer/pages/ChangeMemberPassword/memberList'
import { formatClock, useFormatDuration } from '@renderer/pages/CreateAccount/PaceControl'
import {
  CHANGE_PASSWORD_BANKERS,
  CHANGE_PASSWORD_CHANNEL,
  type ChangePasswordBanker,
  type ChangePasswordPayload,
  type ChangePasswordResult,
  type ChangePasswordStatus,
  type ChangePasswordStatusEvent
} from '@shared/changePassword'
import { bankerRules } from '@shared/createAccount'
import {
  DEFAULT_PACE_LEVEL,
  estimateDuration,
  isPaceLevel,
  PACE_LEVELS,
  type PaceLevel,
  paceScale
} from '@shared/pacing'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { copyTable } from '@renderer/lib/clipboard'
import { cn } from '@renderer/lib/utils'

const PACE_LEVEL_KEY = 'changePassword.paceLevel'
const MAX_LOG_ROWS = 500

const STATUS_STYLES: Record<ChangePasswordStatus, string> = {
  pending: 'text-slate-500',
  processing: 'text-amber-600',
  changed: 'font-bold text-blue-700',
  already_new: 'font-bold text-cyan-700',
  unchanged: 'font-bold text-emerald-600',
  failed: 'font-bold text-red-600',
  stopped: 'font-medium text-slate-500'
}

const PROGRESS_SEGMENTS: { status: Exclude<ChangePasswordStatus, 'pending'>; color: string }[] = [
  { status: 'changed', color: 'bg-blue-600' },
  { status: 'already_new', color: 'bg-cyan-500' },
  { status: 'unchanged', color: 'bg-emerald-500' },
  { status: 'failed', color: 'bg-red-500' },
  { status: 'stopped', color: 'bg-slate-400' },
  { status: 'processing', color: 'bg-amber-400' }
]

const DONE_STATUSES: ChangePasswordStatus[] = ['changed', 'already_new', 'unchanged']

const isDone = (status?: ChangePasswordStatus) => !!status && DONE_STATUSES.includes(status)

const usesNewPassword = (status?: ChangePasswordStatus) =>
  status === 'changed' || status === 'already_new'

const INVALID_LOGIN = /invalid username or password/i

type SavedField = 'currentPassword' | 'newPassword'

const SAVED_FIELDS: SavedField[] = ['currentPassword', 'newPassword']

const saveFlagKey = (field: SavedField) => `changePassword.save.${field}`
const savedValueKey = (field: SavedField, banker: string) => `changePassword.${field}.${banker}`

const readSaveFlag = (field: SavedField) => localStorage.getItem(saveFlagKey(field)) === 'true'

const readSavedValue = (field: SavedField, banker: string) =>
  readSaveFlag(field) ? (localStorage.getItem(savedValueKey(field, banker)) ?? '') : ''

const clearSavedValues = (field: SavedField) =>
  CHANGE_PASSWORD_BANKERS.forEach((banker) => localStorage.removeItem(savedValueKey(field, banker)))

const readPaceLevel = (): PaceLevel => {
  const saved = localStorage.getItem(PACE_LEVEL_KEY)
  return isPaceLevel(saved) ? saved : DEFAULT_PACE_LEVEL
}

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

const PasswordInput = ({
  value,
  placeholder,
  disabled,
  onChange
}: {
  value: string
  placeholder: string
  disabled?: boolean
  onChange: (value: string) => void
}) => (
  <input
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    disabled={disabled}
    spellCheck={false}
    className={cn(controlClass, 'font-mono disabled:bg-slate-50 disabled:text-slate-500')}
  />
)

export default function ChangeMemberPassword() {
  const { t } = useTranslation('layout', { keyPrefix: 'change_password_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState<ChangePasswordBanker>(CHANGE_PASSWORD_BANKERS[0])
  const [accountsText, setAccountsText] = useState('')
  const [passwords, setPasswords] = useState<Record<SavedField, string>>(() => ({
    currentPassword: readSavedValue('currentPassword', CHANGE_PASSWORD_BANKERS[0]),
    newPassword: readSavedValue('newPassword', CHANGE_PASSWORD_BANKERS[0])
  }))
  const [saveFlags, setSaveFlags] = useState<Record<SavedField, boolean>>(() => ({
    currentPassword: readSaveFlag('currentPassword'),
    newPassword: readSaveFlag('newPassword')
  }))
  const { currentPassword, newPassword } = passwords
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(readPaceLevel)
  const [statuses, setStatuses] = useState<Record<string, ChangePasswordStatus>>({})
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

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        CHANGE_PASSWORD_CHANNEL.status,
        (_event, { id, status, message, retryable }: ChangePasswordStatusEvent) => {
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

  const rows = useMemo(
    () => parseMemberList(accountsText, currentPassword, newPassword),
    [accountsText, currentPassword, newPassword]
  )
  const invalidRows = rows.filter((row) => row.error)
  const rules = useMemo(() => bankerRules(banker), [banker])
  const estimate = useMemo(
    () =>
      estimateDuration(
        rules.pacing,
        { create: 0, login: 0, memberLogin: rows.length },
        paceScale(paceLevel)
      ),
    [rules, rows.length, paceLevel]
  )

  const segmentElapsed = runStartedAt === null ? 0 : now - runStartedAt
  const elapsed = elapsedBefore + segmentElapsed
  const remaining = runEstimate - segmentElapsed
  const counts = useMemo(() => {
    const result: Record<ChangePasswordStatus, number> = {
      pending: 0,
      processing: 0,
      changed: 0,
      already_new: 0,
      unchanged: 0,
      failed: 0,
      stopped: 0
    }
    rows.forEach((row) => {
      const status = statuses[row.id]
      if (status) result[status]++
    })
    return result
  }, [rows, statuses])

  const canStart = !locked && rows.length > 0 && !invalidRows.length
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
    setElapsedBefore(0)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)
  }

  const edit = (setter: (value: string) => void) => (value: string) => {
    if (locked) return
    setter(value)
    resetResult()
  }

  const updatePassword = (field: SavedField) =>
    edit((value) => {
      setPasswords((prev) => ({ ...prev, [field]: value }))
      if (saveFlags[field]) localStorage.setItem(savedValueKey(field, banker), value)
    })

  const toggleSave = (field: SavedField, checked: boolean) => {
    setSaveFlags((prev) => ({ ...prev, [field]: checked }))
    localStorage.setItem(saveFlagKey(field), String(checked))
    if (checked) localStorage.setItem(savedValueKey(field, banker), passwords[field])
    else clearSavedValues(field)
  }

  const changeBanker = (value: ChangePasswordBanker) => {
    if (locked) return
    setBanker(value)
    setPasswords((prev) => ({
      ...prev,
      ...Object.fromEntries(
        SAVED_FIELDS.filter((field) => saveFlags[field]).map((field) => [
          field,
          readSavedValue(field, value)
        ])
      )
    }))
    resetResult()
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    localStorage.setItem(PACE_LEVEL_KEY, value)
  }

  const estimateFor = (count: number) =>
    estimateDuration(
      rules.pacing,
      { create: 0, login: 0, memberLogin: count },
      paceScale(paceLevel)
    ).avg

  const runItems = async (items: MemberRow[], before: number) => {
    const ids = new Set(items.map((row) => row.id))
    const forget = <T,>(prev: Record<string, T>) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id)))
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((row) => [row.id, 'pending']))
    }))
    setMessages(forget)
    setRetryable(forget)
    setRunMessage(null)
    setStoppedRun(false)
    setCopied(false)

    const payload: ChangePasswordPayload = { banker, paceLevel, items: toPayloadItems(items) }
    const startedAt = Date.now()
    setRunning(true)
    setElapsedBefore(before)
    setRunEstimate(estimateFor(items.length))
    setRunStartedAt(startedAt)
    try {
      const result: ChangePasswordResult = await window.electron.ipcRenderer.invoke(
        CHANGE_PASSWORD_CHANNEL.start,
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
    await runItems(rows, 0)
  }

  const handleContinue = async () => {
    if (!canContinue) return
    await runItems(continueRows, elapsed)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(CHANGE_PASSWORD_CHANNEL.stop)
  }

  const handleReset = () => {
    if (running) return
    setHasRun(false)
    resetResult()
  }

  const handleCopy = async () => {
    const lines = rows
      .filter((row) => isDone(statuses[row.id]))
      .map((row) => [row.account, logPassword(row)])
    if (!lines.length) return
    await copyTable(lines)
    setCopied(true)
  }

  const logPassword = (row: MemberRow) =>
    usesNewPassword(statuses[row.id]) ? row.newPassword : row.oldPassword

  const logStatus = (row: MemberRow) => {
    if (row.error) return { text: t(`error_${row.error}`), className: 'text-red-600' }
    const status = statuses[row.id] ?? 'pending'
    return { text: t(`status_${status}`), className: STATUS_STYLES[status] }
  }

  const runningText =
    remaining > 0
      ? t('running_elapsed', {
          elapsed: formatClock(elapsed),
          remaining: formatDuration(remaining)
        })
      : t('running_overtime', { elapsed: formatClock(elapsed) })

  const finished = counts.changed + counts.already_new + counts.unchanged + counts.failed
  const progressState = stopping
    ? t('stopping')
    : running
      ? runningText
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
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600">{t('banker')}:</span>
              <div className="w-40">
                <Select
                  value={banker}
                  options={[...CHANGE_PASSWORD_BANKERS]}
                  disabled={locked}
                  onChange={changeBanker}
                  renderLabel={(value) => value}
                />
              </div>
              <span className="flex size-4 items-center justify-center rounded-full bg-green-color text-white">
                <CheckIcon className="size-3" />
              </span>
            </div>

            <Field label={t('account')} required>
              <div className="relative">
                <textarea
                  value={accountsText}
                  onChange={(e) => edit(setAccountsText)(e.target.value)}
                  placeholder={t('account_placeholder')}
                  disabled={locked}
                  spellCheck={false}
                  rows={14}
                  className={cn(
                    controlClass,
                    'custom-scrollbar h-auto resize-y py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                  )}
                />
                {accountsText && !locked && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('clear_accounts')}
                    onClick={() => edit(setAccountsText)('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
                  >
                    <CrossCircledIcon className="size-4" />
                  </button>
                )}
              </div>
              <span className="flex justify-between gap-3 text-[11px] text-slate-500">
                <span>{t('account_hint')}</span>
                <span className="shrink-0 tabular-nums">
                  {t('account_count', { count: rows.length })}
                </span>
              </span>
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SAVED_FIELDS.map((field) => {
                const label = field === 'currentPassword' ? 'current_password' : 'new_password'
                return (
                  <div key={field} className="flex min-w-0 flex-col gap-1.5">
                    <Field label={t(label)} required>
                      <PasswordInput
                        value={passwords[field]}
                        placeholder={t(`${label}_placeholder`)}
                        disabled={locked}
                        onChange={updatePassword(field)}
                      />
                    </Field>
                    <label className="flex w-fit cursor-pointer items-center gap-2 text-[11px] text-slate-600">
                      <Checkbox
                        checked={saveFlags[field]}
                        onCheckedChange={(checked) => toggleSave(field, checked === true)}
                      />
                      {t(`save_${label}`)}
                    </label>
                  </div>
                )
              })}
            </div>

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
                  i18nKey="start_summary"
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
                {t('log_result')}
              </span>
              <div className="flex items-center gap-2 text-[11px] tabular-nums">
                {(running || hasRun) && (
                  <>
                    <span className="font-semibold text-blue-700">
                      {t('count_changed', { count: counts.changed })}
                    </span>
                    {counts.already_new > 0 && (
                      <span className="font-semibold text-cyan-700">
                        {t('count_already_new', { count: counts.already_new })}
                      </span>
                    )}
                    <span className="font-semibold text-emerald-600">
                      {t('count_unchanged', { count: counts.unchanged })}
                    </span>
                    <span className="font-semibold text-red-600">
                      {t('count_failed', { count: counts.failed })}
                    </span>
                    <span className="text-slate-500">
                      {finished}/{rows.length}
                    </span>
                  </>
                )}
                {hasRun && counts.changed + counts.already_new + counts.unchanged > 0 && (
                  <Button variant="ghost" size="sm" onClick={handleCopy} className="h-6 px-2">
                    {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
                    {t(copied ? 'copied' : 'copy_success')}
                  </Button>
                )}
              </div>
            </div>

            <div className="custom-scrollbar h-[22rem] overflow-y-auto pr-1 font-mono text-xs leading-5 lg:h-auto lg:max-h-[60vh] lg:min-h-[22rem]">
              {!rows.length ? (
                <p className="pt-2 font-sans text-[11px] text-slate-400">{t('log_empty')}</p>
              ) : (
                <ul>
                  {rows.slice(0, MAX_LOG_ROWS).map((row) => {
                    const status = logStatus(row)
                    const raw = messages[row.id]
                    const message = raw && INVALID_LOGIN.test(raw) ? t('error_invalid_login') : raw
                    return (
                      <li
                        key={row.id}
                        className={cn(
                          'rounded px-1 py-px',
                          statuses[row.id] === 'processing' && 'bg-amber-50'
                        )}
                      >
                        <span className="text-text-default">{row.account}</span>
                        <span className="text-slate-400"> - </span>
                        <span className="text-slate-600">{logPassword(row) || '—'}</span>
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
              {rows.length > MAX_LOG_ROWS && (
                <p className="pt-1 font-sans text-[11px] text-slate-500">
                  {t('more_rows', { count: rows.length - MAX_LOG_ROWS })}
                </p>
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
            <span className="text-slate-500">{t('start_hint')}</span>
          ) : invalidRows.length ? (
            <span className="text-red-500">
              {t('start_list_error', { count: invalidRows.length })}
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
