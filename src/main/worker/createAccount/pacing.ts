import type { BankerPacing, PaceAction, PaceRange } from '@shared/pacing'

import { sleep } from './http'
import { sleepUnlessStopped } from './stop'

interface ActivePacing {
  pacing: BankerPacing
  scale: number
  actions: number
}

let active: ActivePacing | null = null

const pick = ([low, high]: PaceRange, scale: number) =>
  Math.round((low + ((high - low) * (Math.random() + Math.random())) / 2) * scale)

export const startPacing = (pacing: BankerPacing, scale: number) => {
  active = { pacing, scale, actions: 0 }
}

export const think = async () => {
  if (!active) return
  await sleep(pick(active.pacing.think, active.scale))
}

const KEYSTROKE: PaceRange = [90, 240]

export const typing = async (chars: number) => {
  if (!active || chars <= 0) return
  const per = pick(KEYSTROKE, active.scale)
  await sleep(chars * per + pick(active.pacing.think, active.scale) / 2)
}

export const pace = async (
  action: PaceAction,
  label: string,
  interruptible = action === 'create'
) => {
  if (!active) return
  const { pacing, scale } = active
  active.actions++
  if (active.actions === 1) return

  let wait = pick(pacing.gap[action], scale)
  if (pacing.breakEvery > 0 && (active.actions - 1) % pacing.breakEvery === 0) {
    wait += pick(pacing.breakGap, scale)
  }
  console.log(`[CreateAccount] Wait ${(wait / 1000).toFixed(1)}s before ${action} ${label}`)
  await (interruptible ? sleepUnlessStopped(wait) : sleep(wait))
}
