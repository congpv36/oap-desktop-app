import { randomUUID } from 'node:crypto'

import {
  buildAccountPlan,
  buildCreateAccountPayload,
  newPlanSeed,
  parseCount
} from '@shared/accountPlan'
import {
  allPrefixes,
  type CreateAccountNode,
  type CreateAccountResult,
  type PrefixCheckStatus
} from '@shared/createAccount'
import {
  batchAccountId,
  type BatchSuper,
  type BatchSuperStatus,
  type CreateAccountBatchPayload
} from '@shared/createAccountBatch'

import { pace } from './pacing'
import { runBanker } from './runner'
import { isStopRequested } from './stop'
import { type BankerAdapter, superAdapter, type SuperSession } from './superSession'
import type { ReportBatchSuper, ReportStatus } from './types'

const MAX_PREFIX_CHECKS = 300

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const findMasterPrefixes = async (
  adapter: BankerAdapter,
  login: SuperSession,
  count: number
): Promise<Map<string, PrefixCheckStatus>> => {
  const checks = new Map<string, PrefixCheckStatus>()
  const ordered = allPrefixes(login.prefixWidth)
  const start = Math.max(ordered.indexOf(login.suggestedPrefix), 0)
  const candidates = [...ordered.slice(start), ...ordered.slice(0, start)]
  let found = 0
  let attempts = 0

  for (const prefix of candidates) {
    if (found >= count || attempts >= MAX_PREFIX_CHECKS || isStopRequested()) break
    const account = `${login.upline}${prefix}`
    attempts++
    try {
      const available = await adapter.isAccountAvailable(login.session, login.origin, account)
      checks.set(account, available ? 'available' : 'taken')
      if (available) found++
    } catch (error) {
      console.log(`[CreateAccount:Batch] Check ${account} failed: ${errorText(error)}`)
      checks.set(account, 'taken')
    }
  }
  return checks
}

const relabel = (superId: string, nodes: CreateAccountNode[]): CreateAccountNode[] =>
  nodes.map((node) => ({
    ...node,
    planId: batchAccountId(superId, node.planId),
    children: relabel(superId, node.children)
  }))

const runSuper = async (
  item: BatchSuper,
  index: number,
  payload: CreateAccountBatchPayload,
  adapter: BankerAdapter,
  report: ReportStatus,
  reportSuper: ReportBatchSuper
): Promise<BatchSuperStatus> => {
  const superId = item.id
  const finish = (status: BatchSuperStatus, message?: string) => {
    reportSuper({ superId, status, message })
    return status
  }

  if (index > 0) await pace('login', item.loginName, true)
  if (isStopRequested()) return finish('stopped')

  reportSuper({ superId, status: 'logging_in' })
  let password: string | undefined
  let login: SuperSession
  try {
    login = await adapter.login(item, (next) => {
      password = next
      console.log(`[CreateAccount:Batch] ${item.loginName} password was changed by the site`)
    })
  } catch (error) {
    const message = errorText(error)
    console.log(`[CreateAccount:Batch] ${item.loginName} login failed: ${message}`)
    reportSuper({ superId, status: 'failed', message, password })
    return 'failed'
  }

  console.log(`[CreateAccount:Batch] Super ${login.upline} logged in (${item.loginName})`)
  reportSuper({ superId, status: 'checking_prefix', upline: login.upline, password })

  const masterCount = payload.tiers.includes('master')
    ? parseCount(payload.params.master.members, 'master')
    : 0
  const checks = await findMasterPrefixes(adapter, login, masterCount)
  if (isStopRequested()) return finish('stopped')

  const plan = buildAccountPlan({
    banker: payload.banker,
    rootAccount: login.upline,
    tiers: payload.tiers,
    params: payload.params,
    prefixes: {},
    masterCheck: {
      width: login.prefixWidth,
      suggested: login.suggestedPrefix,
      statusOf: (account) => checks.get(account)
    },
    seed: newPlanSeed()
  })
  const rows = payload.tiers.flatMap((tier) => plan[tier])
  if (!rows.length) return finish('failed', 'No accounts to create')

  const free = [...checks.values()].filter((status) => status === 'available').length
  if (rows.some((row) => row.error)) {
    return finish('failed', `Only ${free}/${masterCount} free master accounts found`)
  }

  const single = buildCreateAccountPayload({
    banker: payload.banker,
    level: payload.level,
    option: 'from_parent',
    auth: {
      accountName: login.upline,
      loginName: item.loginName,
      password: password ?? item.password,
      securityCode: item.securityCode
    },
    tiers: payload.tiers,
    plan,
    params: payload.params,
    paceLevel: payload.paceLevel,
    newId: randomUUID
  })

  reportSuper({
    superId,
    status: 'processing',
    upline: login.upline,
    password,
    rows: rows.map((row) => ({
      id: batchAccountId(superId, row.id),
      tier: row.tier,
      label: row.label,
      parent: row.parent,
      account: row.account,
      loginName: row.loginName,
      password: row.password,
      code: row.code
    }))
  })

  try {
    const result: CreateAccountResult = await runBanker(
      { ...single, accounts: relabel(superId, single.accounts) },
      report,
      { origin: login.origin, cookies: login.session.exportCookies() }
    )
    if (result.stopped) return finish('stopped', result.message)
    if (result.success) return finish('success')
    return finish('failed', result.message)
  } catch (error) {
    return finish('failed', errorText(error))
  }
}

export const runBatch = async (
  payload: CreateAccountBatchPayload,
  report: ReportStatus,
  reportSuper: ReportBatchSuper
): Promise<CreateAccountResult> => {
  const adapter = superAdapter(payload.banker)
  if (!adapter) return { success: false, message: `Banker ${payload.banker} is not supported` }
  if (payload.level !== 'super') {
    return { success: false, message: `Level ${payload.level} is not supported yet` }
  }

  const results: BatchSuperStatus[] = []
  for (const [index, item] of payload.supers.entries()) {
    if (isStopRequested()) {
      reportSuper({ superId: item.id, status: 'stopped' })
      results.push('stopped')
      continue
    }
    results.push(await runSuper(item, index, payload, adapter, report, reportSuper))
  }

  const count = (status: BatchSuperStatus) => results.filter((value) => value === status).length
  const total = payload.supers.length
  const success = count('success')
  const failed = count('failed')
  const stopped = count('stopped')

  if (stopped) {
    return {
      success: false,
      stopped: true,
      message: `Stopped by user: ${success}/${total} supers done, ${stopped} stopped${failed ? `, ${failed} with errors` : ''}`
    }
  }
  if (failed) {
    return { success: false, message: `${failed}/${total} supers had errors` }
  }
  return { success: true, message: `${success}/${total} supers done` }
}
