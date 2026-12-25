import type { PaceLevel } from './pacing'

export const MAX_CREDENTIAL_SUPERS = 100

export const SUPER_CREDENTIAL_BANKERS = ['VIVA88', '3IN1BET'] as const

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
  | 'password_weak_all'
  | 'password_username'
  | 'code_format'
  | 'code_repeat'
  | 'code_run'

interface CredentialRules {
  passwordGroups: number
  passwordNoUsername: boolean
  codeNoRepeat: boolean
  codeNoRun: boolean
}

const CREDENTIAL_RULES: Record<SuperCredentialBanker, CredentialRules> = {
  VIVA88: { passwordGroups: 3, passwordNoUsername: true, codeNoRepeat: false, codeNoRun: false },
  '3IN1BET': { passwordGroups: 4, passwordNoUsername: false, codeNoRepeat: true, codeNoRun: true }
}

const PASSWORD_GROUPS = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d\s]/]

const isRun = (code: string) => {
  const steps = code
    .split('')
    .slice(1)
    .map((digit, index) => Number(digit) - Number(code[index]))
  return steps.every((step) => step === 1) || steps.every((step) => step === -1)
}

export const checkNewPassword = (
  banker: SuperCredentialBanker,
  loginName: string,
  current: string,
  next: string
): NewValueError | null => {
  const rules = CREDENTIAL_RULES[banker]
  if (!next) return 'missing'
  if (/\s/.test(next)) return 'password_space'
  if (next.length < 8 || next.length > 16) return 'password_length'
  if (PASSWORD_GROUPS.filter((group) => group.test(next)).length < rules.passwordGroups) {
    return rules.passwordGroups === PASSWORD_GROUPS.length ? 'password_weak_all' : 'password_weak'
  }
  if (rules.passwordNoUsername && next.toLowerCase().includes(loginName.toLowerCase())) {
    return 'password_username'
  }
  if (next === current) return 'same'
  return null
}

export const checkNewCode = (
  banker: SuperCredentialBanker,
  current: string,
  next: string
): NewValueError | null => {
  const rules = CREDENTIAL_RULES[banker]
  if (!next) return 'missing'
  if (!/^\d{6}$/.test(next)) return 'code_format'
  if (rules.codeNoRepeat && /^(\d)\1{5}$/.test(next)) return 'code_repeat'
  if (rules.codeNoRun && isRun(next)) return 'code_run'
  if (next === current) return 'same'
  return null
}

export const checkNewValue = (
  banker: SuperCredentialBanker,
  mode: SuperCredentialMode,
  item: Pick<SuperCredentialItem, 'loginName' | 'password' | 'securityCode' | 'newValue'>
) =>
  mode === 'password'
    ? checkNewPassword(banker, item.loginName, item.password, item.newValue)
    : checkNewCode(banker, item.securityCode, item.newValue)
