import type { PaceLevel } from './pacing'

export const MAX_CREDENTIAL_SUPERS = 100

export const SUPER_CREDENTIAL_BANKERS = ['VIVA88'] as const

export type SuperCredentialBanker = (typeof SUPER_CREDENTIAL_BANKERS)[number]

export const SUPER_CREDENTIAL_CHANNEL = {
  start: 'SuperCredential:Start',
  stop: 'SuperCredential:Stop',
  status: 'SuperCredential:Status'
} as const

export const SUPER_CREDENTIAL_MODES = ['password', 'code'] as const

export type SuperCredentialMode = (typeof SUPER_CREDENTIAL_MODES)[number]

export type SuperCredentialStatus = 'pending' | 'processing' | 'changed' | 'failed' | 'stopped'

export interface SuperCredentialItem {
  id: string
  loginName: string
  password: string
  securityCode: string
  newValue: string
}

export interface SuperCredentialPayload {
  banker: SuperCredentialBanker
  mode: SuperCredentialMode
  paceLevel: PaceLevel
  items: SuperCredentialItem[]
}

export interface SuperCredentialStatusEvent {
  id: string
  status: SuperCredentialStatus
  message?: string
  retryable?: boolean
}

export interface SuperCredentialResult {
  success: boolean
  stopped?: boolean
  message?: string
}

export type NewValueError =
  | 'missing'
  | 'same'
  | 'password_length'
  | 'password_space'
  | 'password_weak'
  | 'password_username'
  | 'code_format'

const PASSWORD_GROUPS = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d\s]/]

export const checkNewPassword = (
  loginName: string,
  current: string,
  next: string
): NewValueError | null => {
  if (!next) return 'missing'
  if (/\s/.test(next)) return 'password_space'
  if (next.length < 8 || next.length > 16) return 'password_length'
  if (PASSWORD_GROUPS.filter((group) => group.test(next)).length < 3) return 'password_weak'
  if (loginName && next.toLowerCase().includes(loginName.toLowerCase())) {
    return 'password_username'
  }
  if (next === current) return 'same'
  return null
}

export const checkNewCode = (current: string, next: string): NewValueError | null => {
  if (!next) return 'missing'
  if (!/^\d{6}$/.test(next)) return 'code_format'
  if (next === current) return 'same'
  return null
}

export const checkNewValue = (
  mode: SuperCredentialMode,
  item: Pick<SuperCredentialItem, 'loginName' | 'password' | 'securityCode' | 'newValue'>
) =>
  mode === 'password'
    ? checkNewPassword(item.loginName, item.password, item.newValue)
    : checkNewCode(item.securityCode, item.newValue)
