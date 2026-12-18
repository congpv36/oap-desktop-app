import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ClipboardCopyIcon,
  EnterIcon,
  ExitIcon,
  EyeNoneIcon,
  EyeOpenIcon,
  MinusIcon,
  PlayIcon,
  PlusIcon,
  ReloadIcon,
  StopIcon
} from '@radix-ui/react-icons'
import {
  type AccountStatus,
  buildAccountPlan,
  buildCreateAccountPayload,
  buildResumePayload,
  countNodePaceActions,
  countPaceActions,
  type CreateOption,
  hasSecurityCode,
  isSecurityCodeValid,
  type Level,
  MAX_COUNT,
  newPlanSeed,
  parseCount,
  type PlannedAccount,
  SECURITY_CODE_LENGTH,
  type Tier,
  TIER_STYLES,
  type TierParams,
  TIERS_BY_LEVEL
} from '@renderer/pages/CreateAccount/accountPlan'
import CreatedAccounts, {
  type PrefixCheckEntry
} from '@renderer/pages/CreateAccount/CreatedAccounts'
import PaceControl, {
  readPaceLevel,
  useFormatDuration,
  writePaceLevel
} from '@renderer/pages/CreateAccount/PaceControl'
import RunProgress from '@renderer/pages/CreateAccount/RunProgress'
import {
  bankerRules,
  type CheckPrefixResult,
  CREATE_ACCOUNT_CHANNEL,
  type CreateAccountLoginResult,
  type CreateAccountPayload,
  type CreateAccountResult,
  type CreateAccountStatusEvent,
  FIRST_LOGIN_PASSWORD,
  type LoginErrorField
} from '@shared/createAccount'
import {
  createPaceScale,
  DEFAULT_PACE_LEVEL,
  estimateDuration,
  type PaceLevel
} from '@shared/pacing'

import ActionBar from '@renderer/components/ActionBar'
import { Card, controlClass, errorClass, Field, Select } from '@renderer/components/Panel'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { cn } from '@renderer/lib/utils'

interface AccountForm {
  loginName: string
  password: string
  securityCode: string
}

const BANKERS = ['VIVA88', '3IN1BET']
const LEVELS: Level[] = ['super']
const OPTIONS: CreateOption[] = ['from_parent']

const DEFAULT_PARAMS: Record<Tier, TierParams> = {
  master: {
    members: '1',
    password: '1111qqqq@Q',
    code: '686868',
    points: '5000'
  },
  agent: {
    members: '1',
    password: '1111qqqq@Q',
    code: '686868',
    points: '1000'
  },
  member: {
    members: '1',
    password: '1111qqqq@Q',
    code: '',
    points: '1000'
  }
}

const COLUMNS = [
  { key: 'members', label: 'col_members', numeric: true, width: 'w-28' },
  { key: 'password', label: 'col_password', numeric: false, width: 'w-36' },
  { key: 'points', label: 'col_points', numeric: true, width: 'w-28' },
  { key: 'code', label: 'col_code', numeric: false, width: 'w-28' }
] as const satisfies readonly {
  key: keyof TierParams
  label: string
  numeric: boolean
  width: string
}[]

const ACCOUNT_FIELDS = [
  {
    key: 'loginName',
    label: 'login_name',
    placeholder: 'login_name_placeholder',
    required: true
  },
  {
    key: 'password',
    label: 'password',
    placeholder: 'password_placeholder',
    required: true
  },
  {
    key: 'securityCode',
    label: 'security_code',
    placeholder: 'security_code_placeholder',
    required: true
  }
] as const satisfies readonly {
  key: keyof AccountForm
  label: string
  placeholder: string
  required: boolean
}[]

const EMPTY_FORM: AccountForm = { loginName: '', password: '', securityCode: '' }

const SAVE_AUTH_KEY = 'createAccount.saveAuth'
const LEGACY_AUTH_KEY = 'createAccount.auth'
const LEGACY_AUTH_BANKER = 'VIVA88'

const savedAuthKey = (banker: string) => `${LEGACY_AUTH_KEY}.${banker}`

const readSaveAuth = () => localStorage.getItem(SAVE_AUTH_KEY) === 'true'

