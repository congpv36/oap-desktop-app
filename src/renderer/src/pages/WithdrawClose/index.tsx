import { useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { CheckIcon, CrossCircledIcon, PlayIcon, ReloadIcon, StopIcon } from '@radix-ui/react-icons'
import { useFormatDuration } from '@renderer/pages/CreateAccount/PaceControl'
import MasterLogList, {
  type MasterRow,
  parseMasters
} from '@renderer/pages/WithdrawClose/MasterLogList'
import type { CreateAccountCredentials, Level, LoginErrorField } from '@shared/createAccount'
import {
  DEFAULT_PACE_LEVEL,
  isPaceLevel,
  PACE_LEVELS,
  type PaceLevel,
  paceScale
} from '@shared/pacing'
import {
  ESTIMATE_SHAPE,
  estimateWithdrawClose,
  type MasterLog,
  WITHDRAW_CLOSE_BANKERS,
  WITHDRAW_CLOSE_CHANNEL,
  type WithdrawCloseLoginResult,
  type WithdrawCloseResult,
  type WithdrawCloseStatus,
  type WithdrawCloseStatusEvent
} from '@shared/withdrawClose'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, errorClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { cn } from '@renderer/lib/utils'

type AccountForm = CreateAccountCredentials

const LEVELS: Level[] = ['super']

const ACCOUNT_FIELDS = [
  { key: 'loginName', label: 'login_name', placeholder: 'login_name_placeholder' },
  { key: 'password', label: 'password', placeholder: 'password_placeholder' },
  { key: 'securityCode', label: 'security_code', placeholder: 'security_code_placeholder' }
] as const satisfies readonly { key: keyof AccountForm; label: string; placeholder: string }[]

const EMPTY_FORM: AccountForm = { loginName: '', password: '', securityCode: '' }

const SAVE_AUTH_KEY = 'withdrawClose.saveAuth'
const PACE_LEVEL_KEY = 'withdrawClose.paceLevel'
const savedAuthKey = (banker: string) => `withdrawClose.auth.${banker}`

const readSaveAuth = () => localStorage.getItem(SAVE_AUTH_KEY) === 'true'

const readSavedForm = (banker: string): AccountForm => {
  if (!readSaveAuth()) return EMPTY_FORM
  try {
    const saved = JSON.parse(localStorage.getItem(savedAuthKey(banker)) ?? 'null')
    if (!saved || typeof saved !== 'object') return EMPTY_FORM
    return Object.fromEntries(
      Object.keys(EMPTY_FORM).map((key) => [key, typeof saved[key] === 'string' ? saved[key] : ''])
    ) as unknown as AccountForm
  } catch {
    return EMPTY_FORM
  }
}

const writeSavedForm = (banker: string, form: AccountForm) =>
  localStorage.setItem(savedAuthKey(banker), JSON.stringify(form))

const clearSavedForms = () =>
  WITHDRAW_CLOSE_BANKERS.forEach((banker) => localStorage.removeItem(savedAuthKey(banker)))

const readPaceLevel = (): PaceLevel => {
  const saved = localStorage.getItem(PACE_LEVEL_KEY)
  return isPaceLevel(saved) ? saved : DEFAULT_PACE_LEVEL
}

const PROGRESS_SEGMENTS: { status: Exclude<WithdrawCloseStatus, 'pending'>; color: string }[] = [
  { status: 'success', color: 'bg-emerald-500' },
  { status: 'failed', color: 'bg-red-500' },
  { status: 'not_found', color: 'bg-orange-400' },
  { status: 'already_closed', color: 'bg-purple-400' },
  { status: 'stopped', color: 'bg-slate-400' },
  { status: 'processing', color: 'bg-amber-400' }
]

type Phase = 'idle' | 'login' | 'running'

interface LoginError {
  field?: LoginErrorField
  message: string
}

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

export default function WithdrawClose() {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })
  const { t: tc } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState(WITHDRAW_CLOSE_BANKERS[0])
  const [level, setLevel] = useState<Level>('super')
  const [form, setForm] = useState<AccountForm>(() => readSavedForm(WITHDRAW_CLOSE_BANKERS[0]))
  const [saveAuth, setSaveAuth] = useState(readSaveAuth)
  const [touched, setTouched] = useState<Partial<Record<keyof AccountForm, boolean>>>({})
  const [loginError, setLoginError] = useState<LoginError | null>(null)
  const [siteAccount, setSiteAccount] = useState('')
  const [accountsText, setAccountsText] = useState('')
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(readPaceLevel)
  const [statuses, setStatuses] = useState<Record<string, WithdrawCloseStatus>>({})
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [logs, setLogs] = useState<Record<string, MasterLog>>({})
  const [finalIds, setFinalIds] = useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [phase, setPhase] = useState<Phase>('idle')
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [runMessage, setRunMessage] = useState<RunMessage | null>(null)

  const busy = phase !== 'idle'
  const running = phase === 'running'
  const locked = busy || hasRun
  const rows = useMemo(() => parseMasters(accountsText), [accountsText])
  const duplicateCount = rows.filter((row) => row.duplicate).length
  const missingFields = ACCOUNT_FIELDS.filter((field) => !form[field.key].trim())

  useEffect(() => {
    window.electron.ipcRenderer.invoke(WITHDRAW_CLOSE_CHANNEL.logout)
  }, [])

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        WITHDRAW_CLOSE_CHANNEL.status,
        (_event, { id, status, message, log, retryable }: WithdrawCloseStatusEvent) => {
          setStatuses((prev) => ({ ...prev, [id]: status }))
          if (retryable === false) {
            setFinalIds((prev) => ({ ...prev, [id]: true }))
            setLogs(({ [id]: _removed, ...rest }) => rest)
          }
          setMessages((prev) => {
            if (message) return { ...prev, [id]: message }
            const { [id]: _removed, ...rest } = prev
            return rest
          })
          if (log) setLogs((prev) => ({ ...prev, [id]: log }))
        }
      ),
    []
  )

  const counts = useMemo(() => {
    const result: Record<WithdrawCloseStatus, number> = {
      pending: 0,
      processing: 0,
      success: 0,
      failed: 0,
      not_found: 0,
      already_closed: 0,
      stopped: 0
    }
    rows.forEach((row) => {
      const status = statuses[row.id]
      if (status) result[status]++
    })
    return result
  }, [rows, statuses])

  const skipped = counts.not_found + counts.already_closed
  const finished = counts.success + counts.failed + skipped
  const hasErrors = counts.failed + skipped > 0
  const continueRows = rows.filter(
    (row) => !finalIds[row.id] && (statuses[row.id] === 'stopped' || statuses[row.id] === 'failed')
  )
  const canStart = !locked && rows.length > 0 && !duplicateCount
  const canContinue = hasRun && !busy && continueRows.length > 0

  const fieldError = (field: (typeof ACCOUNT_FIELDS)[number]) => {
    if (touched[field.key] && !form[field.key].trim()) return tc(`${field.label}_required`)
    if (loginError?.field === field.key) return tc(`login_error_${field.key}`)
    return undefined
  }

  const updateForm = (key: keyof AccountForm, value: string) => {
    if (busy) return
    setForm((prev) => ({ ...prev, [key]: value }))
    setLoginError((prev) => (prev && (!prev.field || prev.field === key) ? null : prev))
  }

  const login = async () => {
    setPhase('login')
    setLoginError(null)
    setSiteAccount('')
    try {
      const result: WithdrawCloseLoginResult = await window.electron.ipcRenderer.invoke(
        WITHDRAW_CLOSE_CHANNEL.login,
        { banker, level, auth: form }
      )
      if (!result.success) {
        setLoginError({ field: result.field, message: result.message || tc('login_failed') })
        return false
      }
      if (saveAuth) writeSavedForm(banker, form)
      setSiteAccount(result.accountName ?? '')
      return true
    } catch (error) {
      setLoginError({ message: error instanceof Error ? error.message : String(error) })
      return false
    }
  }

  const run = async (items: MasterRow[]) => {
    const ids = new Set(items.map((row) => row.id))
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((row) => [row.id, 'pending']))
    }))
    setMessages((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id))))
    setFinalIds((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id))))
    setPhase('running')
    try {
      const result: WithdrawCloseResult = await window.electron.ipcRenderer.invoke(
        WITHDRAW_CLOSE_CHANNEL.start,
        {
          paceLevel,
          items: items.map((row) => ({
            id: row.id,
            master: row.account,
            closedByRun: !!logs[row.id]?.closed
          }))
        }
      )
      if (result.stopped) {
        setRunMessage({ tone: 'info', text: t('run_stopped') })
      } else if (!result.success) {
        setRunMessage({ tone: 'error', text: result.message || t('run_failed') })
      } else {
        setRunMessage({ tone: 'success', text: t('run_finished', { count: items.length }) })
      }
    } catch (error) {
      setRunMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setStopping(false)
      setHasRun(true)
    }
  }

  const loginAndRun = async (items: MasterRow[]) => {
    setTouched(Object.fromEntries(ACCOUNT_FIELDS.map((field) => [field.key, true])))
    if (busy || missingFields.length || !items.length) return

    setRunMessage(null)
    try {
      if (await login()) await run(items)
    } finally {
      setPhase('idle')
    }
  }

  const handleStart = () => {
    if (!canStart) return
    setLogs({})
    setExpanded({})
    loginAndRun(rows)
  }

  const handleContinue = () => {
    if (!canContinue) return
    loginAndRun(continueRows)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(WITHDRAW_CLOSE_CHANNEL.stop)
  }

  const handleReset = () => {
    if (busy) return
    setStatuses({})
    setMessages({})
    setLogs({})
    setFinalIds({})
    setExpanded({})
    setRunMessage(null)
    setHasRun(false)
  }

  const toggleSaveAuth = (checked: boolean) => {
    setSaveAuth(checked)
    localStorage.setItem(SAVE_AUTH_KEY, String(checked))
    if (!checked) clearSavedForms()
    else if (siteAccount) writeSavedForm(banker, form)
  }

  const changeBanker = (value: string) => {
    if (busy) return
    setBanker(value)
    setForm(readSavedForm(value))
    setTouched({})
    setLoginError(null)
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    localStorage.setItem(PACE_LEVEL_KEY, value)
  }

  const footerMessage = () => {
    if (phase === 'login') return <span className="text-slate-500">{t('checking_super')}</span>
    if (loginError) {
      return (
        <span className="break-all text-red-500">
          {tc('login_failed')}: {loginError.message}
        </span>
      )
    }
    if (runMessage) {
      return (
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
      )
    }
    if (busy || hasRun) return null
    if (duplicateCount) {
      return (
        <span className="text-red-500">{t('start_list_error', { count: duplicateCount })}</span>
      )
    }
    return <span className="text-slate-500">{t('start_hint')}</span>
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card
        title={t('title')}
        description={t('title_desc', { banker })}
        extra={
          siteAccount && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-px text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
              <CheckIcon className="size-3" />
              {tc('login_success', { account: siteAccount.toUpperCase() })}
            </span>
          )
        }
      >
        <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={tc('banker')}>
            <Select
              value={banker}
              options={WITHDRAW_CLOSE_BANKERS}
              disabled={busy}
              onChange={changeBanker}
              renderLabel={(value) => value}
            />
          </Field>
          <Field label={tc('level')}>
            <Select
              value={level}
              options={LEVELS}
              disabled={busy}
              onChange={setLevel}
              renderLabel={(value) => tc(`level_${value}`)}
            />
          </Field>
        </div>

        <div className="my-2.5 border-t border-dashed border-border-default" />

        <div className="grid grid-cols-1 items-start gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          {ACCOUNT_FIELDS.map((field) => {
            const error = fieldError(field)
            return (
              <Field key={field.key} label={tc(field.label)} required error={error}>
                <div className="relative">
                  <input
                    value={form[field.key]}
                    onChange={(e) => updateForm(field.key, e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, [field.key]: true }))}
                    placeholder={tc(field.placeholder)}
                    disabled={busy}
                    className={cn(
                      controlClass,
                      'pr-9 disabled:bg-slate-50 disabled:text-slate-500',
                      error && errorClass
                    )}
                  />
                  {form[field.key].trim() && (
                    <span className="pointer-events-none absolute right-3 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center rounded-full bg-green-color text-white">
                      <CheckIcon className="size-3" />
                    </span>
                  )}
                </div>
              </Field>
            )
          })}
          <label className="flex h-8 cursor-pointer items-center gap-2 self-end text-[13px] text-slate-600 xl:mt-5">
            <Checkbox
              checked={saveAuth}
              onCheckedChange={(checked) => toggleSaveAuth(checked === true)}
            />
            {tc('save_auth')}
          </label>
        </div>

        <div className="my-3 border-t border-dashed border-border-default" />

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            <Field label={t('account')} required>
              <div className="relative">
                <textarea
                  value={accountsText}
                  onChange={(e) => setAccountsText(e.target.value)}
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
                    onClick={() => setAccountsText('')}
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
            {rows.length > 0 && !duplicateCount && (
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
                  values={{
                    time: formatDuration(estimateWithdrawClose(rows.length, paceScale(paceLevel))),
                    accounts: 1 + ESTIMATE_SHAPE.agents + ESTIMATE_SHAPE.members
                  }}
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
              {rows.length > 0 && (
                <div className="flex items-center gap-2 text-[11px] tabular-nums">
                  {(running || hasRun) && (
                    <>
                      <span className="font-semibold text-emerald-600">
                        {t('count_success', { count: counts.success })}
                      </span>
                      <span className="font-semibold text-red-600">
                        {t('count_failed', { count: counts.failed })}
                      </span>
                      {counts.not_found > 0 && (
                        <span className="font-semibold text-orange-600">
                          {t('count_not_found', { count: counts.not_found })}
                        </span>
                      )}
                      {counts.already_closed > 0 && (
                        <span className="font-semibold text-purple-600">
                          {t('count_already_closed', { count: counts.already_closed })}
                        </span>
                      )}
                    </>
                  )}
                  <span className="text-slate-500">
                    {finished}/{rows.length}
                  </span>
                </div>
              )}
            </div>

            <div className="custom-scrollbar h-[22rem] overflow-y-auto pr-1 font-mono text-xs leading-5 lg:h-auto lg:max-h-[60vh] lg:min-h-[22rem]">
              <MasterLogList
                rows={rows}
                statuses={statuses}
                messages={messages}
                logs={logs}
                expanded={expanded}
                onToggle={(id) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))}
              />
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
              stateText={
                stopping
                  ? t('stopping')
                  : running
                    ? t('running')
                    : hasErrors
                      ? t('progress_done_with_errors')
                      : t('progress_done')
              }
              stateTone={!running && hasErrors ? 'error' : 'muted'}
              total={rows.length}
              done={finished}
              segments={PROGRESS_SEGMENTS.map(({ status, color }) => ({
                key: status,
                label: t(`status_${status}`),
                count: counts[status],
                color,
                active: status === 'processing',
                hideInBar: status === 'stopped'
              }))}
              pending={{
                label: t('status_pending'),
                count: rows.length - finished - counts.processing - counts.stopped
              }}
            />
          )
        }
        message={footerMessage()}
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
          ) : phase === 'login' ? (
            <Button disabled className="h-8 min-w-36 text-[13px]">
              <ReloadIcon className="animate-spin" />
              {t('login_start')}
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
            <Button onClick={handleStart} disabled={!canStart} className="h-8 min-w-36 text-[13px]">
              <PlayIcon />
              {t('login_start')}
            </Button>
          )
        }
      />
    </div>
  )
}
