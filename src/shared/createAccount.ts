import type { BankerPacing, PaceLevel } from './pacing'

export type Level = 'super' | 'master' | 'agent'
export type Tier = 'master' | 'agent' | 'member'
export type CreateOption = 'from_parent'

export const FIRST_LOGIN_PASSWORD = '123456##Q'
export const FIRST_LOGIN_TIERS: Tier[] = ['master', 'agent']

export interface BankerRules {
  prefixWidth: Record<Tier, number>
  firstLoginTiers: Tier[]
  nicknameLogin: boolean
  pacing: BankerPacing
}

const BASE_GAP: BankerPacing['gap'] = {
  create: [4_000, 9_000],
  login: [6_000, 12_000],
  memberLogin: [5_000, 10_000]
}

const VIVA88_RULES: BankerRules = {
  prefixWidth: { master: 2, agent: 2, member: 3 },
  firstLoginTiers: FIRST_LOGIN_TIERS,
  nicknameLogin: true,
  pacing: {
    gap: BASE_GAP,
    think: [800, 2_500],
    thinks: { create: 1, login: 4, memberLogin: 2 },
    work: { create: 2_500, login: 3_500, memberLogin: 3_000 },
    breakEvery: 15,
    breakGap: [20_000, 40_000]
  }
}

export const BANKER_RULES: Record<string, BankerRules> = {
  VIVA88: VIVA88_RULES,
  '3IN1BET': {
    prefixWidth: { master: 2, agent: 3, member: 3 },
    firstLoginTiers: ['master', 'agent', 'member'],
    nicknameLogin: false,
    pacing: {
      gap: BASE_GAP,
      think: [800, 2_500],
      thinks: { create: 1, login: 3, memberLogin: 2 },
      work: { create: 2_000, login: 4_000, memberLogin: 3_000 },
      breakEvery: 15,
      breakGap: [20_000, 40_000]
    }
  }
}

export const bankerRules = (banker: string) => BANKER_RULES[banker] ?? VIVA88_RULES

export const CREATE_ACCOUNT_CHANNEL = {
  login: 'CreateAccount:Login',
  logout: 'CreateAccount:Logout',
  checkPrefix: 'CreateAccount:CheckPrefix',
  refresh: 'CreateAccount:Refresh',
  start: 'CreateAccount:Start',
  stop: 'CreateAccount:Stop',
  status: 'CreateAccount:Status'
} as const

export const PREFIX_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export const allPrefixes = (width: number): string[] =>
  width <= 0
    ? ['']
    : allPrefixes(width - 1).flatMap((head) => [...PREFIX_CHARS].map((char) => `${head}${char}`))

export type CreateAccountStatus = 'pending' | 'processing' | 'success' | 'failed' | 'stopped'

export interface CreateAccountStatusEvent {
  planId: string
  status: CreateAccountStatus
  message?: string
}

export interface CreateAccountCredentials {
  loginName: string
  password: string
  securityCode: string
}

export interface CreateAccountAuth extends CreateAccountCredentials {
  accountName: string
}

export type LoginErrorField = keyof CreateAccountCredentials

export interface CreateAccountLoginRequest {
  banker: string
  level: Level
  auth: CreateAccountCredentials
}

export interface CreateAccountLoginResult {
  success: boolean
  message?: string
  field?: LoginErrorField
  prefixWidth?: number
  suggestedPrefix?: string
  password?: string
  accountName?: string
}

export type PrefixCheckStatus = 'checking' | 'available' | 'taken' | 'error'

export interface CheckPrefixResult {
  status: Exclude<PrefixCheckStatus, 'checking'>
  message?: string
}

export interface SessionCookie {
  name: string
  value: string
  domain: string
}

export interface SiteSession {
  origin: string
  cookies: SessionCookie[]
}

export interface CreateAccountNode {
  id: string
  planId: string
  parentId: string | null
  tier: Tier
  label: string
  parent: string
  account: string
  loginName: string
  password: string
  firstLoginPassword: string | null
  code: string
  points: number
  existing?: boolean
  children: CreateAccountNode[]
}

export interface CreateAccountPayload {
  banker: string
  level: Level
  option: CreateOption
  auth: CreateAccountAuth
  tiers: Tier[]
  summary: Record<Tier, number>
  paceLevel: PaceLevel
  accounts: CreateAccountNode[]
}

export interface CreateAccountResult {
  success: boolean
  stopped?: boolean
  message?: string
}
