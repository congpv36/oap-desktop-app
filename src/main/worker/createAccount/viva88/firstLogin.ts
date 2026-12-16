import type { CreateAccountNode } from '@shared/createAccount'

import {
  decodeHtml,
  expectSuccess,
  type HttpResponse,
  HttpSession,
  readInput,
  requireInput,
  type SiteResult
} from '../http'
import { think } from '../pacing'
import { type LoggedInSession, login } from './auth'
import { encryptText } from './crypto'

const MAX_STEPS = 6

type StepName = 'password' | 'security code' | 'nickname'

interface StepContext {
  session: HttpSession
  origin: string
  page: HttpResponse
  node: CreateAccountNode
}

const changePassword = async ({ session, origin, page, node }: StepContext) => {
  const hashKey = requireInput(page.text, 'hashkey', 'Change password page')
  const result = await session.postAjax<SiteResult>(
    `${origin}/main/Password/ForceChangePassword`,
    {
      currentPassword: encryptText(node.firstLoginPassword ?? '', hashKey),
      newPassword: encryptText(node.password, hashKey)
    },
    requireInput(page.text, '__RequestVerificationToken', 'Change password page'),
    page.url
  )
  expectSuccess(result, 'Change password')
}

const changeSecurityCode = async ({ session, origin, page, node }: StepContext) => {
  const hashKey = requireInput(page.text, 'hashkey', 'Change security code page')
  const result = await session.postAjax<SiteResult>(
    `${origin}/main/SecurityCode/ChangeSecurityCodeFirstLogin`,
    { securityCode: encryptText(node.code, hashKey) },
    requireInput(page.text, '__RequestVerificationToken', 'Change security code page'),
    page.url
  )
  expectSuccess(result, 'Change security code')
}

const readNicknameError = (html: string) =>
  decodeHtml(html.match(/id="nickname-error"[^>]*>([^<]*)</i)?.[1]?.trim() ?? '') ||
  readInput(html, 'ModelErrMsg') ||
  'nickname was rejected'

const setNickname = async ({ session, origin, page, node }: StepContext) => {
  const response = await session.postForm(
    `${origin}/main/Nickname`,
    {
      nickname: node.loginName,
      nickNameLoginOnly: 'on',
      __RequestVerificationToken: requireInput(
        page.text,
        '__RequestVerificationToken',
        'Nickname page'
      )
    },
    page.url
  )
  if (/\/Nickname/i.test(new URL(response.url).pathname)) {
    throw new Error(`Set nickname: ${readNicknameError(response.text)}`)
  }
}

const STEPS: { name: StepName; match: RegExp; run: (context: StepContext) => Promise<void> }[] = [
  { name: 'password', match: /\/Password\/ForceChangePassword/i, run: changePassword },
  {
    name: 'security code',
    match: /\/SecurityCode\/ChangeSecurityCodeFirstLogin/i,
    run: changeSecurityCode
  },
  { name: 'nickname', match: /\/Nickname/i, run: setNickname }
]

export const loginAccount = async (node: CreateAccountNode): Promise<LoggedInSession> => {
  const session = new HttpSession()
  const { origin } = await login(session, node.loginName, node.password)
  return { session, origin }
}

export const setupFirstLogin = async (node: CreateAccountNode): Promise<LoggedInSession> => {
  if (!node.firstLoginPassword) return loginAccount(node)

  const session = new HttpSession()
  const { origin, landing } = await login(session, node.account, node.firstLoginPassword)
  const done = new Set<StepName>()
  let page = landing

  for (let index = 0; index < MAX_STEPS; index++) {
    if (index > 0) page = await session.getPage(`${origin}/main/`, page.url)
    const path = new URL(page.url).pathname
    const step = STEPS.find((item) => item.match.test(path))

    if (!step) {
      if (page.text.includes('main-menu-items')) return { session, origin }
      if (index === 0) continue
      throw new Error(`First login: unexpected page ${path}`)
    }
    if (done.has(step.name)) throw new Error(`First login: ${step.name} was not accepted`)

    await think()
    await step.run({ session, origin, page, node })
    done.add(step.name)
    console.log(`[CreateAccount:VIVA88] ${node.account}: ${step.name} updated`)
  }

  throw new Error('First login: setup did not finish')
}
