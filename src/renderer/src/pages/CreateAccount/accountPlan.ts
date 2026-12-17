import type { Tier } from '@shared/accountPlan'

export * from '@shared/accountPlan'

export const TIER_STYLES: Record<Tier, string> = {
  master: 'bg-violet-50 text-violet-700 ring-violet-200',
  agent: 'bg-sky-50 text-sky-700 ring-sky-200',
  member: 'bg-emerald-50 text-emerald-700 ring-emerald-200'
}
