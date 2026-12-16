import type { CreateAccountAuth, CreateAccountCredentials } from '@shared/createAccount'

import { HttpSession } from '../http'
import { isSessionAlive, type LoggedInSession, login } from './auth'
import { fetchCustomerSetting, openCreatePage, ROLE_ID } from './customer'
import { ensureSecurityCodeVerified } from './securityCode'

export interface SuperSession {
  session: HttpSession
  origin: string
  upline: string
  custId: number
  prefixWidth: number
  suggestedPrefix: string
}

export const loginSuper = async (auth: CreateAccountCredentials): Promise<SuperSession> => {
  const session = new HttpSession()
  const { origin } = await login(session, auth.loginName, auth.password)
  await ensureSecurityCodeVerified(session, origin, auth.securityCode, ROLE_ID.super)

  const page = await openCreatePage(session, origin, ROLE_ID.super)
  const setting = await fetchCustomerSetting(session, origin, page)
  const upline = setting.generalInfo.uplineUserName.toUpperCase()

  return {
    session,
    origin,
    upline,
    custId: page.params.uplineId,
    prefixWidth: page.params.suggestUsername.length,
    suggestedPrefix: page.params.suggestUsername.toUpperCase()
  }
}

export const readSuggestedPrefix = async ({ session, origin }: LoggedInSession) => {
  const page = await openCreatePage(session, origin, ROLE_ID.super)
  return page.params.suggestUsername.toUpperCase()
}

export const ensureSuperSession = async (
  auth: CreateAccountAuth,
  current?: LoggedInSession
): Promise<LoggedInSession> => {
  if (current) {
    if (await isSessionAlive(current)) return current
    console.log('[CreateAccount:VIVA88] Super session expired, logging in again')
  }

  const fresh = await loginSuper(auth)
  return { session: fresh.session, origin: fresh.origin }
}
