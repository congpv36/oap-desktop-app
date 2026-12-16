import {
  allPrefixes,
  bankerRules,
  type CreateAccountAuth,
  type CreateAccountNode,
  type CreateAccountPayload,
  type CreateOption,
  FIRST_LOGIN_PASSWORD,
  FIRST_LOGIN_TIERS,
  type Level,
  PREFIX_CHARS,
  type PrefixCheckStatus,
  type Tier
} from '@shared/createAccount'
import type { PaceActionCounts, PaceLevel } from '@shared/pacing'
import { v4 as uuidv4 } from 'uuid'

export type { CreateOption, Level, Tier }
export type AccountStatus = 'pending' | 'processing' | 'success' | 'failed' | 'stopped'

export interface TierParams {
  members: string
  password: string
  code: string
  points: string
}

export interface PlannedAccount {
  id: string
  parentId: string
  tier: Tier
  label: string
  parent: string
  prefix: string
  width: number
  account: string
  loginName: string
  password: string
  code: string
  error?: PlanError
}

export type PlanError =
  | 'prefix_required'
  | 'prefix_duplicate'
  | 'prefix_unavailable'
  | 'prefix_pending'
  | 'prefix_check_failed'

export interface MasterPrefixCheck {
  width: number
  suggested: string
  statusOf: (account: string) => PrefixCheckStatus | undefined
}

const CHECK_ERRORS: Record<PrefixCheckStatus, PlanError | undefined> = {
  checking: 'prefix_pending',
  available: undefined,
  taken: 'prefix_unavailable',
  error: 'prefix_check_failed'
}

export type AccountPlan = Record<Tier, PlannedAccount[]>

export const TIERS_BY_LEVEL: Record<Level, Tier[]> = {
  super: ['master', 'agent', 'member'],
  master: ['agent', 'member'],
  agent: ['member']
}

export const MAX_COUNT: Record<Tier, number> = { master: 10, agent: 10, member: 100 }

export const TIER_STYLES: Record<Tier, string> = {
  master: 'bg-violet-50 text-violet-700 ring-violet-200',
  agent: 'bg-sky-50 text-sky-700 ring-sky-200',
  member: 'bg-emerald-50 text-emerald-700 ring-emerald-200'
}

export const hasSecurityCode = (tier: Tier) => FIRST_LOGIN_TIERS.includes(tier)

export const SECURITY_CODE_LENGTH = 6

export const isSecurityCodeValid = (tier: Tier, code: string) =>
  !hasSecurityCode(tier) || code.length === SECURITY_CODE_LENGTH

export const parseCount = (value: string, tier: Tier) => {
  const count = Number.parseInt(value, 10)
  if (Number.isNaN(count) || count < 0) return 0
  return Math.min(count, MAX_COUNT[tier])
}

const isMasterRowId = (id: string) => /^\/master-\d+$/.test(id)

export const newPlanSeed = () => Math.floor(Math.random() * 0x100000000)

