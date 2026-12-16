import type { CreateAccountNode } from '@shared/createAccount'

import { HttpSession } from '../http'
import { think } from '../pacing'
import { readPageMessage } from './auth'

export const MEMBER_URL = 'https://www.8611357.com/'

const PASSWORD_PAGE = /\/member\/lists\/password\.aspx/i

const postForm = (session: HttpSession, url: string, data: Record<string, string>, ajax = false) =>
  session.request(url, {
    method: 'POST',
    followRedirects: false,
    headers: {
      accept: ajax ? '*/*' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'content-type': ajax
        ? 'application/x-www-form-urlencoded; charset=UTF-8'
        : 'application/x-www-form-urlencoded',
      ...(ajax ? { 'x-requested-with': 'XMLHttpRequest' } : {}),
      origin: new URL(MEMBER_URL).origin,
      referer: MEMBER_URL
    },
    body: new URLSearchParams(data).toString()
  })

export class InvalidLoginError extends Error {}

const login = async (session: HttpSession, username: string, password: string) => {
  await session.getPage(MEMBER_URL)
  await session.getPage(`${MEMBER_URL}check.aspx`, MEMBER_URL)
  session.setCookie('checked', 'true', MEMBER_URL)
  session.setCookie('userName', username, MEMBER_URL)
  await think()

  const response = await postForm(session, `${MEMBER_URL}main/processlogin.aspx`, {
    UserName: username,
    isEncrypt: '0',
    Password: password,
    button: 'Login'
  })
  if (!response.location) {
    throw new Error(`Member login ${username}: ${readPageMessage(response.text) || 'rejected'}`)
  }
  if (/InvalidLogin/i.test(response.location)) {
    throw new InvalidLoginError(`Member login ${username}: invalid username or password`)
  }
  return new URL(response.location, response.url)
}

const changePassword = async (
  session: HttpSession,
  landing: URL,
  username: string,
  oldPassword: string,
  newPassword: string
) => {
  const page = PASSWORD_PAGE.test(landing.pathname)
    ? landing
    : new URL(`${MEMBER_URL}member/lists/password.aspx?type=4`)
  await session.getPage(page.href, MEMBER_URL)
  await think()
  const response = await postForm(
    session,
    `${MEMBER_URL}member/lists/password.aspx`,
    {
      type: 'save',
      OldPwd: oldPassword,
      NewPwd: newPassword,
      Nickname: '',
      hidPishing: ''
    },
    true
  )
  const [, passwordSaved] = response.text.trim().split(',')
  if (passwordSaved !== '1') {
    throw new Error(`Member ${username}: change password was rejected (${response.text})`)
  }
}

const skipAntiPhishing = async (session: HttpSession) => {
  try {
    await postForm(
      session,
      `${MEMBER_URL}main/antiphishing.aspx`,
      { type: 'save', PhishingSettings: '2', PhishingText: '' },
      true
    )
  } catch (error) {
    console.log(
      '[CreateAccount:3IN1BET] Skip anti-phishing failed:',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export const setupMemberFirstLogin = async (node: CreateAccountNode) => {
  const session = new HttpSession()
  const username = node.account.toLowerCase()
  const landing = await login(session, username, node.firstLoginPassword ?? node.password)

  if (!node.firstLoginPassword) {
    console.log(`[CreateAccount:3IN1BET] Member ${username} logged in (${landing.pathname})`)
    return
  }

  await changePassword(session, landing, username, node.firstLoginPassword, node.password)
  await session.getPage(`${MEMBER_URL}main.aspx`, landing.href)
  await skipAntiPhishing(session)
  console.log(`[CreateAccount:3IN1BET] Member ${username}: password updated`)
}

const SCRIPT_REDIRECT_TO_PASSWORD =
  /location(?:\.href)?\s*=\s*['"][^'"]*member\/lists\/password\.aspx/i

const isPasswordForced = async (session: HttpSession, landing: URL) => {
  if (PASSWORD_PAGE.test(landing.pathname)) return true
  const page = await session.getPage(landing.href, MEMBER_URL)
  return (
    PASSWORD_PAGE.test(new URL(page.url).pathname) || SCRIPT_REDIRECT_TO_PASSWORD.test(page.text)
  )
}

export type MemberPasswordOutcome = 'changed' | 'already_new' | 'unchanged'

const loginWithNewPassword = async (username: string, newPassword: string) => {
  await think()
  await login(new HttpSession(), username, newPassword)
  console.log(`[ChangePassword:3IN1BET] Member ${username} already uses the new password`)
}

export const loginMemberAndChangeIfForced = async (
  account: string,
  currentPassword: string,
  newPassword: string
): Promise<MemberPasswordOutcome> => {
  const session = new HttpSession()
  const username = account.trim().toLowerCase()
  let landing: URL
  try {
    landing = await login(session, username, currentPassword)
  } catch (error) {
    if (!(error instanceof InvalidLoginError) || newPassword === currentPassword) throw error
    await loginWithNewPassword(username, newPassword)
    return 'already_new'
  }

  if (!(await isPasswordForced(session, landing))) {
    console.log(`[ChangePassword:3IN1BET] Member ${username} logged in, no password change needed`)
    return 'unchanged'
  }

  await changePassword(session, landing, username, currentPassword, newPassword)
  await session.getPage(`${MEMBER_URL}main.aspx`, landing.href)
  await skipAntiPhishing(session)
  console.log(`[ChangePassword:3IN1BET] Member ${username}: password updated`)
  return 'changed'
}
