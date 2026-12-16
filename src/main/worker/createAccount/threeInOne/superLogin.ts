import type { CreateAccountAuth, CreateAccountCredentials } from '@shared/createAccount'

import { HttpSession } from '../http'
import { loadCreateData } from './account'
import { type AgentSession, isSessionAlive, loginAgent } from './auth'

export interface SuperSession extends AgentSession {
  upline: string
  prefixWidth: number
  suggestedPrefix: string
}

export const loginSuper = async (
  auth: CreateAccountCredentials,
  onPasswordChange?: (password: string) => void
): Promise<SuperSession> => {
  const session = new HttpSession()
  const result = await loginAgent(session, auth.loginName, auth.password, {
    securityCode: auth.securityCode,
    allowPasswordChange: !!onPasswordChange
  })
  if (result.password !== auth.password) onPasswordChange?.(result.password)

  const accountName = result.accountName.toUpperCase()
  const owner = accountName
    ? `Account ${accountName} (login ${auth.loginName})`
    : `Login ${auth.loginName}`
  const data = await loadCreateData(result, owner)

  return {
    session,
    origin: result.origin,
    upline: data.upline.toUpperCase(),
    prefixWidth: data.prefixWidth,
    suggestedPrefix: data.suggestedPrefix
  }
}

export const readSuggestedPrefix = async (agent: AgentSession) =>
  (await loadCreateData(agent)).suggestedPrefix

export const ensureSuperSession = async (
  auth: CreateAccountAuth,
  current?: AgentSession
): Promise<AgentSession> => {
  if (current) {
    if (await isSessionAlive(current)) return current
    console.log('[CreateAccount:3IN1BET] Super session expired, logging in again')
  }

  const fresh = await loginSuper(auth)
  return { session: fresh.session, origin: fresh.origin }
}
