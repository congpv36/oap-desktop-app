import { useTranslation } from 'react-i18next'
import { MinusIcon, PlusIcon } from '@radix-ui/react-icons'
import {
  hasSecurityCode,
  isSecurityCodeValid,
  MAX_COUNT,
  parseCount,
  SECURITY_CODE_LENGTH,
  type Tier,
  TIER_STYLES,
  type TierParams
} from '@renderer/pages/CreateAccount/accountPlan'

import { cn } from '@renderer/lib/utils'

export const DEFAULT_PARAMS: Record<Tier, TierParams> = {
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

export default function ParamsTable({
  tiers,
  params,
  disabled,
  onChange
}: {
  tiers: Tier[]
  params: Record<Tier, TierParams>
  disabled?: boolean
  onChange: (tier: Tier, key: keyof TierParams, value: string) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'create_account_page' })

  const updateMemberCount = (tier: Tier, value: string) => {
    const digits = value.replace(/\D/g, '')
    onChange(tier, 'members', digits && String(Math.min(Number(digits), MAX_COUNT[tier])))
  }

  const stepMemberCount = (tier: Tier, delta: number) => {
    const next = parseCount(params[tier].members, tier) + delta
    onChange(tier, 'members', String(Math.min(Math.max(next, 0), MAX_COUNT[tier])))
  }

  return (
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
            <tr key={tier} className="group border-b border-border-default/50 last:border-b-0">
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
                      disabled={disabled}
                      onChange={(value) => updateMemberCount(tier, value)}
                      onStep={(delta) => stepMemberCount(tier, delta)}
                    />
                  ) : column.key === 'code' && !hasSecurityCode(tier) ? (
                    <span className="block h-7" />
                  ) : (
                    <input
                      value={params[tier][column.key]}
                      onChange={(e) => onChange(tier, column.key, e.target.value)}
                      inputMode={column.numeric ? 'decimal' : 'text'}
                      maxLength={column.key === 'code' ? SECURITY_CODE_LENGTH : undefined}
                      disabled={disabled}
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
  )
}
