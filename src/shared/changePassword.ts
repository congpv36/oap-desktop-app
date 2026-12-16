import type { PaceLevel } from './pacing'

export const CHANGE_PASSWORD_BANKERS = ['3IN1BET'] as const

export type ChangePasswordBanker = (typeof CHANGE_PASSWORD_BANKERS)[number]

export const CHANGE_PASSWORD_CHANNEL = {
  start: 'ChangePassword:Start',
  stop: 'ChangePassword:Stop',
  status: 'ChangePassword:Status'
} as const

export type ChangePasswordStatus =
  | 'pending'
  | 'processing'
  | 'changed'
  | 'already_new'
  | 'unchanged'
  | 'failed'
  | 'stopped'

export interface ChangePasswordItem {
  id: string
  account: string
  oldPassword: string
  newPassword: string
}

export interface ChangePasswordPayload {
  banker: ChangePasswordBanker
  paceLevel: PaceLevel
  items: ChangePasswordItem[]
}

export interface ChangePasswordStatusEvent {
  id: string
  status: ChangePasswordStatus
  message?: string
  retryable?: boolean
}

export interface ChangePasswordResult {
  success: boolean
  stopped?: boolean
  message?: string
}
