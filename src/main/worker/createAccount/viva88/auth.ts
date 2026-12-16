import { FieldError } from '../errors'
import {
  decodeHtml,
  type HttpResponse,
  HttpSession,
  parseJson,
  readInput,
  requireInput
} from '../http'
import { think } from '../pacing'
import { encryptText } from './crypto'

export const LOGIN_URL = 'https://www.perpa88.com/'

interface VerifyUserResult {
  Code: number
  Message?: string
}

export interface LoginResult {
  origin: string
  landing: HttpResponse
}

const readLoginError = (html: string) =>
  readInput(html, 'ModelErrMsg') ||
  decodeHtml(html.match(/id="errmsg"[^>]*>([^<]+)</i)?.[1]?.trim() ?? '') ||
  'login was rejected'

export const login = async (
  session: HttpSession,
  username: string,
  password: string
): Promise<LoginResult> => {
  const loginPage = await session.getPage(LOGIN_URL)
  const html = loginPage.text
  const token = requireInput(html, '__RequestVerificationToken', 'Login page')
  const captcha = requireInput(html, 'ModelCaptcha', 'Login page')
  const loginOrigin = new URL(loginPage.url).origin
  await think()

  const verifyResponse = await session.request(`${loginOrigin}/Auth/Verify`, {
    method: 'POST',
    followRedirects: false,
    headers: {
      accept: '*/*',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-requested-with': 'XMLHttpRequest',
      requestverificationtoken: token,
      origin: loginOrigin,
      referer: loginPage.url
    },
    body: new URLSearchParams({ username }).toString()
  })
  const verify = parseJson<VerifyUserResult>(verifyResponse, verifyResponse.url)
  if (verify.Code !== 0) {
    throw new FieldError(
      'loginName',
      `Login ${username}: ${verify.Message || `verify code ${verify.Code}`}`
    )
  }

  const landing = await session.postForm(
    loginPage.url,
    {
      hidLanguage: readInput(html, 'hidLanguage') ?? 'en-US',
      txtUserName: username,
      txtPassWord: encryptText(password, captcha),
      browserSize: '1400x900',
      assetAppPath: '',
      dcsStaticAppPath: '',
      code: readInput(html, 'code') ?? captcha,
      'detecas-analysis': '{}',
      __tk: readInput(html, '__tk') ?? '',
      captcha_result: '',
      __RequestVerificationToken: token,
      __di: '',
      __bi: ''
    },
    loginPage.url
  )

  const landingUrl = new URL(landing.url)
  if (landingUrl.origin === loginOrigin) {
    throw new FieldError('password', `Login ${username}: ${readLoginError(landing.text)}`)
  }

  console.log(`[CreateAccount:VIVA88] Logged in as ${username} (${landingUrl.pathname})`)
  return { origin: landingUrl.origin, landing }
}

export interface LoggedInSession {
  session: HttpSession
  origin: string
}

export const isSessionAlive = async ({ session, origin }: LoggedInSession) => {
  const page = await session.getPage(`${origin}/main/`)
  return new URL(page.url).origin === origin && page.text.includes('main-menu-items')
}
