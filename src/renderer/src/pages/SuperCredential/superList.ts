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

const COLUMNS = 3

const LINE_BREAK = /\r?\n/

const splitLine = (line: string) => {
  const cells = line.split('\t').map((cell) => cell.trim())
  if (cells.length >= COLUMNS && !cells.some((cell) => /\s/.test(cell))) return cells
  const words = line.split(/\s+/).filter((word) => word && word !== '|')
  return words.length === 1 ? words[0].split('|') : words
}

export const trimNewValues = (supersText: string, newValuesText: string) => {
  const limit = supersText.trimEnd().split(LINE_BREAK).length
  return supersText.trim() ? newValuesText.split(LINE_BREAK).slice(0, limit).join('\n') : ''
}

export const splitLegacyList = (text: string) => {
  const lines = text.split(LINE_BREAK).map((line) => splitLine(line.trim()))
  return {
    supers: lines.map((cells) => cells.slice(0, COLUMNS).join('\t')).join('\n'),
    newValues: lines.map((cells) => cells[COLUMNS] ?? '').join('\n')
  }
}

export const parseSuperList = (text: string, newValuesText: string): SuperRow[] => {
  const newValues = newValuesText.split(LINE_BREAK)
  const seen = new Set<string>()
  let count = 0

  return text.split(LINE_BREAK).flatMap((raw, index) => {
    const [loginName = '', password = '', securityCode = '', ...extra] = splitLine(raw.trim())
    if (!loginName) return []
    const newValue = (newValues[index] ?? '').trim()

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
