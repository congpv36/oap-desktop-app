import type { SuperCredentialItem, SuperCredentialMode } from '@shared/superCredential'

import {
  expectSuccess,
  type HttpResponse,
  HttpSession,
  requireInput,
  type SiteResult
} from '../createAccount/http'
import { think, typing } from '../createAccount/pacing'
import { login } from '../createAccount/viva88/auth'
import { encryptText, hashSecurityCode } from '../createAccount/viva88/crypto'
import { isVerifyPage, verifySecurityCodePage } from '../createAccount/viva88/securityCode'
import { RejectedError } from './errors'

const PAGE_PATH: Record<SuperCredentialMode, string> = {
  password: '/main/Password/ChangePassword',
  code: '/main/SecurityCode/ChangeUserOwnSecurityCode'
}

const PAGE_NAME: Record<SuperCredentialMode, string> = {
  password: 'Change password page',
  code: 'Change security code page'
}

const LOGOUT_PATH = '/auth/Account/Logout2'

const pathOf = (page: HttpResponse) => new URL(page.url).pathname.toLowerCase()

const openPage = async (
  session: HttpSession,
  origin: string,
  mode: SuperCredentialMode,
  securityCode: string,
  referer: string
) => {
  const url = `${origin}${PAGE_PATH[mode]}`
  let page = await session.getPage(url, referer)
  if (isVerifyPage(page)) {
    await typing(securityCode.length)
    await verifySecurityCodePage(session, origin, page, securityCode)
    await think()
    page = await session.getPage(url, page.url)
    if (isVerifyPage(page)) throw new RejectedError('Security code was not accepted')
  }
  if (pathOf(page) !== PAGE_PATH[mode].toLowerCase()) {
    throw new Error(`${PAGE_NAME[mode]}: unexpected page ${new URL(page.url).pathname}`)
  }
  return page
}

const submit = async (
  session: HttpSession,
  origin: string,
  mode: SuperCredentialMode,
  page: HttpResponse,
  item: SuperCredentialItem
) => {
  const html = page.text
  const name = PAGE_NAME[mode]
  const hashKey = requireInput(html, 'hashkey', name)
  const token = requireInput(html, '__RequestVerificationToken', name)

  const data: Record<string, string> =
    mode === 'password'
      ? {
          currentPassword: encryptText(item.password, hashKey),
          newPassword: encryptText(item.newValue, hashKey)
        }
      : {
          oldSecurityCode: hashSecurityCode(
            item.securityCode,
            requireInput(html, 'security-salt', name),
            requireInput(html, 'securitycode-token', name)
          ),
          securityCode: encryptText(item.newValue, hashKey)
        }

  await typing(
    mode === 'password'
      ? item.password.length + item.newValue.length * 2
      : item.securityCode.length + item.newValue.length * 2
  )
  const result = await session.postAjax<SiteResult>(
    `${origin}${PAGE_PATH[mode]}`,
    data,
    token,
    page.url
  )
  try {
    expectSuccess(result, mode === 'password' ? 'Change password' : 'Change security code')
  } catch (error) {
    throw new RejectedError(error instanceof Error ? error.message : String(error))
  }
}

export const changeViva88SuperCredential = async (
  mode: SuperCredentialMode,
  item: SuperCredentialItem
) => {
  const session = new HttpSession()
  const { origin, landing } = await login(session, item.loginName, item.password)
  await think()
  const page = await openPage(session, origin, mode, item.securityCode, landing.url)
  await think()
  await submit(session, origin, mode, page, item)
  console.log(`[SuperCredential:VIVA88] ${item.loginName}: ${mode} changed`)

  await think()
  await session.getPage(`${origin}${LOGOUT_PATH}`, page.url).catch((error) => {
    console.log(`[SuperCredential:VIVA88] ${item.loginName}: logout failed`, String(error))
  })
}