const hashString = (value: string) => {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

const seededRandom = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const randomPrefixes = (width: number, count: number, taken: Set<string>, seed: number) => {
  const random = seededRandom(seed)
  const capacity = PREFIX_CHARS.length ** width - taken.size
  const picked = new Set<string>()
  while (picked.size < Math.min(count, capacity)) {
    const prefix = Array.from(
      { length: width },
      () => PREFIX_CHARS[Math.floor(random() * PREFIX_CHARS.length)]
    ).join('')
    if (!taken.has(prefix)) picked.add(prefix)
  }
  return [...picked]
}

export const buildAccountPlan = ({
  banker,
  rootAccount,
  tiers,
  params,
  prefixes,
  masterCheck,
  seed
}: {
  banker: string
  rootAccount: string
  tiers: Tier[]
  params: Record<Tier, TierParams>
  prefixes: Record<string, string>
  masterCheck?: MasterPrefixCheck
  seed: number
}): AccountPlan => {
  const plan: AccountPlan = { master: [], agent: [], member: [] }
  if (!rootAccount) return plan

  const rules = bankerRules(banker)
  const widthOf = (tier: Tier) =>
    tier === 'master' && masterCheck ? masterCheck.width : rules.prefixWidth[tier]
  const defaultPrefix = (tier: Tier, index: number) =>
    String(index).padStart(rules.prefixWidth[tier], '0')
  const loginNameOf = (tier: Tier, parent: string, account: string) =>
    rules.nicknameLogin && tier !== 'member' ? `${parent.charAt(0)}${account}` : account

  const chosenMasterPrefixes = new Set(
    Object.entries(prefixes)
      .filter(([id]) => isMasterRowId(id))
      .map(([, prefix]) => prefix)
  )
  const orderedPrefixes = masterCheck ? allPrefixes(masterCheck.width) : []
  const suggestedIndex = Math.max(orderedPrefixes.indexOf(masterCheck?.suggested ?? ''), 0)
  const suggestedMasterPrefixes = [
    ...orderedPrefixes.slice(suggestedIndex),
    ...orderedPrefixes.slice(0, suggestedIndex)
  ].filter(
    (prefix) =>
      !chosenMasterPrefixes.has(prefix) &&
      masterCheck?.statusOf(`${rootAccount}${prefix}`) !== 'taken'
  )
  let nextSuggested = 0
  const siblingPrefixes = (parentId: string, tier: Tier, ids: string[]) => {
    if (tier === 'master') return []
    const taken = new Set(ids.map((id) => prefixes[id]).filter((prefix) => prefix !== undefined))
    return randomPrefixes(
      rules.prefixWidth[tier],
      ids.length,
      taken,
      hashString(`${seed}:${parentId}:${tier}`)
    )
  }

  const walk = (depth: number, parent: string, parentId: string) => {
    const tier = tiers[depth]
    if (!tier) return

    const count = parseCount(params[tier].members, tier)
    const ids = Array.from({ length: count }, (_, index) => `${parentId}/${tier}-${index}`)
    const randoms = siblingPrefixes(parentId, tier, ids)
    let nextRandom = 0
    const resolvePrefix = (id: string, index: number) => {
      if (prefixes[id] !== undefined) return prefixes[id]
      if (tier !== 'master') return randoms[nextRandom++] ?? defaultPrefix(tier, index)
      if (masterCheck) return suggestedMasterPrefixes[nextSuggested++] ?? ''
      return defaultPrefix(tier, index)
    }

    for (let index = 0; index < count; index++) {
      const id = ids[index]
      const prefix = resolvePrefix(id, index)
      const account = `${parent}${prefix}`

      plan[tier].push({
        id,
        parentId,
        tier,
        label: `${tier.toUpperCase()}${plan[tier].length + 1}`,
        parent,
        prefix,
        width: widthOf(tier),
        account,
        loginName: loginNameOf(tier, parent, account),
        password: params[tier].password,
        code: hasSecurityCode(tier) ? params[tier].code : ''
      })

      walk(depth + 1, account, id)
    }
  }

  walk(0, rootAccount, '')

  const all = tiers.flatMap((tier) => plan[tier])
  const occurrences = new Map<string, number>()
  all.forEach((item) => occurrences.set(item.account, (occurrences.get(item.account) ?? 0) + 1))
  occurrences.set(rootAccount, (occurrences.get(rootAccount) ?? 0) + 1)

  all.forEach((item) => {
    if (item.prefix.length !== item.width) item.error = 'prefix_required'
    else if ((occurrences.get(item.account) ?? 0) > 1) item.error = 'prefix_duplicate'
    else if (item.tier === 'master' && masterCheck) {
      item.error = CHECK_ERRORS[masterCheck.statusOf(item.account) ?? 'checking']
    }
  })

  return plan
}

export const countPaceActions = (
  banker: string,
  tiers: Tier[],
  plan: AccountPlan
): PaceActionCounts => {
  const { firstLoginTiers } = bankerRules(banker)
  const rows = tiers.flatMap((tier) => plan[tier])
  const parents = new Set(rows.map((row) => row.parentId))
  const counts: PaceActionCounts = { create: 0, login: 0, memberLogin: 0 }

  rows.forEach((row) => {
    counts.create++
    if (!firstLoginTiers.includes(row.tier) && !parents.has(row.id)) return
    if (row.tier === 'member') counts.memberLogin++
    else counts.login++
  })
  return counts
}

const toNumber = (value: string) => {
  const parsed = Number(value.trim())
  return Number.isFinite(parsed) ? parsed : 0
}

export const buildCreateAccountPayload = ({
  banker,
  level,
  option,
  auth,
  tiers,
  plan,
  params,
  paceLevel
}: {
  banker: string
  level: Level
  option: CreateOption
  auth: CreateAccountAuth
  tiers: Tier[]
  plan: AccountPlan
  params: Record<Tier, TierParams>
  paceLevel: PaceLevel
}): CreateAccountPayload => {
  const nodes = new Map<string, CreateAccountNode>()
  const accounts: CreateAccountNode[] = []
  const { firstLoginTiers } = bankerRules(banker)

  tiers
    .flatMap((tier) => plan[tier])
    .forEach((item) => {
      const parentNode = nodes.get(item.parentId)
      const node: CreateAccountNode = {
        id: uuidv4(),
        planId: item.id,
        parentId: parentNode?.id ?? null,
        tier: item.tier,
        label: item.label,
        parent: item.parent,
        account: item.account,
        loginName: item.loginName,
        password: item.password,
        firstLoginPassword: firstLoginTiers.includes(item.tier) ? FIRST_LOGIN_PASSWORD : null,
        code: item.code,
        points: toNumber(params[item.tier].points),
        children: []
      }
      nodes.set(item.id, node)
      if (parentNode) parentNode.children.push(node)
      else accounts.push(node)
    })

  return {
    banker,
    level,
    option,
    auth: {
      accountName: auth.accountName.trim(),
      loginName: auth.loginName.trim(),
      password: auth.password,
      securityCode: auth.securityCode
    },
    tiers,
    summary: { master: plan.master.length, agent: plan.agent.length, member: plan.member.length },
    paceLevel,
    accounts
  }
}

const pruneForResume = (
  nodes: CreateAccountNode[],
  statuses: Record<string, AccountStatus>
): CreateAccountNode[] =>
  nodes.flatMap((node) => {
    const status = statuses[node.planId]
    if (status === 'stopped') return [node]
    if (status !== 'success') return []
    const children = pruneForResume(node.children, statuses)
    if (!children.length) return []
    return [{ ...node, existing: true, firstLoginPassword: null, children }]
  })

export const buildResumePayload = (
  payload: CreateAccountPayload,
  statuses: Record<string, AccountStatus>
): CreateAccountPayload => {
  const accounts = pruneForResume(payload.accounts, statuses)
  const all = (nodes: CreateAccountNode[]): CreateAccountNode[] =>
    nodes.flatMap((node) => [node, ...all(node.children)])
  const created = all(accounts).filter((node) => !node.existing)
  const summary = { master: 0, agent: 0, member: 0 }
  created.forEach((node) => summary[node.tier]++)
  return { ...payload, summary, accounts }
}

export const countNodePaceActions = (
  banker: string,
  nodes: CreateAccountNode[]
): PaceActionCounts => {
  const { firstLoginTiers } = bankerRules(banker)
  const counts: PaceActionCounts = { create: 0, login: 0, memberLogin: 0 }
  const walk = (node: CreateAccountNode) => {
    if (!node.existing) counts.create++
    if (node.existing || firstLoginTiers.includes(node.tier) || node.children.length) {
      if (node.tier === 'member') counts.memberLogin++
      else counts.login++
    }
    node.children.forEach(walk)
  }
  nodes.forEach(walk)
  return counts
}
