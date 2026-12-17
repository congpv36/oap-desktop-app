import type {
  CheckPrefixResult,
  CreateAccountAuth,
  CreateAccountCredentials,
  CreateAccountLoginRequest,
  CreateAccountLoginResult,
  CreateAccountPayload,
  SiteSession
} from '@shared/createAccount'

import { FieldError } from './errors'
import type { HttpSession } from './http'
import * as threeInOneAccount from './threeInOne/account'
import * as threeInOneAuth from './threeInOne/auth'
import * as threeInOneSuper from './threeInOne/superLogin'
import * as vivaAuth from './viva88/auth'
import * as vivaCustomer from './viva88/customer'
import * as vivaSuper from './viva88/superLogin'

export interface SuperSession {
  session: HttpSession
  origin: string
  upline: string
  prefixWidth: number
  suggestedPrefix: string
}

interface SiteHandle {
  session: HttpSession
  origin: string
}

export interface BankerAdapter {
  login: (
    auth: CreateAccountCredentials,
    onPasswordChange: (password: string) => void
  ) => Promise<SuperSession>
  isAlive: (handle: SiteHandle) => Promise<boolean>
  readSuggestedPrefix: (handle: SiteHandle) => Promise<string>
  isAccountAvailable: (session: HttpSession, origin: string, account: string) => Promise<boolean>
}

const ADAPTERS: Record<string, BankerAdapter> = {
  VIVA88: {
    login: (auth) => vivaSuper.loginSuper(auth),
    isAlive: vivaAuth.isSessionAlive,
    readSuggestedPrefix: vivaSuper.readSuggestedPrefix,
    isAccountAvailable: vivaCustomer.isAccountAvailable
  },
  '3IN1BET': {
    login: threeInOneSuper.loginSuper,
    isAlive: threeInOneAuth.isSessionAlive,
    readSuggestedPrefix: threeInOneSuper.readSuggestedPrefix,
    isAccountAvailable: threeInOneAccount.isAccountAvailable
  }
}

export const superAdapter = (banker: string): BankerAdapter | undefined => ADAPTERS[banker]

interface ActiveSession extends SuperSession {
  banker: string
  auth: CreateAccountAuth
}

let active: ActiveSession | null = null
let attempt = 0

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const sameAuth = (left: CreateAccountAuth, right: CreateAccountAuth) =>
  left.accountName.trim().toUpperCase() === right.accountName.trim().toUpperCase() &&
  left.loginName.trim() === right.loginName.trim() &&
  left.password === right.password &&
  left.securityCode === right.securityCode

export const logoutSuperSession = () => {
  attempt++
  active = null
}

export const loginSuperSession = async (
  request: CreateAccountLoginRequest
): Promise<CreateAccountLoginResult> => {
  logoutSuperSession()
  const current = attempt

  const adapter = ADAPTERS[request.banker]
  if (!adapter) {
    return { success: false, message: `Banker ${request.banker} is not supported` }
  }
  if (request.level !== 'super') {
    return { success: false, message: `Level ${request.level} is not supported yet` }
  }

  let password: string | undefined
  const onPasswordChange = (next: string) => {
    password = next
    console.log(`[CreateAccount] ${request.auth.loginName} password was changed by the site`)
  }

  try {
    const superSession = await adapter.login(request.auth, onPasswordChange)
    if (current !== attempt) return { success: false, message: 'Login was cancelled', password }

    active = {
      ...superSession,
      banker: request.banker,
      auth: {
        ...request.auth,
        accountName: superSession.upline,
        password: password ?? request.auth.password
      }
    }
    console.log(`[CreateAccount] Super ${superSession.upline} logged in`)
    return {
      success: true,
      prefixWidth: superSession.prefixWidth,
      suggestedPrefix: superSession.suggestedPrefix,
      password,
      accountName: superSession.upline
    }
  } catch (error) {
    const message = errorText(error)
    console.log('[CreateAccount] Super login failed:', message)
    return {
      success: false,
      message,
      field: error instanceof FieldError ? error.field : undefined,
      password
    }
  }
}

export const refreshSuperSession = async (): Promise<CreateAccountLoginResult> => {
  if (!active) return { success: false, message: 'Please login with the Super account first' }
  const current = attempt
  const adapter = ADAPTERS[active.banker]

  try {
    if (!(await adapter.isAlive(active))) {
      console.log('[CreateAccount] Super session expired, logging in again')
      let password: string | undefined
      const fresh = await adapter.login(active.auth, (next) => {
        password = next
      })
      if (current !== attempt || !active) return { success: false, message: 'Login was cancelled' }
      active = {
        ...active,
        ...fresh,
        auth: { ...active.auth, password: password ?? active.auth.password }
      }
      return {
        success: true,
        prefixWidth: fresh.prefixWidth,
        suggestedPrefix: fresh.suggestedPrefix,
        password,
        accountName: fresh.upline
      }
    }

    const suggestedPrefix = await adapter.readSuggestedPrefix(active)
    if (current !== attempt || !active) return { success: false, message: 'Login was cancelled' }
    return {
      success: true,
      prefixWidth: active.prefixWidth,
      suggestedPrefix,
      accountName: active.upline
    }
  } catch (error) {
    const message = errorText(error)
    console.log('[CreateAccount] Super refresh failed:', message)
    return { success: false, message }
  }
}

export const checkPrefix = async (account: string): Promise<CheckPrefixResult> => {
  if (!active) return { status: 'error', message: 'Please login with the Super account first' }

  const userName = account.trim().toUpperCase()
  if (
    !userName.startsWith(active.upline) ||
    userName.length !== active.upline.length + active.prefixWidth
  ) {
    return { status: 'error', message: `Invalid account ${userName}` }
  }

  try {
    const available = await ADAPTERS[active.banker].isAccountAvailable(
      active.session,
      active.origin,
      userName
    )
    return { status: available ? 'available' : 'taken' }
  } catch (error) {
    return { status: 'error', message: errorText(error) }
  }
}

export const getSiteSession = (payload: CreateAccountPayload): SiteSession | null => {
  if (!active || active.banker !== payload.banker || !sameAuth(active.auth, payload.auth)) {
    return null
  }
  return { origin: active.origin, cookies: active.session.exportCookies() }
}
