import type {
  CreateAccountNode,
  CreateAccountPayload,
  CreateAccountResult,
  SiteSession
} from '@shared/createAccount'

import { HttpSession } from '../http'
import { pace } from '../pacing'
import { isStopRequested, reportStopped } from '../stop'
import type { ReportStatus } from '../types'
import { createAccount } from './account'
import { type AgentSession, loginAgent } from './auth'
import { setupMemberFirstLogin } from './member'
import { ensureSuperSession } from './superLogin'

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const collectDescendants = (nodes: CreateAccountNode[]): CreateAccountNode[] =>
  nodes.flatMap((node) => [node, ...collectDescendants(node.children)])

interface RunContext {
  report: ReportStatus
  failures: string[]
  total: number
  stopped: number
}

const fail = (node: CreateAccountNode, error: unknown, context: RunContext) => {
  const message = errorText(error)
  console.log(`[CreateAccount:3IN1BET] ${node.account} failed: ${message}`)
  context.failures.push(`${node.account}: ${message}`)
  if (!node.existing) context.report({ planId: node.planId, status: 'failed', message })

  const descendants = collectDescendants(node.children)
  const skipped = node.existing
    ? `Upline ${node.account} login failed: ${message}`
    : `Upline ${node.account} was not set up`
  descendants.forEach((child) =>
    context.report({ planId: child.planId, status: 'failed', message: skipped })
  )
  if (descendants.length) {
    context.failures.push(`${descendants.length} under ${node.account} skipped`)
  }
}

const needsLogin = (node: CreateAccountNode) => !!node.firstLoginPassword || !!node.children.length

const setupFirstLogin = async (node: CreateAccountNode): Promise<AgentSession | null> => {
  if (node.tier === 'member') {
    await setupMemberFirstLogin(node)
    return null
  }

  const username = node.account.toLowerCase()
  const session = new HttpSession()
  const result = node.firstLoginPassword
    ? await loginAgent(session, username, node.firstLoginPassword, {
        firstLogin: { newPassword: node.password, securityCode: node.code }
      })
    : await loginAgent(session, username, node.password, { securityCode: node.code })
  return { session: result.session, origin: result.origin }
}

const createLevel = async (
  upline: AgentSession,
  nodes: CreateAccountNode[],
  context: RunContext
) => {
  const created: CreateAccountNode[] = []
  for (const node of nodes) {
    if (node.existing) {
      created.push(node)
      continue
    }
    if (isStopRequested()) {
      context.stopped += reportStopped(node, context.report)
      continue
    }
    context.report({ planId: node.planId, status: 'processing' })
    try {
      await pace('create', node.account)
      if (isStopRequested()) {
        context.stopped += reportStopped(node, context.report)
        continue
      }
      context.total++
      await createAccount(upline, node)
      created.push(node)
      if (!needsLogin(node)) context.report({ planId: node.planId, status: 'success' })
    } catch (error) {
      fail(node, error, context)
    }
  }

  for (const node of created.filter(needsLogin)) {
    if (node.existing && isStopRequested()) {
      node.children.forEach((child) => (context.stopped += reportStopped(child, context.report)))
      continue
    }
    let session: AgentSession | null
    try {
      await pace(node.tier === 'member' ? 'memberLogin' : 'login', node.account)
      session = await setupFirstLogin(node)
      if (!node.existing) context.report({ planId: node.planId, status: 'success' })
    } catch (error) {
      fail(node, error, context)
      continue
    }
    if (session && node.children.length) await createLevel(session, node.children, context)
  }
}

export const run3In1Bet = async (
  payload: CreateAccountPayload,
  report: ReportStatus,
  siteSession?: SiteSession
): Promise<CreateAccountResult> => {
  if (payload.level !== 'super') {
    return { success: false, message: `Level ${payload.level} is not supported yet` }
  }

  const masters = payload.accounts.filter((node) => node.tier === 'master')
  if (!masters.length) return { success: false, message: 'No master accounts to create' }

  let superSession: AgentSession
  try {
    superSession = await ensureSuperSession(
      payload.auth,
      siteSession
        ? { session: HttpSession.fromCookies(siteSession.cookies), origin: siteSession.origin }
        : undefined
    )
  } catch (error) {
    const message = errorText(error)
    collectDescendants(masters)
      .filter((node) => !node.existing)
      .forEach((node) => report({ planId: node.planId, status: 'failed', message }))
    return { success: false, message }
  }

  const context: RunContext = { report, failures: [], total: 0, stopped: 0 }
  await createLevel(superSession, masters, context)

  if (context.stopped) {
    const stopped = `Stopped by user, ${context.stopped} accounts not created`
    return {
      success: false,
      stopped: true,
      message: context.failures.length ? `${stopped} (${context.failures.join('; ')})` : stopped
    }
  }
  if (!context.failures.length) return { success: true }
  return {
    success: false,
    message: `Some of ${context.total} accounts failed (${context.failures.join('; ')})`
  }
}
