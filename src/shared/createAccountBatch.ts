import type { TierParams } from './accountPlan'
import type { CreateAccountCredentials, Level, Tier } from './createAccount'
import type { PaceLevel } from './pacing'

export const MAX_BATCH_SUPERS = 100

export const CREATE_ACCOUNT_BATCH_CHANNEL = {
  start: 'CreateAccount:BatchStart',
  super: 'CreateAccount:BatchSuper'
} as const

export interface BatchSuper extends CreateAccountCredentials {
  id: string
}

export interface CreateAccountBatchPayload {
  banker: string
  level: Level
  tiers: Tier[]
  params: Record<Tier, TierParams>
  paceLevel: PaceLevel
  supers: BatchSuper[]
}

export type BatchSuperStatus =
  | 'pending'
  | 'logging_in'
  | 'checking_prefix'
  | 'processing'
  | 'success'
  | 'failed'
  | 'stopped'

export const BATCH_ACTIVE_STATUSES: BatchSuperStatus[] = [
  'logging_in',
  'checking_prefix',
  'processing'
]

export interface BatchAccountRow {
  id: string
  tier: Tier
  label: string
  parent: string
  account: string
  loginName: string
  password: string
  code: string
}

export interface BatchSuperEvent {
  superId: string
  status: BatchSuperStatus
  upline?: string
  password?: string
  message?: string
  rows?: BatchAccountRow[]
}

export const batchAccountId = (superId: string, planId: string) => `${superId}|${planId}`