const readSavedForm = (banker: string): AccountForm => {
  if (!readSaveAuth()) return EMPTY_FORM
  try {
    const raw =
      localStorage.getItem(savedAuthKey(banker)) ??
      (banker === LEGACY_AUTH_BANKER ? localStorage.getItem(LEGACY_AUTH_KEY) : null)
    const saved = JSON.parse(raw ?? 'null')
    if (!saved || typeof saved !== 'object') return EMPTY_FORM
    return Object.fromEntries(
      Object.keys(EMPTY_FORM).map((key) => [key, typeof saved[key] === 'string' ? saved[key] : ''])
    ) as unknown as AccountForm
  } catch {
    return EMPTY_FORM
  }
}

const writeSavedForm = (banker: string, form: AccountForm) => {
  localStorage.setItem(savedAuthKey(banker), JSON.stringify(form))
  if (banker === LEGACY_AUTH_BANKER) localStorage.removeItem(LEGACY_AUTH_KEY)
}

const clearSavedForms = () => {
  localStorage.removeItem(LEGACY_AUTH_KEY)
  BANKERS.forEach((banker) => localStorage.removeItem(savedAuthKey(banker)))
}

type LoginState = 'idle' | 'loading' | 'success'

interface LoginError {
  field?: LoginErrorField
  message: string
}

interface PrefixSetup {
  width: number
  suggested: string
}

const CountStepper = ({
  value,
  max,
  title,
  disabled,
  onChange,
  onStep
}: {
  value: string
  max: number
  title?: string
  disabled?: boolean
  onChange: (value: string) => void
  onStep: (delta: number) => void
}) => {
  const count = Number.parseInt(value, 10) || 0
  const buttonClass =
    'flex h-full w-7 shrink-0 items-center justify-center text-slate-400 transition-colors hover:bg-main-color-light hover:text-main-color disabled:pointer-events-none disabled:text-slate-200'

  return (
    <div
      title={title}
      className={cn(
        'ml-auto flex h-7 w-[6.5rem] items-center overflow-hidden rounded-full border border-border-default bg-white shadow-sm transition focus-within:border-main-color focus-within:ring-2 focus-within:ring-main-color/15 hover:border-slate-400',
        disabled && 'pointer-events-none bg-slate-50 opacity-60'
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || count <= 0}
        onClick={() => onStep(-1)}
        className={buttonClass}
      >
        <MinusIcon className="size-3" />
      </button>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onStep(e.key === 'ArrowUp' ? 1 : -1)
          }
        }}
        inputMode="numeric"
        placeholder="0"
        disabled={disabled}
        className="h-full min-w-0 flex-1 bg-transparent text-center text-[13px] font-medium tabular-nums text-text-default outline-none"
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || count >= max}
        onClick={() => onStep(1)}
        className={buttonClass}
      >
        <PlusIcon className="size-3" />
      </button>
    </div>
  )
}

