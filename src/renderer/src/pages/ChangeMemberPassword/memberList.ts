import type { ChangePasswordItem } from '@shared/changePassword'

export type MemberRowError = 'missing_old_password' | 'missing_new_password' | 'duplicate'

export interface MemberRow extends ChangePasswordItem {
  line: number
  error?: MemberRowError
}

const SEPARATOR = /[\s,;|]+/

export const parseMemberList = (
  text: string,
  currentPassword: string,
  newPassword: string
): MemberRow[] => {
  const seen = new Set<string>()

  return text.split(/\r?\n/).flatMap((raw, index) => {
    const [account = '', ownOld = '', ownNew = ''] = raw.trim().split(SEPARATOR).filter(Boolean)
    if (!account) return []

    const oldPassword = ownOld || currentPassword
    const nextPassword = ownNew || newPassword
    const key = account.toLowerCase()
    const error: MemberRowError | undefined = seen.has(key)
      ? 'duplicate'
      : !oldPassword
        ? 'missing_old_password'
        : !nextPassword
          ? 'missing_new_password'
          : undefined
    seen.add(key)

    return [
      {
        id: `${index}:${key}`,
        line: index + 1,
        account,
        oldPassword,
        newPassword: nextPassword,
        error
      }
    ]
  })
}

export const toPayloadItems = (rows: MemberRow[]): ChangePasswordItem[] =>
  rows.map(({ id, account, oldPassword, newPassword }) => ({
    id,
    account,
    oldPassword,
    newPassword
  }))
