import { FieldError } from '../errors'
import {
  expectSuccess,
  type HttpResponse,
  HttpSession,
  requireInput,
  type SiteResult
} from '../http'
import { hashSecurityCode } from './crypto'

const GUARDED_PAGE = '/settings/CopyAccount?lv='
const VERIFY_PATH = '/main/SecurityCode/VerifySecurityCode'

export const isVerifyPage = (page: HttpResponse) =>
  new URL(page.url).pathname.toLowerCase() === VERIFY_PATH.toLowerCase()

export const ensureSecurityCodeVerified = async (
  session: HttpSession,
  origin: string,
  securityCode: string,
  roleId: number
) => {
  const page = await session.getPage(`${origin}${GUARDED_PAGE}${roleId}`, `${origin}/main/`)
  if (!isVerifyPage(page)) return
  await verifySecurityCodePage(session, origin, page, securityCode)
}

export const verifySecurityCodePage = async (
  session: HttpSession,
  origin: string,
  page: HttpResponse,
  securityCode: string
) => {
  const html = page.text
  const hashed = hashSecurityCode(
    securityCode,
    requireInput(html, 'security-salt', 'Security code page'),
    requireInput(html, 'securitycode-token', 'Security code page')
  )
  const result = await session.postAjax<SiteResult>(
    `${origin}${VERIFY_PATH}`,
    { securityCode: hashed },
    requireInput(html, '__RequestVerificationToken', 'Security code page'),
    page.url
  )
  try {
    expectSuccess(result, 'Verify security code')
  } catch (error) {
    throw new FieldError('securityCode', error instanceof Error ? error.message : String(error))
  }
  console.log('[CreateAccount:VIVA88] Security code verified')
}
