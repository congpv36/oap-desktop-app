import { useTranslation } from 'react-i18next'
import { ClockIcon, ExclamationTriangleIcon } from '@radix-ui/react-icons'
import {
  type BankerPacing,
  PACE_LEVELS,
  type PaceActionCounts,
  type PaceEstimate,
  type PaceLevel,
  type PaceRange,
  paceScale
} from '@shared/pacing'

import { cn } from '@renderer/lib/utils'

const PACE_LEVEL_KEY = 'createAccount.paceLevel'

export const readPaceLevel = (fallback: PaceLevel): PaceLevel => {
  const saved = localStorage.getItem(PACE_LEVEL_KEY)
  return PACE_LEVELS.some((item) => item.key === saved) ? (saved as PaceLevel) : fallback
}

export const writePaceLevel = (level: PaceLevel) => localStorage.setItem(PACE_LEVEL_KEY, level)

export const useFormatDuration = () => {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  return (ms: number) => {
    const total = Math.max(Math.round(ms / 1000), 0)
    const step = total >= 60 ? 5 : 1
    const rounded = Math.round(total / step) * step
    const h = Math.floor(rounded / 3600)
    const m = Math.floor((rounded % 3600) / 60)
    const s = rounded % 60
    if (h) return t('duration_h', { h, m })
    if (m) return s ? t('duration_m', { m, s }) : t('duration_m0', { m })
    return t('duration_s', { s })
  }
}

export const formatClock = (ms: number) => {
  const total = Math.max(Math.floor(ms / 1000), 0)
  const h = Math.floor(total / 3600)
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

const seconds = (ms: number) => {
  const value = ms / 1000
  return value >= 10 ? String(Math.round(value)) : String(Math.round(value * 10) / 10)
}

const rangeText = ([low, high]: PaceRange, scale: number) =>
  `${seconds(low * scale)}–${seconds(high * scale)}s`

export default function PaceControl({
  level,
  pacing,
  counts,
  estimate,
  disabled,
  hideRiskHint,
  onChange
}: {
  level: PaceLevel
  pacing: BankerPacing
  counts: PaceActionCounts
  estimate: PaceEstimate
  disabled?: boolean
  hideRiskHint?: boolean
  onChange: (level: PaceLevel) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })
  const formatDuration = useFormatDuration()
  const scale = paceScale(level)
  const logins = counts.login + counts.memberLogin

  const details = [
    t('pace_detail_create', { range: rangeText(pacing.gap.create, scale) }),
    counts.login > 0 && t('pace_detail_login', { range: rangeText(pacing.gap.login, scale) }),
    counts.memberLogin > 0 &&
      t('pace_detail_member_login', { range: rangeText(pacing.gap.memberLogin, scale) }),
    pacing.breakEvery > 0 &&
      counts.create + logins > pacing.breakEvery &&
      t('pace_detail_break', {
        range: rangeText(pacing.breakGap, scale),
        count: pacing.breakEvery
      })
  ].filter(Boolean)

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div>
          <h4 className="text-[13px] font-semibold text-text-default">{t('pace_title')}</h4>
          <p className="text-[11px] text-slate-500">{t('pace_desc')}</p>
        </div>
        <div className="inline-flex w-fit overflow-hidden rounded-md border border-border-default bg-slate-50 p-0.5">
          {PACE_LEVELS.map((item) => (
            <button
              key={item.key}
              type="button"
              disabled={disabled}
              onClick={() => onChange(item.key)}
              className={cn(
                'rounded px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:text-text-default disabled:pointer-events-none',
                item.key === level
                  ? 'bg-white text-main-color shadow-sm ring-1 ring-inset ring-border-default'
                  : disabled && 'opacity-50'
              )}
            >
              {t(`pace_${item.key}`)}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500">{details.join(' · ')}</p>
        {!hideRiskHint && level === 'very_fast' && (
          <p className="flex items-center gap-1 text-[11px] text-amber-700">
            <ExclamationTriangleIcon className="size-3" />
            {t('pace_risk_hint')}
          </p>
        )}
      </div>

      <div className="flex min-w-48 flex-col items-end gap-0.5 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-border-default/70">
        <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
          <ClockIcon className="size-3" />
          {t('pace_eta')}
        </span>
        <span className="text-base font-semibold tabular-nums text-text-default">
          ~{formatDuration(estimate.avg)}
        </span>
        <span className="text-[11px] tabular-nums text-slate-500">
          {t('pace_eta_range', {
            min: formatDuration(estimate.min),
            max: formatDuration(estimate.max)
          })}
        </span>
        <span className="text-[11px] tabular-nums text-slate-400">
          {t('pace_actions', { create: counts.create, login: logins })}
        </span>
      </div>
    </div>
  )
}
