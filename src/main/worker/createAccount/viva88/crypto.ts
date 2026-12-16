import crypto from 'crypto'

const AES_KEY_PREFIX = 'a5s8d2e9c172'

export const encryptText = (text: string, keySuffix: string) => {
  const key = Buffer.from(`${AES_KEY_PREFIX}${keySuffix}`, 'utf8')
  if (key.length !== 16) throw new Error(`Invalid encryption key length (${key.length})`)
  const cipher = crypto.createCipheriv('aes-128-cbc', key, key)
  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('base64')
}

export const hashSecurityCode = (code: string, salt: string, token: string) => {
  const salted = crypto.createHash('sha1').update(`${code}${salt}`, 'utf8').digest('hex')
  return crypto.createHash('sha256').update(`${salted}${token}`, 'utf8').digest('hex')
}
