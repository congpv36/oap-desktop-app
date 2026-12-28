import {
  prefixScore,
  superPrefix,
  type WithdrawCloseItem,
  type WithdrawCloseSuper
} from '@shared/withdrawClose'

import { errorText } from './control'
import { DuplicateMasterError } from './threeInOne'

interface LookupIssue {
  message: string
  duplicate: boolean
}

export interface Visit {
  superItem: WithdrawCloseSuper
  items: WithdrawCloseItem[]
}

const MAX_ISSUES_SHOWN = 3

export const createMasterQueue = (supers: WithdrawCloseSuper[], items: WithdrawCloseItem[]) => {
  const unresolved = new Map(items.map((item) => [item.id, item]))
  const tried = new Map(items.map((item) => [item.id, new Set<string>()]))
  const missedUplines = new Map(items.map((item) => [item.id, new Set<string>()]))
  const issues = new Map<string, LookupIssue[]>()
  const uplines = new Map<string, string>()
  const dead = new Map<string, string>()
  let fresh: string | null = null

  const score = (item: WithdrawCloseItem, { id, loginName }: WithdrawCloseSuper) =>
    Math.max(
      prefixScore(item.master, superPrefix(loginName)),
      prefixScore(item.master, superPrefix(uplines.get(id) ?? ''))
    )

  const isEligible = (item: WithdrawCloseItem, { id }: WithdrawCloseSuper) => {
    if (item.superId && item.superId !== id) return false
    if (dead.has(id) || tried.get(item.id)?.has(id)) return false
    const upline = uplines.get(id)
    return !upline || !missedUplines.get(item.id)?.has(upline)
  }

  const isWaitingForDeadSuper = (item: WithdrawCloseItem) => {
    const best = (list: WithdrawCloseSuper[]) =>
      Math.max(0, ...list.map((superItem) => score(item, superItem)))
    const deadScore = best(supers.filter(({ id }) => dead.has(id)))
    const triedScore = best(supers.filter(({ id }) => !dead.has(id) && tried.get(item.id)?.has(id)))
    return deadScore > triedScore
  }

  const next = (): Visit | null => {
    const matched = new Map<string, WithdrawCloseItem[]>()
    const unmatched: { item: WithdrawCloseItem; eligible: Set<string> }[] = []

    for (const item of unresolved.values()) {
      const eligible = supers.filter((superItem) => isEligible(item, superItem))
      if (!eligible.length) continue
      const [best] = eligible
        .map((superItem) => ({
          id: superItem.id,
          score: item.superId ? 1 : score(item, superItem),
          open: uplines.has(superItem.id) ? 1 : 0
        }))
        .sort((left, right) => right.score - left.score || right.open - left.open)
      if (best.score > 0) matched.set(best.id, [...(matched.get(best.id) ?? []), item])
      else if (!isWaitingForDeadSuper(item)) {
        unmatched.push({ item, eligible: new Set(eligible.map(({ id }) => id)) })
      }
    }

    const matchedSuper = supers.find(({ id }) => matched.has(id))
    if (matchedSuper) {
      return { superItem: matchedSuper, items: matched.get(matchedSuper.id) ?? [] }
    }

    const candidates = supers.filter(({ id }) => unmatched.some(({ eligible }) => eligible.has(id)))
    const superItem =
      candidates.find(({ id }) => id === fresh) ??
      candidates.find(({ id }) => !uplines.has(id)) ??
      candidates[0]
    if (!superItem) return null
    return {
      superItem,
      items: unmatched.filter(({ eligible }) => eligible.has(superItem.id)).map(({ item }) => item)
    }
  }

  return {
    next,
    opened: (superId: string, upline: string) => {
      uplines.set(superId, upline.toLowerCase())
      fresh = superId
    },
    failed: (superId: string, message: string) => dead.set(superId, message),
    found: (item: WithdrawCloseItem) => unresolved.delete(item.id),
    missed: (item: WithdrawCloseItem, superId: string) => {
      tried.get(item.id)?.add(superId)
      const upline = uplines.get(superId)
      if (upline) missedUplines.get(item.id)?.add(upline)
    },
    lookupFailed: (item: WithdrawCloseItem, superItem: WithdrawCloseSuper, error: unknown) => {
      tried.get(item.id)?.add(superItem.id)
      const issue = {
        message: `${superItem.loginName}: ${errorText(error)}`,
        duplicate: error instanceof DuplicateMasterError
      }
      issues.set(item.id, [...(issues.get(item.id) ?? []), issue])
    },
    remaining: () =>
      [...unresolved.values()].map((item) => {
        const loginIssues = supers
          .filter(({ id }) => dead.has(id) && (!item.superId || item.superId === id))
          .filter(({ id }) => !tried.get(item.id)?.has(id))
          .sort((left, right) => score(item, right) - score(item, left))
          .map(({ id, loginName }) => ({
            message: `${loginName} login failed: ${dead.get(id)}`,
            duplicate: false
          }))
        const all: LookupIssue[] = [...(issues.get(item.id) ?? []), ...loginIssues]
        const hidden = all.length - MAX_ISSUES_SHOWN
        const shown = all.slice(0, MAX_ISSUES_SHOWN).map((issue) => issue.message)
        return {
          id: item.id,
          message: [...shown, ...(hidden > 0 ? [`+${hidden} more`] : [])].join('; '),
          retryable: !all.length || !all.every((issue) => issue.duplicate)
        }
      })
  }
}

export type MasterQueue = ReturnType<typeof createMasterQueue>