export default function CreateAccount() {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const formatDuration = useFormatDuration()

  const [banker, setBanker] = useState(BANKERS[0])
  const [level, setLevel] = useState<Level>('super')
  const [option, setOption] = useState<CreateOption>('from_parent')
  const [form, setForm] = useState<AccountForm>(() => readSavedForm(BANKERS[0]))
  const [saveAuth, setSaveAuth] = useState(readSaveAuth)
  const [params, setParams] = useState(DEFAULT_PARAMS)
  const [touched, setTouched] = useState<Partial<Record<keyof AccountForm, boolean>>>({})
  const [showResult, setShowResult] = useState(true)
  const [prefixes, setPrefixes] = useState<Record<string, string>>({})
  const [planSeed, setPlanSeed] = useState(newPlanSeed)
  const [copiedCounts, setCopiedCounts] = useState<Partial<Record<Tier, number>>>({})
  const [statuses, setStatuses] = useState<Record<string, AccountStatus>>({})
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [startMessage, setStartMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(
    null
  )
  const [loginState, setLoginState] = useState<LoginState>('idle')
  const [loginError, setLoginError] = useState<LoginError | null>(null)
  const [prefixSetup, setPrefixSetup] = useState<PrefixSetup | null>(null)
  const [siteAccount, setSiteAccount] = useState('')
  const [prefixChecks, setPrefixChecks] = useState<Record<string, PrefixCheckEntry>>({})
  const [checkTick, setCheckTick] = useState(0)
  const [paceLevel, setPaceLevel] = useState<PaceLevel>(() => readPaceLevel(DEFAULT_PACE_LEVEL))
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [elapsedBefore, setElapsedBefore] = useState(0)
  const [runEstimate, setRunEstimate] = useState(0)
  const [now, setNow] = useState(Date.now)
  const checkingRef = useRef(false)
  const sessionRef = useRef(0)

  const loggedIn = loginState === 'success'
  const locked = running || hasRun

  useEffect(() => {
    window.electron.ipcRenderer.invoke(CREATE_ACCOUNT_CHANNEL.logout)
  }, [])

  useEffect(
    () =>
      window.electron.ipcRenderer.on(
        CREATE_ACCOUNT_CHANNEL.status,
        (_event, { planId, status, message }: CreateAccountStatusEvent) => {
          setStatuses((prev) => ({ ...prev, [planId]: status }))
          if (message) console.error(`[CreateAccount] ${planId}: ${message}`)
        }
      ),
    []
  )

  const tiers = useMemo(() => TIERS_BY_LEVEL[level], [level])
  const rules = useMemo(() => bankerRules(banker), [banker])

  const masterCheck = useMemo(
    () =>
      loggedIn && prefixSetup && tiers[0] === 'master'
        ? { ...prefixSetup, statusOf: (account: string) => prefixChecks[account]?.status }
        : undefined,
    [loggedIn, prefixSetup, tiers, prefixChecks]
  )

  const plan = useMemo(
    () =>
      buildAccountPlan({
        banker,
        rootAccount: siteAccount,
        tiers,
        params,
        prefixes,
        masterCheck,
        seed: planSeed
      }),
    [banker, siteAccount, tiers, params, prefixes, masterCheck, planSeed]
  )

  useEffect(() => {
    if (!masterCheck || checkingRef.current) return
    const next = plan.master.find(
      (row) =>
        row.prefix.length === masterCheck.width &&
        row.error !== 'prefix_duplicate' &&
        !prefixChecks[row.account]
    )
    if (!next) return

    const account = next.account
    const session = sessionRef.current
    const save = (entry: PrefixCheckEntry) => {
      if (sessionRef.current === session) setPrefixChecks((prev) => ({ ...prev, [account]: entry }))
    }

    checkingRef.current = true
    save({ status: 'checking' })
    window.electron.ipcRenderer
      .invoke(CREATE_ACCOUNT_CHANNEL.checkPrefix, account)
      .then((result: CheckPrefixResult) => save(result))
      .catch((error) =>
        save({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      )
      .finally(() => {
        checkingRef.current = false
        setCheckTick((prev) => prev + 1)
      })
  }, [masterCheck, plan, prefixChecks, checkTick])

  const retryPrefixCheck = (account: string) => {
    if (locked) return
    setPrefixChecks((prev) => {
      const { [account]: _removed, ...rest } = prev
      return rest
    })
  }

  const plannedAccounts = useMemo(() => tiers.flatMap((tier) => plan[tier]), [tiers, plan])
  const paceCounts = useMemo(() => countPaceActions(banker, tiers, plan), [banker, tiers, plan])
  const estimate = useMemo(
    () => estimateDuration(rules.pacing, paceCounts, createPaceScale(paceLevel)),
    [rules, paceCounts, paceLevel]
  )

  useEffect(() => {
    if (runStartedAt === null) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [runStartedAt])

  const segmentElapsed = runStartedAt === null ? 0 : now - runStartedAt
  const elapsed = elapsedBefore + segmentElapsed
  const remaining = runEstimate - segmentElapsed
  const canResume =
    hasRun && !running && plannedAccounts.some((item) => statuses[item.id] === 'stopped')
  const hasPlanError = plannedAccounts.some((item) => item.error)

  const fieldError = (field: (typeof ACCOUNT_FIELDS)[number]) => {
    if (field.required && touched[field.key] && !form[field.key].trim()) {
      return t(`${field.label}_required`)
    }
    if (loginError?.field === field.key) return t(`login_error_${field.key}`)
    return undefined
  }

  const updateForm = (key: keyof AccountForm, value: string) => {
    if (loggedIn) return
    setForm((prev) => ({ ...prev, [key]: value }))
    setLoginError((prev) => (prev && (!prev.field || prev.field === key) ? null : prev))
  }

  const updateParam = (tier: Tier, key: keyof TierParams, value: string) => {
    if (locked) return
    setParams((prev) => ({ ...prev, [tier]: { ...prev[tier], [key]: value } }))
    setStatuses({})
  }

  const updateMemberCount = (tier: Tier, value: string) => {
    const digits = value.replace(/\D/g, '')
    updateParam(tier, 'members', digits && String(Math.min(Number(digits), MAX_COUNT[tier])))
  }

  const stepMemberCount = (tier: Tier, delta: number) => {
    const next = parseCount(params[tier].members, tier) + delta
    updateParam(tier, 'members', String(Math.min(Math.max(next, 0), MAX_COUNT[tier])))
  }

  const updatePrefix = (id: string, value: string) => {
    if (locked) return
    setPrefixes((prev) => ({ ...prev, [id]: value }))
    setStatuses({})
  }

  const changePaceLevel = (value: PaceLevel) => {
    if (locked) return
    setPaceLevel(value)
    writePaceLevel(value)
  }

  const handleResetParams = () => {
    if (locked) return
    setParams(DEFAULT_PARAMS)
    setPrefixes({})
    setPlanSeed(newPlanSeed())
    setStatuses({})
  }

  const successByTier = tiers
    .map((tier) => ({
      tier,
      rows: plan[tier].filter((row) => statuses[row.id] === 'success')
    }))
    .filter(({ rows }) => rows.length > 0)

  const copySuccess = async (tier: Tier, rows: PlannedAccount[]) => {
    await navigator.clipboard.writeText(
      rows
        .map((row) =>
          [row.loginName, row.password, ...(tier === 'member' ? [] : [row.code])].join('\t')
        )
        .join('\n')
    )
    setCopiedCounts((prev) => ({ ...prev, [tier]: rows.length }))
  }

  const missingFields = ACCOUNT_FIELDS.filter((field) => field.required && !form[field.key].trim())
  const invalidCodeTiers = tiers.filter((tier) => !isSecurityCodeValid(tier, params[tier].code))
  const canStart =
    loggedIn &&
    !missingFields.length &&
    !invalidCodeTiers.length &&
    !hasPlanError &&
    plannedAccounts.length > 0

  const touchAccountFields = () =>
    setTouched(
      Object.fromEntries(ACCOUNT_FIELDS.filter((f) => f.required).map((f) => [f.key, true]))
    )

  const applyChangedPassword = (password: string | undefined, save: boolean) => {
    if (!password) return form
    const next = { ...form, password }
    setForm(next)
    if (save && saveAuth) writeSavedForm(banker, next)
    return next
  }

  const handleLogin = async () => {
    touchAccountFields()
    if (missingFields.length || loginState !== 'idle') return

    setLoginState('loading')
    setLoginError(null)
    try {
      const result: CreateAccountLoginResult = await window.electron.ipcRenderer.invoke(
        CREATE_ACCOUNT_CHANNEL.login,
        { banker, level, auth: form }
      )
      const current = applyChangedPassword(result.password, !result.success)
      if (!result.success) {
        setLoginState('idle')
        setLoginError({ field: result.field, message: result.message || t('login_failed') })
        return
      }

      if (saveAuth) writeSavedForm(banker, current)
      resetRun(result)
      setLoginState('success')
    } catch (error) {
      setLoginState('idle')
      setLoginError({ message: error instanceof Error ? error.message : String(error) })
    }
  }

  const resetRun = (result: CreateAccountLoginResult) => {
    sessionRef.current++
    setSiteAccount(result.accountName ?? '')
    setPrefixes({})
    setPlanSeed(newPlanSeed())
    setStatuses({})
    setStartMessage(null)
    setPrefixChecks({})
    setHasRun(false)
    setPrefixSetup({
      width: result.prefixWidth ?? 2,
      suggested: result.suggestedPrefix ?? ''
    })
  }

  const handleClear = async () => {
    if (running || clearing) return
    setClearing(true)
    try {
      const result: CreateAccountLoginResult = await window.electron.ipcRenderer.invoke(
        CREATE_ACCOUNT_CHANNEL.refresh
      )
      applyChangedPassword(result.password, true)
      if (!result.success) {
        setStartMessage({ tone: 'error', text: result.message || t('clear_failed') })
        return
      }
      resetRun(result)
    } catch (error) {
      setStartMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setClearing(false)
    }
  }

  const toggleSaveAuth = (checked: boolean) => {
    setSaveAuth(checked)
    localStorage.setItem(SAVE_AUTH_KEY, String(checked))
    if (!checked) clearSavedForms()
    else if (loggedIn) writeSavedForm(banker, form)
  }

  const changeBanker = (value: string) => {
    if (loginState !== 'idle') return
    setBanker(value)
    setForm(readSavedForm(value))
    setTouched({})
    setLoginError(null)
  }

  const handleLogout = async () => {
    if (running || clearing) return
    await window.electron.ipcRenderer.invoke(CREATE_ACCOUNT_CHANNEL.logout)
    sessionRef.current++
    setLoginState('idle')
    setSiteAccount('')
    setPrefixSetup(null)
    setPrefixChecks({})
    setPrefixes({})
    setPlanSeed(newPlanSeed())
    setStatuses({})
    setStartMessage(null)
    setHasRun(false)
    setElapsedBefore(0)
  }

  const buildPayload = () =>
    buildCreateAccountPayload({
      banker,
      level,
      option,
      auth: { ...form, accountName: siteAccount },
      tiers,
      plan,
      params,
      paceLevel
    })

  const runPayload = async (payload: CreateAccountPayload, expected: number, before: number) => {
    const startedAt = Date.now()
    setStartMessage(null)
    setShowResult(true)
    setRunning(true)
    setElapsedBefore(before)
    setRunEstimate(expected)
    setRunStartedAt(startedAt)
    try {
      const result: CreateAccountResult = await window.electron.ipcRenderer.invoke(
        CREATE_ACCOUNT_CHANNEL.start,
        payload
      )
      if (result.stopped) {
        setStartMessage({ tone: 'info', text: result.message || t('run_stopped') })
        setStatuses((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([id, status]) => [
              id,
              status === 'pending' || status === 'processing' ? 'stopped' : status
            ])
          )
        )
      } else if (!result.success) {
        setStartMessage({ tone: 'error', text: result.message || t('start_failed') })
      } else if (result.message) {
        setStartMessage({ tone: 'info', text: result.message })
      }
    } catch (error) {
      setStartMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setRunning(false)
      setStopping(false)
      setElapsedBefore(before + Date.now() - startedAt)
      setRunStartedAt(null)
      setHasRun(true)
    }
  }

  const handleStart = async () => {
    touchAccountFields()
    if (!canStart || running || hasRun) return
    setStatuses(Object.fromEntries(plannedAccounts.map((item) => [item.id, 'pending'])))
    await runPayload(buildPayload(), estimate.avg, 0)
  }

  const handleResume = async () => {
    if (!canResume) return
    const payload = buildResumePayload(buildPayload(), statuses)
    if (!payload.accounts.length) return
    const counts = countNodePaceActions(banker, payload.accounts)
    const expected = estimateDuration(rules.pacing, counts, createPaceScale(paceLevel)).avg
    setStatuses((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([id, status]) => [id, status === 'stopped' ? 'pending' : status])
      )
    )
    await runPayload(payload, expected, elapsed)
  }

  const handleStop = async () => {
    if (!running || stopping) return
    setStopping(true)
    await window.electron.ipcRenderer.invoke(CREATE_ACCOUNT_CHANNEL.stop)
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <Card
        title={t('section_setup')}
        description={t('section_setup_desc')}
        footer={
          <>
            <div className="min-w-0 text-[11px]">
              {loginState === 'loading' ? (
                <span className="text-slate-500">{t('logging_in')}</span>
              ) : loginError ? (
                <span className="break-all text-red-500">
                  {t('login_failed')}: {loginError.message}
                </span>
              ) : loggedIn ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-px font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    <CheckIcon className="size-3" />
                    {t('login_success', { account: siteAccount.toUpperCase() })}
                  </span>
                  <span className="text-slate-500">{t('prefix_hint')}</span>
                </div>
              ) : (
                <span className="text-slate-500">{t('login_hint')}</span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-600">
                <Checkbox
                  checked={saveAuth}
                  onCheckedChange={(checked) => toggleSaveAuth(checked === true)}
                />
                {t('save_auth')}
              </label>
              {loggedIn ? (
                <Button
                  variant="outline"
                  onClick={handleLogout}
                  disabled={running || clearing}
                  className="h-8 min-w-28 text-[13px]"
                >
                  <ExitIcon />
                  {t('logout')}
                </Button>
              ) : (
                <Button
                  onClick={handleLogin}
                  disabled={loginState === 'loading'}
                  className="h-8 min-w-28 text-[13px]"
                >
                  {loginState === 'loading' ? (
                    <ReloadIcon className="animate-spin" />
                  ) : (
                    <EnterIcon />
                  )}
                  {t('login_now')}
                </Button>
              )}
            </div>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={t('banker')}>
            <Select
              value={banker}
              options={BANKERS}
              disabled={loginState !== 'idle'}
              onChange={changeBanker}
              renderLabel={(value) => value}
            />
          </Field>
          <Field label={t('level')}>
            <Select
              value={level}
              options={LEVELS}
              disabled={loginState !== 'idle'}
              onChange={setLevel}
              renderLabel={(value) => t(`level_${value}`)}
            />
          </Field>
          <Field label={t('options')}>
            <Select
              value={option}
              options={OPTIONS}
              onChange={setOption}
              renderLabel={(value) => t(`option_${value}`)}
            />
          </Field>
        </div>

        <div className="my-2.5 border-t border-dashed border-border-default" />

        <div className="grid grid-cols-1 items-start gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          {ACCOUNT_FIELDS.map((field) => {
            const error = fieldError(field)
            return (
              <Field key={field.key} label={t(field.label)} required={field.required} error={error}>
                <div className="relative">
                  <input
                    value={form[field.key]}
                    onChange={(e) => updateForm(field.key, e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, [field.key]: true }))}
                    onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                    placeholder={t(field.placeholder)}
                    disabled={loginState !== 'idle'}
                    className={cn(
                      controlClass,
                      'disabled:bg-slate-50 disabled:text-slate-500',
                      field.required && 'pr-9',
                      error && errorClass
                    )}
                  />
                  {field.required && form[field.key].trim() && (
                    <span className="pointer-events-none absolute right-3 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center rounded-full bg-green-color text-white">
                      <CheckIcon className="size-3" />
                    </span>
                  )}
                </div>
              </Field>
            )
          })}
        </div>
      </Card>

      {loggedIn && (
        <Card
          title={t('parameters')}
          description={t('parameters_desc')}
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
              <Button variant="outline" size="sm" onClick={handleResetParams} disabled={locked}>
                <ReloadIcon />
                {t('reset_default')}
              </Button>
            </div>
          }
        >
          <div className="custom-scrollbar -m-4 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-[13px] text-text-default">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="sticky left-0 z-10 w-28 border-b border-border-default/70 bg-slate-50 px-4 py-2 text-left font-medium">
                    {t('col_tier')}
                  </th>
                  {COLUMNS.map((column) => (
                    <th
                      key={column.key}
                      className={cn(
                        'border-b border-border-default/70 px-2 py-2 font-medium',
                        column.width,
                        column.numeric ? 'text-right' : 'text-left'
                      )}
                    >
                      <span className="px-2">{t(column.label)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tiers.map((tier) => (
                  <tr
                    key={tier}
                    className="group border-b border-border-default/50 last:border-b-0"
                  >
                    <td className="sticky left-0 z-10 bg-white px-4 py-1 group-hover:bg-slate-50">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset',
                          TIER_STYLES[tier]
                        )}
                      >
                        {t(`tier_${tier}`)}
                      </span>
                    </td>
                    {COLUMNS.map((column) => (
                      <td key={column.key} className="px-2 py-1 group-hover:bg-slate-50">
                        {column.key === 'members' ? (
                          <CountStepper
                            value={params[tier].members}
                            max={MAX_COUNT[tier]}
                            title={t('member_count_max', { max: MAX_COUNT[tier] })}
                            disabled={locked}
                            onChange={(value) => updateMemberCount(tier, value)}
                            onStep={(delta) => stepMemberCount(tier, delta)}
                          />
                        ) : column.key === 'code' && !hasSecurityCode(tier) ? (
                          <span className="block h-7" />
                        ) : (
                          <input
                            value={params[tier][column.key]}
                            onChange={(e) => updateParam(tier, column.key, e.target.value)}
                            inputMode={column.numeric ? 'decimal' : 'text'}
                            maxLength={column.key === 'code' ? SECURITY_CODE_LENGTH : undefined}
                            disabled={locked}
                            title={
                              column.key === 'code'
                                ? t('code_length', { length: SECURITY_CODE_LENGTH })
                                : undefined
                            }
                            className={cn(
                              'h-7 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] tabular-nums outline-none transition hover:border-border-default hover:bg-white focus:border-main-color focus:bg-white focus:ring-2 focus:ring-main-color/15 disabled:pointer-events-none disabled:text-slate-400',
                              column.numeric ? 'text-right' : 'text-left font-mono text-xs',
                              column.key === 'code' &&
                                !isSecurityCodeValid(tier, params[tier].code) &&
                                'border-red-400 hover:border-red-400 focus:border-red-400 focus:ring-red-400/15'
                            )}
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
      )}

      {loggedIn && (
        <Card
          title={t('created_info')}
          description={t('created_info_desc', { count: plannedAccounts.length })}
          extra={
            <div className="flex items-center gap-1">
              {successByTier.map(({ tier, rows }) => {
                const copied = copiedCounts[tier] === rows.length
                return (
                  <Button
                    key={tier}
                    variant="ghost"
                    size="sm"
                    onClick={() => copySuccess(tier, rows)}
                  >
                    {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
                    {copied
                      ? t('copied_tier', { tier: t(`tier_${tier}`) })
                      : t('copy_success_tier', { count: rows.length, tier: t(`tier_${tier}`) })}
                  </Button>
                )
              })}
              <Button variant="ghost" size="sm" onClick={() => setShowResult((prev) => !prev)}>
                {showResult ? <EyeOpenIcon /> : <EyeNoneIcon />}
                {t(showResult ? 'hide' : 'show')}
              </Button>
            </div>
          }
        >
          {showResult ? (
            <CreatedAccounts
              tiers={tiers}
              plan={plan}
              statuses={statuses}
              onPrefixChange={updatePrefix}
              masterPrefix={
                masterCheck
                  ? { width: masterCheck.width, checks: prefixChecks, onRetry: retryPrefixCheck }
                  : undefined
              }
              readOnly={locked}
            />
          ) : (
            <p className="text-center text-xs text-slate-500">{t('preview_hidden')}</p>
          )}
        </Card>
      )}

      {loggedIn && (
        <ActionBar
          progress={
            (running || hasRun) && (
              <RunProgress
                ids={plannedAccounts.map((item) => item.id)}
                statuses={statuses}
                running={running}
                stopping={stopping}
                elapsed={elapsed}
                remaining={remaining}
                formatDuration={formatDuration}
              />
            )
          }
          message={
            startMessage ? (
              <span
                className={cn(
                  'break-all',
                  startMessage.tone === 'error' ? 'text-red-500' : 'text-amber-600'
                )}
              >
                {startMessage.text}
              </span>
            ) : missingFields.length ? (
              <span className="text-amber-600">
                {t('start_missing_fields', {
                  fields: missingFields.map((field) => t(field.label)).join(', ')
                })}
              </span>
            ) : invalidCodeTiers.length ? (
              <span className="text-red-500">
                {t('start_code_error', {
                  tiers: invalidCodeTiers.map((tier) => t(`tier_${tier}`)).join(', '),
                  length: SECURITY_CODE_LENGTH
                })}
              </span>
            ) : hasPlanError ? (
              <span className="text-red-500">{t('start_plan_error')}</span>
            ) : running || hasRun ? null : (
              <div className="flex flex-wrap items-center gap-2 text-slate-600">
                <span>{t('start_summary')}:</span>
                {tiers.map((tier) => (
                  <span
                    key={tier}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-1.5 py-px font-medium ring-1 ring-inset',
                      TIER_STYLES[tier]
                    )}
                  >
                    <span className="tabular-nums">{plan[tier].length}</span>
                    {t(`tier_${tier}`)}
                  </span>
                ))}
                <span className="tabular-nums text-slate-500">
                  · {t('eta_summary', { time: formatDuration(estimate.avg) })}
                </span>
              </div>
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
                  <Button
                    onClick={handleResume}
                    disabled={clearing}
                    className="h-8 min-w-28 text-[13px]"
                  >
                    <PlayIcon />
                    {t('resume')}
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={handleClear}
                  disabled={clearing}
                  className="h-8 min-w-28 text-[13px]"
                >
                  <ReloadIcon className={cn(clearing && 'animate-spin')} />
                  {t(clearing ? 'clearing' : 'clear')}
                </Button>
              </div>
            ) : (
              <Button
                onClick={handleStart}
                disabled={!canStart || running}
                className="h-8 min-w-28 text-[13px]"
              >
                <PlayIcon />
                {t('start')}
              </Button>
            )
          }
        />
      )}
    </div>
  )
}
