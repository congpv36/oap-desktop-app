import { useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { CrossCircledIcon, PlayIcon, ReloadIcon, StopIcon } from '@radix-ui/react-icons'
import { useFormatDuration } from '@renderer/pages/CreateAccount/PaceControl'
import MasterLogList, {
  type MasterRow,
  parseMasterRows
} from '@renderer/pages/WithdrawClose/MasterLogList'
import type { Level } from '@shared/createAccount'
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
  expectedSuper,
  type MasterLog,
  MAX_WITHDRAW_SUPERS,
  WITHDRAW_CLOSE_BANKERS,
  WITHDRAW_CLOSE_CHANNEL,
  type WithdrawClosePayload,
  type WithdrawCloseResult,
  type WithdrawCloseStatus,
  type WithdrawCloseStatusEvent,
  type WithdrawCloseSuperEvent
} from '@shared/withdrawClose'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, Field, Select } from '@renderer/components/Panel'
import RunProgress from '@renderer/components/RunProgress'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import {
  parseSuperCredentials,
  type SuperCredentialRow,
  type SuperRowError,
  toSuperCredentials
} from '@renderer/lib/superList'
import { cn } from '@renderer/lib/utils'

const LEVELS: Level[] = ['super']

const SAVE_SUPERS_KEY = 'withdrawClose.saveSupers'
const PACE_LEVEL_KEY = 'withdrawClose.paceLevel'
const LEGACY_AUTH_KEYS = [
  'withdrawClose.saveAuth',
  ...WITHDRAW_CLOSE_BANKERS.map((banker) => `withdrawClose.auth.${banker}`)
]
const savedSupersKey = (banker: string) => `withdrawClose.supers.${banker}`

const readSaveSupers = () => localStorage.getItem(SAVE_SUPERS_KEY) === 'true'

const readSavedSupers = (banker: string) =>
  readSaveSupers() ? (localStorage.getItem(savedSupersKey(banker)) ?? '') : ''

const clearSavedSupers = () =>
  WITHDRAW_CLOSE_BANKERS.forEach((banker) => localStorage.removeItem(savedSupersKey(banker)))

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

const TEXTAREA_CLASS =
  'custom-scrollbar h-auto resize-y py-2 pr-8 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'

interface RunMessage {
  tone: 'error' | 'info' | 'success'
  text: string
}

const ClearButton = ({ title, onClick }: { title: string; onClick: () => void }) => (
  <button
    type="button"
    tabIndex={-1}
    title={title}
    onClick={onClick}
    className="absolute right-2.5 top-2.5 text-slate-400 transition-colors hover:text-slate-600"
  >
    <CrossCircledIcon className="size-4" />
  </button>
)

