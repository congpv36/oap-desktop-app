import { MAX_CREDENTIAL_SUPERS, type SuperCredentialItem } from '@shared/superCredential'

export type SuperRowError =
  | 'missing_password'
  | 'missing_security_code'
  | 'extra_columns'
  | 'duplicate'
  | 'over_limit'

export interface SuperRow extends SuperCredentialItem {
  error?: SuperRowError
}

const COLUMNS = 4

const splitLine = (line: string) => {
  const cells = line.split('\t').map((cell) => cell.trim())
  if (cells.length >= COLUMNS && !cells.some((cell) => /\s/.test(cell))) return cells
  const words = line.split(/\s+/).filter((word) => word && word !== '|')
  return words.length === 1 ? words[0].split('|') : words
}

export const parseSuperList = (text: string): SuperRow[] => {
  const seen = new Set<string>()
  let count = 0

  return text.split(/\r?\n/).flatMap((raw, index) => {
    const [loginName = '', password = '', securityCode = '', newValue = '', ...extra] = splitLine(
      raw.trim()
    )
    if (!loginName) return []

    count++
    const key = loginName.toLowerCase()
    const error: SuperRowError | undefined =
      count > MAX_CREDENTIAL_SUPERS
        ? 'over_limit'
        : seen.has(key)
          ? 'duplicate'
          : !password
            ? 'missing_password'
            : !securityCode
              ? 'missing_security_code'
              : extra.some(Boolean)
                ? 'extra_columns'
                : undefined
    seen.add(key)

    return [{ id: `${index}:${key}`, loginName, password, securityCode, newValue, error }]
  })
}

export const toItems = (rows: SuperRow[]): SuperCredentialItem[] =>
  rows.map(({ id, loginName, password, securityCode, newValue }) => ({
    id,
    loginName,
    password,
    securityCode,
    newValue
  }))
