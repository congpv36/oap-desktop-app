import { type AbnormalSuper, MAX_ABNORMAL_SUPERS } from '@shared/abnormalBet'

export type SuperRowError =
  | 'missing_password'
  | 'missing_security_code'
  | 'duplicate'
  | 'over_limit'

export interface SuperRow extends AbnormalSuper {
  line: number
  error?: SuperRowError
}

const SEPARATOR = /[\s|]+/

export const parseSuperList = (text: string): SuperRow[] => {
  const seen = new Set<string>()
  let count = 0

  return text.split(/\r?\n/).flatMap((raw, index) => {
    const [loginName = '', password = '', securityCode = ''] = raw
      .trim()
      .split(SEPARATOR)
      .filter(Boolean)
    if (!loginName) return []

    count++
    const key = loginName.toLowerCase()
    const error: SuperRowError | undefined =
      count > MAX_ABNORMAL_SUPERS
        ? 'over_limit'
        : seen.has(key)
          ? 'duplicate'
          : !password
            ? 'missing_password'
            : !securityCode
              ? 'missing_security_code'
              : undefined
    seen.add(key)

    return [{ id: `${index}:${key}`, line: index + 1, loginName, password, securityCode, error }]
  })
}

export const toPayloadSupers = (rows: SuperRow[]): AbnormalSuper[] =>
  rows.map(({ id, loginName, password, securityCode }) => ({
    id,
    loginName,
    password,
    securityCode
  }))