export default function WithdrawClose() {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })
  const { t: tc } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState(WITHDRAW_CLOSE_BANKERS[0])
  const [level, setLevel] = useState<Level>('super')
  const [supersText, setSupersText] = useState(() => readSavedSupers(WITHDRAW_CLOSE_BANKERS[0]))
  const [saveSupers, setSaveSupers] = useState(readSaveSupers)
  const [mastersText, setMastersText] = useState('')
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(readPaceLevel)
  const [superStates, setSuperStates] = useState<Record<string, WithdrawCloseSuperEvent>>({})
  const [statuses, setStatuses] = useState<Record<string, WithdrawCloseStatus>>({})
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [logs, setLogs] = useState<Record<string, MasterLog>>({})
  const [owners, setOwners] = useState<Record<string, string>>({})
  const [finalIds, setFinalIds] = useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [runMessage, setRunMessage] = useState<RunMessage | null>(null)

  const locked = running || hasRun
  const supers = useMemo(() => parseSuperCredentials(supersText, MAX_WITHDRAW_SUPERS), [supersText])
  const invalidSupers = supers.filter(
    (row): row is SuperCredentialRow & { error: SuperRowError } => !!row.error
  )
  const rows = useMemo(() => parseMasterRows(mastersText), [mastersText])
  const expected = useMemo(() => {
    const valid = supers.filter((row) => !row.error)
    return Object.fromEntries(
      rows.flatMap((row) => {
        const match = expectedSuper(row.account, valid)
        return match ? [[row.id, match.id]] : []
      })
    )
  }, [supers, rows])
  const unmatched = rows.filter((row) => !expected[row.id]).length
  const invalidMasters = rows.filter((row) => row.error).length

  useEffect(() => LEGACY_AUTH_KEYS.forEach((key) => localStorage.removeItem(key)), [])

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        WITHDRAW_CLOSE_CHANNEL.status,
        (_event, { id, status, message, log, retryable, superId }: WithdrawCloseStatusEvent) => {
          if (superId) setOwners((prev) => ({ ...prev, [id]: superId }))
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

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        WITHDRAW_CLOSE_CHANNEL.superStatus,
        (_event, event: WithdrawCloseSuperEvent) =>
          setSuperStates((prev) => ({ ...prev, [event.id]: event }))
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
  const canStart =
    !locked && supers.length > 0 && !invalidSupers.length && rows.length > 0 && !invalidMasters
  const canContinue = hasRun && !running && continueRows.length > 0

  const editSupers = (value: string) => {
    if (locked) return
    setSupersText(value)
    if (saveSupers) localStorage.setItem(savedSupersKey(banker), value)
  }

  const run = async (items: MasterRow[]) => {
    const ids = new Set(items.map((row) => row.id))
    const forget = <T,>(prev: Record<string, T>) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id)))
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((row) => [row.id, 'pending']))
    }))
    setMessages(forget)
    setFinalIds(forget)
    setSuperStates({})
    setRunMessage(null)
    setRunning(true)
    try {
      const payload: WithdrawClosePayload = {
        banker,
        level,
        paceLevel,
        supers: toSuperCredentials(supers),
        items: items.map((row) => ({
          id: row.id,
          master: row.account,
          superId: owners[row.id],
          closedByRun: !!logs[row.id]?.closed
        }))
      }
      const result: WithdrawCloseResult = await window.electron.ipcRenderer.invoke(
        WITHDRAW_CLOSE_CHANNEL.start,
        payload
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
      setRunning(false)
      setStopping(false)
      setHasRun(true)
    }
  }

  const handleStart = () => {
    if (!canStart) return
    setLogs({})
    setOwners({})
    setExpanded({})
    run(rows)
  }

  const handleContinue = () => {
    if (!canContinue) return
    run(continueRows)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(WITHDRAW_CLOSE_CHANNEL.stop)
  }

  const handleReset = () => {
    if (running) return
    setStatuses({})
    setMessages({})
    setLogs({})
    setOwners({})
    setFinalIds({})
    setExpanded({})
    setSuperStates({})
    setRunMessage(null)
    setHasRun(false)
  }

  const toggleSaveSupers = (checked: boolean) => {
    setSaveSupers(checked)
    localStorage.setItem(SAVE_SUPERS_KEY, String(checked))
    if (!checked) clearSavedSupers()
    else localStorage.setItem(savedSupersKey(banker), supersText)
  }

  const changeBanker = (value: string) => {
    if (locked) return
    setBanker(value)
    setSupersText(readSavedSupers(value))
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    localStorage.setItem(PACE_LEVEL_KEY, value)
  }

  const footerMessage = () => {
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
    if (running || hasRun) return null
    if (invalidSupers.length) {
      return (
        <span className="text-red-500">
          {t('start_super_error', { count: invalidSupers.length })}
        </span>
      )
    }
    if (invalidMasters) {
      return (
        <span className="text-red-500">{t('start_list_error', { count: invalidMasters })}</span>
      )
    }
    return <span className="text-slate-500">{t('start_hint')}</span>
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card title={t('title')} description={t('title_desc', { banker })}>
        <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={tc('banker')}>
            <Select
              value={banker}
              options={WITHDRAW_CLOSE_BANKERS}
              disabled={locked}
              onChange={changeBanker}
              renderLabel={(value) => value}
            />
          </Field>
          <Field label={tc('level')}>
            <Select
              value={level}
              options={LEVELS}
              disabled={locked}
              onChange={setLevel}
              renderLabel={(value) => tc(`level_${value}`)}
            />
          </Field>
        </div>

        <div className="my-3 border-t border-dashed border-border-default" />

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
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
                  rows={6}
                  className={cn(controlClass, TEXTAREA_CLASS)}
                />
                {supersText && !locked && (
                  <ClearButton title={t('clear_supers')} onClick={() => editSupers('')} />
                )}
              </div>
              <span className="flex justify-between gap-3 text-[11px] text-slate-500">
                <span>{t('super_list_hint')}</span>
                <span
                  className={cn(
                    'shrink-0 tabular-nums',
                    supers.length > MAX_WITHDRAW_SUPERS && 'font-semibold text-red-600'
                  )}
                >
                  {supers.length}/{MAX_WITHDRAW_SUPERS}
                </span>
              </span>
              {invalidSupers.length > 0 && (
                <ul className="custom-scrollbar max-h-24 overflow-y-auto text-[11px] text-red-600">
                  {invalidSupers.map((row) => (
                    <li key={row.id}>
                      #{row.line} <span className="font-mono">{row.loginName}</span>:{' '}
                      {t(`super_error_${row.error}`, { max: MAX_WITHDRAW_SUPERS })}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-600">
                {t('master_list')}
                <span className="ml-0.5 text-red-500">*</span>
              </span>
              <div className="relative">
                <textarea
                  value={mastersText}
                  onChange={(e) => setMastersText(e.target.value)}
                  placeholder={t('master_list_placeholder')}
                  disabled={locked}
                  spellCheck={false}
                  rows={8}
                  className={cn(controlClass, TEXTAREA_CLASS)}
                />
                {mastersText && !locked && (
                  <ClearButton title={t('clear_masters')} onClick={() => setMastersText('')} />
                )}
              </div>
              <span className="flex justify-between gap-3 text-[11px] text-slate-500">
                <span>{t('master_list_hint')}</span>
                <span className="shrink-0 tabular-nums">
                  {t('account_count', { count: rows.length })}
                </span>
              </span>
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
            {supers.length > 0 && !invalidSupers.length && rows.length > 0 && !invalidMasters && (
              <p className="-mt-1 text-[11px] tabular-nums text-slate-600">
                <Trans
                  t={t}
                  i18nKey="start_summary"
                  values={{
                    count: rows.length,
                    supers: supers.length
                  }}
                  components={{ b: <b className="font-semibold text-main-color" /> }}
                />{' '}
                ·{' '}
                <Trans
                  t={t}
                  i18nKey="eta_summary"
                  values={{
                    time: formatDuration(
                      estimateWithdrawClose(
                        rows.length,
                        unmatched,
                        supers.length,
                        paceScale(paceLevel)
                      )
                    ),
                    accounts: 1 + ESTIMATE_SHAPE.agents + ESTIMATE_SHAPE.members
                  }}
                  components={{ b: <b className="font-semibold text-main-color" /> }}
                />
                {unmatched > 0 && supers.length > 1 && (
                  <span className="block text-amber-600">
                    {t('unmatched_masters', { count: unmatched })}
                  </span>
                )}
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
                supers={supers}
                rows={rows}
                expected={expected}
                owners={owners}
                superStates={superStates}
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
              {t('start')}
            </Button>
          )
        }
      />
    </div>
  )
}
