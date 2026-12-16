import crypto from 'crypto'

import { FieldError } from '../errors'
import { decodeHtml, type HttpResponse, HttpSession } from '../http'
import { think } from '../pacing'
import { readCaptcha } from './captcha'

export const AGENT_URL = 'https://agent.8611357.com/'

const MAX_CAPTCHA_READS = 5
const MAX_LOGIN_ATTEMPTS = 3
const MAX_STEPS = 8
const CAPTCHA_ERROR = /verif|captcha|validat|验证/i

interface LoginKey {
  publicKeyExponent: string
  publicKeyModulus: string
  publicMaskCode: string
}

export interface AgentSession {
  session: HttpSession
  origin: string
}

export interface AgentLoginOptions {
  securityCode?: string
  firstLogin?: { newPassword: string; securityCode: string }
  allowPasswordChange?: boolean
}

export interface AgentLoginResult extends AgentSession {
  accountName: string
  password: string
}

const baseOf = (url: string) => {
  const index = url.toLowerCase().indexOf('default.aspx')
  if (index < 0) throw new Error(`Login page not found (landed on ${new URL(url).pathname})`)
  return url.slice(0, index)
}

const stripTags = (html: string) =>
  decodeHtml(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )

export const readPageMessage = (html: string) => {
  const alert = html.match(/alert\(\s*(['"])((?:\\.|(?!\1).)*)\1/)?.[2]
  if (alert) return decodeHtml(alert.replace(/\\(.)/g, '$1')).trim()
  const msg = html.match(/var\s+msg\s*=\s*(['"])((?:\\.|(?!\1).)+)\1/)?.[2]
  if (msg) return decodeHtml(msg).trim()
  return stripTags(html).slice(0, 200)
}

const encryptLogin = (key: LoginKey, username: string, password: string, captcha: string) => {
  const verify = crypto
    .createHash('md5')
    .update(`${key.publicMaskCode}${captcha.toUpperCase()}`)
    .digest('hex')
  const publicKey = crypto.createPublicKey({
    key: {
      kty: 'RSA',
      n: Buffer.from(key.publicKeyModulus, 'hex').toString('base64url'),
      e: Buffer.from(key.publicKeyExponent, 'hex').toString('base64url')
    },
    format: 'jwk'
  })
  return crypto
    .publicEncrypt(
      { key: publicKey, padding: crypto.constants.RSA_PKCS1_PADDING },
      Buffer.from(`${username}${verify}${password}`, 'utf8')
    )
    .toString('hex')
}

const solveCaptcha = async (session: HttpSession, base: string, referer: string) => {
  for (let attempt = 0; attempt < MAX_CAPTCHA_READS; attempt++) {
    const text = readCaptcha(await session.getBuffer(`${base}verify.aspx`, referer))
    if (text) return text
  }
  throw new Error('Cannot read the login captcha')
}

const submitLogin = async (session: HttpSession, username: string, password: string) => {
  let lastError = 'login was rejected'

  for (let attempt = 0; attempt < MAX_LOGIN_ATTEMPTS; attempt++) {
    const loginPage = await session.getPage(AGENT_URL)
    const base = baseOf(loginPage.url)
    const key = await session.getJson<LoginKey>(`${base}Handlers/LoginJavasrip.aspx`, loginPage.url)
    const captcha = await solveCaptcha(session, base, loginPage.url)
    await think()

    const response = await session.request(`${base}main/processlogin.aspx`, {
      method: 'POST',
      followRedirects: false,
      headers: {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'content-type': 'application/x-www-form-urlencoded',
        origin: new URL(base).origin,
        referer: loginPage.url
      },
      body: new URLSearchParams({
        ddl_language: 'en-US',
        UserName: '',
        Password: '',
        txtInvalidation: '',
        Submit: 'Login',
        CAPTCHA: '{CAPTCHA}',
        encryptString: encryptLogin(key, username, password, captcha),
        EnableDynamic: '0'
      }).toString()
    })

    if (response.location) {
      const next = new URL(response.location, response.url).href
      if (!/default\.aspx/i.test(next)) return next
      lastError = 'login was rejected'
    } else {
      lastError = readPageMessage(response.text) || 'login was rejected'
    }

    if (!CAPTCHA_ERROR.test(lastError)) break
    console.log(`[CreateAccount:3IN1BET] Login ${username}: captcha rejected, retrying`)
  }

  throw new FieldError('password', `Login ${username}: ${lastError}`)
}

type StepName = 'change password' | 'first password' | 'first security code' | 'security code'

interface Step {
  name: StepName
  match: (url: URL) => boolean
  fields: (state: LoginState) => Record<string, string>
}

interface LoginState {
  username: string
  password: string
  options: AgentLoginOptions
}

const pathIs = (url: URL, page: string) => url.pathname.toLowerCase().endsWith(`/main/${page}`)
const typeIs = (url: URL, type: string) => (url.searchParams.get('type') ?? '') === type

const requireOption = <T>(value: T | undefined, message: string): T => {
  if (value === undefined) throw new Error(message)
  return value
}

const STEPS: Step[] = [
  {
    name: 'change password',
    match: (url) => pathIs(url, 'newpwd.aspx') && typeIs(url, 'pwd'),
    fields: (state) => {
      if (!state.options.allowPasswordChange) {
        throw new FieldError(
          'password',
          `Login ${state.username}: the site asks to change the password, please login again`
        )
      }
      const next = `${state.password}1`
      return { txt_oldPwd: state.password, txt_newPwd: next, txt_confirmPwd: next }
    }
  },
  {
    name: 'first password',
    match: (url) => pathIs(url, 'newpwd.aspx') && typeIs(url, 'first'),
    fields: (state) => {
      const { newPassword } = requireOption(
        state.options.firstLogin,
        `Login ${state.username}: the site asks for a first login setup`
      )
      return { txt_oldPwd: state.password, txt_newPwd: newPassword, txt_confirmPwd: newPassword }
    }
  },
  {
    name: 'first security code',
    match: (url) => pathIs(url, 'newsecpwd.aspx'),
    fields: (state) => {
      const { securityCode } = requireOption(
        state.options.firstLogin,
        `Login ${state.username}: the site asks to set a security code`
      )
      return { txt_oldsecpwd: '', txt_pwd: securityCode, txt_compwd: securityCode }
    }
  },
  {
    name: 'security code',
    match: (url) => pathIs(url, 'secpwd.aspx'),
    fields: (state) => ({
      txt_pwd: requireOption(
        state.options.securityCode ?? state.options.firstLogin?.securityCode,
        `Login ${state.username}: the site asks for the security code`
      )
    })
  }
]

const readFormAction = (page: HttpResponse) => {
  const form = page.text.match(/<form\b[^>]*\bid="form1"[^>]*>/i)?.[0]
  const action = form?.match(/\baction="([^"]*)"/i)?.[1]
  if (!action) throw new Error(`Missing form on ${new URL(page.url).pathname}`)
  return new URL(decodeHtml(action), page.url).href
}

const stepError = (step: Step, state: LoginState, message: string) => {
  const text = `${state.username}: ${step.name} was rejected (${message})`
  if (step.name === 'security code') return new FieldError('securityCode', text)
  if (step.name === 'change password') return new FieldError('password', text)
  return new Error(text)
}

const runStep = async (session: HttpSession, step: Step, url: string, state: LoginState) => {
  const fields = step.fields(state)
  const page = await session.getPage(url)
  await think()
  const response = await session.request(readFormAction(page), {
    method: 'POST',
    followRedirects: false,
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'content-type': 'application/x-www-form-urlencoded',
      origin: new URL(page.url).origin,
      referer: page.url
    },
    body: new URLSearchParams(fields).toString()
  })

  if (!response.location) throw stepError(step, state, readPageMessage(response.text))
  if (step.name === 'change password') state.password = fields.txt_newPwd
  if (step.name === 'first password') state.password = fields.txt_newPwd
  return new URL(response.location, response.url).href
}

export const loginAgent = async (
  session: HttpSession,
  username: string,
  password: string,
  options: AgentLoginOptions = {}
): Promise<AgentLoginResult> => {
  const state: LoginState = { username, password, options }
  let next = await submitLogin(session, username, password)
  const done = new Set<StepName>()

  for (let index = 0; index < MAX_STEPS; index++) {
    const url = new URL(next)
    if (pathIs(url, 'main.aspx')) {
      const origin = url.href.slice(0, url.href.toLowerCase().indexOf('main/main.aspx'))
      const accountName = session.readCookie('zi', origin) ?? ''
      console.log(`[CreateAccount:3IN1BET] Logged in as ${username} (${accountName})`)
      return { session, origin, accountName, password: state.password }
    }

    const step = STEPS.find((item) => item.match(url))
    if (!step) throw new Error(`Login ${username}: unexpected page ${url.pathname}`)
    if (done.has(step.name)) throw new Error(`Login ${username}: ${step.name} was not accepted`)

    next = await runStep(session, step, next, state)
    done.add(step.name)
    console.log(`[CreateAccount:3IN1BET] ${username}: ${step.name} done`)
  }

  throw new Error(`Login ${username}: setup did not finish`)
}

export const isSessionAlive = async ({ session, origin }: AgentSession) => {
  const page = await session.getPage(`${origin}Main/Main.aspx`)
  return pathIs(new URL(page.url), 'main.aspx') && /AgentLeft\.aspx/i.test(page.text)
}
