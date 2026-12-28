import type { Level } from './createAccount'
import type { PaceLevel, PaceRange } from './pacing'

export const WITHDRAW_CLOSE_BANKERS = ['VIVA88', '3IN1BET']

export const MAX_WITHDRAW_SUPERS = 100

export const WITHDRAW_CLOSE_CHANNEL = {
  start: 'WithdrawClose:Start',
  stop: 'WithdrawClose:Stop',
  status: 'WithdrawClose:Status',
  superStatus: 'WithdrawClose:SuperStatus'
} as const

export interface WithdrawCloseSuper {
  id: string
  loginName: string
  password: string
  securityCode: string
}

export const superPrefix = (loginName: string) =>
  loginName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]*sub\d*$/, '')

export const prefixScore = (master: string, prefix: string) => {
  const name = master.trim().toLowerCase()
  return prefix && name.length > prefix.length && name.startsWith(prefix) ? prefix.length : 0
}

export const expectedSuper = <T extends { loginName: string }>(master: string, supers: T[]) =>
  supers.reduce<{ superItem: T | null; score: number }>(
    (best, superItem) => {
      const score = prefixScore(master, superPrefix(superItem.loginName))
      return score > best.score ? { superItem, score } : best
    },
    { superItem: null, score: 0 }
  ).superItem

export type SuperLoginState = 'logging_in' | 'ready' | 'failed'

export interface WithdrawCloseSuperEvent {
  id: string
  state: SuperLoginState
  accountName?: string
  message?: string
}

export type WithdrawCloseStatus =
  | 'pending'
  | 'processing'
  | 'success'
  | 'failed'
  | 'not_found'
  | 'already_closed'
  | 'stopped'

export type DownlineRole = 'master' | 'agent' | 'member'

export type DownlineResult = 'pending' | 'withdrawn' | 'zero' | 'failed'

export interface DownlineLog {
  account: string
  role: DownlineRole
  parent: string
  credit: number
  result: DownlineResult
  message?: string
}

export interface MasterLog {
  closed: boolean
  accounts: DownlineLog[]
}

export interface WithdrawCloseItem {
  id: string
  master: string
  superId?: string
  closedByRun?: boolean
}

export interface WithdrawClosePayload {
  banker: string
  level: Level
  paceLevel: PaceLevel
  supers: WithdrawCloseSuper[]
  items: WithdrawCloseItem[]
}

export interface WithdrawCloseStatusEvent {
  id: string
  status: WithdrawCloseStatus
  message?: string
  log?: MasterLog
  retryable?: boolean
  superId?: string
}

export interface WithdrawCloseResult {
  success: boolean
  message?: string
  stopped?: boolean
}

export const WITHDRAW_CLOSE_GAP = {
  action: [600, 1_500],
  read: [300, 800],
  master: [2_000, 4_000]
} as const satisfies Record<string, PaceRange>

const REQUEST_TIME = { find: 1_500, close: 1_500, list: 700, withdraw: 1_200 }

export const ESTIMATE_SHAPE = { agents: 3, members: 6 }

const average = ([low, high]: PaceRange) => (low + high) / 2

export const estimateWithdrawClose = (
  masters: number,
  unmatched: number,
  supers: number,
  scale: number
) => {
  if (!masters) return 0
  const missedLookups = (unmatched * Math.max(supers - 1, 0)) / 2
  const { agents, members } = ESTIMATE_SHAPE
  const accounts = 1 + agents + members
  const perMaster =
    REQUEST_TIME.find +
    REQUEST_TIME.close +
    average(WITHDRAW_CLOSE_GAP.action) * scale +
    REQUEST_TIME.list * (1 + agents) +
    average(WITHDRAW_CLOSE_GAP.read) * scale * agents +
    (REQUEST_TIME.withdraw + average(WITHDRAW_CLOSE_GAP.action) * scale) * accounts
  return Math.round(
    perMaster * masters +
      average(WITHDRAW_CLOSE_GAP.master) * scale * (masters - 1) +
      (REQUEST_TIME.find + average(WITHDRAW_CLOSE_GAP.read) * scale) * missedLookups
  )
}
