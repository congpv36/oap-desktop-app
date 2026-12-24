import type { SuperCredentialItem, SuperCredentialMode } from '@shared/superCredential'

import { decodeHtml, type HttpResponse, HttpSession, readInput } from '../createAccount/http'
import { think, typing } from '../createAccount/pacing'
import { loginAgent, readPageMessage } from '../createAccount/threeInOne/auth'
import { RejectedError } from './errors'

const PAGE_PATH: Record<SuperCredentialMode, string> = {
  password: 'Admin/General/ChangePassword.aspx',
  code: 'Admin/General/ChangeSecPassword.aspx'
}

const PAGE_NAME: Record<SuperCredentialMode, string> = {
  password: 'Change password page',
  code: 'Change security code page'
}

const SUCCESS = /success/i

const readFormAction = (page: HttpResponse, name: string) => {
  const form = page.text.match(/<form\b[^>]*\bid="form1"[^>]*>/i)?.[0]
  const action = form?.match(/\baction="([^"]*)"/i)?.[1]
  if (!action) throw new Error(`${name}: missing form`)
  return new URL(decodeHtml(action), page.url).href
}

const openPage = async (session: HttpSession, origin: string, mode: SuperCredentialMode) => {
  const page = await session.getPage(`${origin}${PAGE_PATH[mode]}`, `${origin}Main/AgentLeft.aspx`)
  const path = new URL(page.url).pathname.toLowerCase()
  if (!path.endsWith(PAGE_PATH[mode].toLowerCase())) {
    throw new Error(`${PAGE_NAME[mode]}: unexpected page ${new URL(page.url).pathname}`)
  }
  if (
    mode === 'password' &&
    readInput(page.text, 'hid_isF2PWD') === 'true' &&
    readInput(page.text, 'hid_p2w_session') === 'NO'
  ) {
    throw new Error(`${PAGE_NAME[mode]}: security code is not verified`)
  }
  return page
}

const submit = async (
  session: HttpSession,
  mode: SuperCredentialMode,
  page: HttpResponse,
  item: SuperCredentialItem
) => {
  const current = mode === 'password' ? item.password : item.securityCode
  await typing(current.length + item.newValue.length * 2)
  const response = await session.postForm(
    readFormAction(page, PAGE_NAME[mode]),
    { txt_oldPwd: current, txt_newPwd: item.newValue, txt_confirmPwd: item.newValue },
    page.url
  )
  const message = readPageMessage(response.text)
  if (!SUCCESS.test(message)) {
    const step = mode === 'password' ? 'Change password' : 'Change security code'
    throw new RejectedError(`${step}: ${message || 'was rejected'}`)
  }
}

export const changeThreeInOneSuperCredential = async (
  mode: SuperCredentialMode,
  item: SuperCredentialItem
) => {
  const session = new HttpSession()
  const { origin } = await loginAgent(session, item.loginName, item.password, {
    securityCode: item.securityCode
  })
  await think()
  const page = await openPage(session, origin, mode)
  await think()
  await submit(session, mode, page, item)
  console.log(`[SuperCredential:3IN1BET] ${item.loginName}: ${mode} changed`)

  await think()
  await session.getPage(`${origin}Main/LogOut.aspx`, page.url).catch((error) => {
    console.log(`[SuperCredential:3IN1BET] ${item.loginName}: logout failed`, String(error))
  })
}
