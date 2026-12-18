export type PaceRange = readonly [number, number]
export type PaceAction = 'create' | 'login' | 'memberLogin'

export interface BankerPacing {
  gap: Record<PaceAction, PaceRange>
  think: PaceRange
  thinks: Record<PaceAction, number>
  work: Record<PaceAction, number>
  breakEvery: number
  breakGap: PaceRange
}

export const PACE_LEVELS = [
  { key: 'very_fast', scale: 0.35, createScale: 0.6 },
  { key: 'fast', scale: 0.6, createScale: 1 },
  { key: 'balanced', scale: 1, createScale: 1.5 },
  { key: 'safe', scale: 1.5, createScale: 2.2 },
  { key: 'very_safe', scale: 2.2, createScale: 3.2 }
] as const

export type PaceLevel = (typeof PACE_LEVELS)[number]['key']

export const DEFAULT_PACE_LEVEL: PaceLevel = 'balanced'

export const paceScale = (level: PaceLevel) =>
  PACE_LEVELS.find((item) => item.key === level)?.scale ?? 1

export const createPaceScale = (level: PaceLevel) =>
  PACE_LEVELS.find((item) => item.key === level)?.createScale ?? 1.5

export const isPaceLevel = (value: unknown): value is PaceLevel =>
  PACE_LEVELS.some((item) => item.key === value)

export const PACE_ACTIONS: PaceAction[] = ['create', 'login', 'memberLogin']

export type PaceActionCounts = Record<PaceAction, number>

export interface PaceEstimate {
  min: number
  avg: number
  max: number
}

export const estimateDuration = (
  pacing: BankerPacing,
  counts: PaceActionCounts,
  scale: number
): PaceEstimate => {
  const total = PACE_ACTIONS.reduce((sum, action) => sum + counts[action], 0)
  if (!total) return { min: 0, avg: 0, max: 0 }

  const breaks = pacing.breakEvery > 0 ? Math.floor((total - 1) / pacing.breakEvery) : 0
  const at = (pick: (range: PaceRange) => number) => {
    let waited = breaks * pick(pacing.breakGap)
    let worked = 0
    PACE_ACTIONS.forEach((action) => {
      const gaps = action === 'create' ? Math.max(counts[action] - 1, 0) : counts[action]
      waited += gaps * pick(pacing.gap[action])
      waited += counts[action] * pacing.thinks[action] * pick(pacing.think)
      worked += counts[action] * pacing.work[action]
    })
    return Math.round(waited * scale + worked)
  }

  return {
    min: at(([low]) => low),
    avg: at(([low, high]) => (low + high) / 2),
    max: at(([, high]) => high)
  }
}
