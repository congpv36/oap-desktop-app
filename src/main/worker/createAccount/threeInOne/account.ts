import type { CreateAccountNode, Tier } from '@shared/createAccount'

import { HttpSession } from '../http'
import { think } from '../pacing'
import type { AgentSession } from './auth'

const NEW_ACCOUNT_PAGE = 'Admin/Account/NewAccount.aspx'
const PREFIX_PATTERN = /^[0-9a-z]+$/
const DEFAULT_PAYMENT_DAYS = ['7']

const NEW_ROLE_ID: Record<Tier, number> = { master: 2, agent: 3, member: 4 }
const NEW_ROLE_CODE: Record<Tier, string> = { master: 'MA', agent: 'AG', member: 'MEM' }
const ROLE_LABEL: Record<number, string> = { 2: 'Master', 3: 'Agent', 4: 'Member' }

const CREATE_ERRORS: Record<string, string> = {
  '-24': 'Invalid down line count limit',
  '-25': 'The number of accounts without credit created has been exceeded',
  '-26': 'Your credit is 0, downline can not be created',
  '-31': 'Your upline is currently updating the commission value, please try again later'
}

const COMM_GROUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'Z'] as const

interface CreateInfo {
  NewAccountName: string
  UserName: string
  AcctRoleId: number
  MyRemaining: number
  Curencys: string[]
  MemberType: number[]
  CommiType: string
  DLCountLimit: number
  ParentCommOther: number
  ParentComm1D2D: number
  ParentComm1X2: number
  ParentCommParlay: number
  ParentCommMMr: number
  [key: string]: unknown
}

type LimitInfo = Record<string, unknown>

export interface CreateData {
  info: CreateInfo
  limits: LimitInfo
  upline: string
  prefixWidth: number
  suggestedPrefix: string
}

const ajaxHeaders = (origin: string) => ({
  accept: '*/*',
  'x-requested-with': 'XMLHttpRequest',
  referer: `${origin}${NEW_ACCOUNT_PAGE}`
})

const postAjax = (session: HttpSession, origin: string, data: Record<string, string>) =>
  session.request(`${origin}${NEW_ACCOUNT_PAGE}`, {
    method: 'POST',
    followRedirects: false,
    headers: {
      ...ajaxHeaders(origin),
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      origin: new URL(origin).origin
    },
    body: new URLSearchParams(data).toString()
  })

export const loadCreateData = async (
  { session, origin }: AgentSession,
  owner = 'This account'
): Promise<CreateData> => {
  const page = await session.getPage(`${origin}${NEW_ACCOUNT_PAGE}`, `${origin}Main/Main.aspx`)
  const path = new URL(page.url).pathname
  if (/NoAccess\.aspx/i.test(path)) {
    throw new Error(`${owner} has no permission to create downline accounts`)
  }
  if (!/NewAccount\.aspx/i.test(path)) {
    throw new Error(`Cannot open the new account page (landed on ${path})`)
  }

  const response = await postAjax(session, origin, { type: 'loaddata' })
  let data: unknown
  try {
    data = JSON.parse(response.text)
  } catch {
    throw new Error(`Unexpected new account data (HTTP ${response.status})`)
  }
  if (!Array.isArray(data) || !data[0]?.NewAccountName || !data[0]?.UserName) {
    throw new Error('Unexpected new account data')
  }

  const info = data[0] as CreateInfo
  const { UserName: _userName, ...limits } = (data[1] ?? {}) as LimitInfo
  const upline = info.UserName.toLowerCase()
  const suggested = info.NewAccountName.toLowerCase()
  const suffix = suggested.startsWith(upline) ? suggested.slice(upline.length) : ''

  return {
    info,
    limits,
    upline,
    prefixWidth: suffix.length,
    suggestedPrefix: suffix.toUpperCase()
  }
}

export const isAccountAvailable = async (session: HttpSession, origin: string, account: string) => {
  const query = new URLSearchParams({
    type: 'check',
    username: account.toLowerCase(),
    _: String(Date.now())
  })
  const response = await session.request(`${origin}${NEW_ACCOUNT_PAGE}?${query}`, {
    followRedirects: false,
    headers: ajaxHeaders(origin)
  })
  const answer = response.text.trim()
  if (answer === '1') return true
  if (/^-?\d+$/.test(answer)) return false
  const reason =
    response.status === 200 ? 'session expired, please login again' : `HTTP ${response.status}`
  throw new Error(`Cannot check account ${account} (${reason})`)
}

const resolvePrefix = (node: CreateAccountNode, data: CreateData) => {
  if (data.upline !== node.parent.toLowerCase()) {
    throw new Error(`Upline mismatch: site shows ${data.upline}, expected ${node.parent}`)
  }
  const prefix = node.account.slice(node.parent.length).toLowerCase()
  if (prefix.length !== data.prefixWidth || !PREFIX_PATTERN.test(prefix)) {
    throw new Error(`Prefix "${prefix}" must be ${data.prefixWidth} characters of 0-9 or a-z`)
  }
  return prefix
}

const text = (value: unknown) => String(value ?? 0)

const buildAccount = (
  data: CreateData,
  node: CreateAccountNode,
  userName: string,
  password: string
) => {
  const { info } = data
  const comms = Object.fromEntries(
    COMM_GROUPS.map((group) => [`Comm${group}`, text(info[`ParentComm${group}`])])
  )

  return {
    UserName: userName,
    FirstName: '',
    LastName: '',
    LockStatus: '0',
    BankAcct: '',
    ContactInfo: '',
    CurCode: info.Curencys?.[0] ?? 'USD',
    ...comms,
    CommOther: text(info.ParentCommOther),
    Comm1D2D: text(info.ParentComm1D2D),
    Comm1X2: text(info.ParentComm1X2),
    CommParlay: text(info.ParentCommParlay),
    CommMMr: text(info.ParentCommMMr),
    CommTypeMain: info.CommiType || 'A',
    PaymentDays: DEFAULT_PAYMENT_DAYS,
    Phone: '',
    Email: '',
    MD5Password: password,
    SecondPassword: '',
    MemberType: text(info.MemberType?.[0]),
    AcctRoleId: NEW_ROLE_CODE[node.tier],
    ParentName: data.upline,
    IsResetSecondPWD: false,
    IsP2PAllowed: false,
    IsCasinoGameAllowed: false,
    IsGameAllowed: false,
    IsTradeInAllowed: false,
    IsGDCasinoAllowed: false,
    IsKenoAllowed: false,
    IsVirtualSportsAllowed: false,
    IsIONCasinoAllowed: false,
    IsPPGamesAllowed: false,
    IsLimitComm: true,
    TicketLimit: '0',
    DLCountLimit: text(info.DLCountLimit ?? -1)
  }
}

export const createAccount = async (agent: AgentSession, node: CreateAccountNode) => {
  const data = await loadCreateData(agent, `Account ${node.parent.toUpperCase()}`)
  if (data.info.AcctRoleId !== NEW_ROLE_ID[node.tier]) {
    const expected = ROLE_LABEL[NEW_ROLE_ID[node.tier]]
    const actual = ROLE_LABEL[data.info.AcctRoleId] ?? `role ${data.info.AcctRoleId}`
    throw new Error(`Logged in account creates ${actual} accounts, expected ${expected}`)
  }

  const prefix = resolvePrefix(node, data)
  const userName = `${data.upline}${prefix}`
  if (node.points > data.info.MyRemaining) {
    throw new Error(`Credit ${node.points} exceeds the remaining credit ${data.info.MyRemaining}`)
  }
  if (!(await isAccountAvailable(agent.session, agent.origin, userName))) {
    throw new Error(`Account ${userName} already exists`)
  }

  const password = node.firstLoginPassword ?? node.password
  await think()
  const response = await postAjax(agent.session, agent.origin, {
    type: 'new',
    acc_json: JSON.stringify(buildAccount(data, node, userName, password)),
    limit_json: JSON.stringify(data.limits),
    membercount: '0',
    lockstatus: '0',
    commchange: '1',
    username: userName,
    role: '',
    CreditLimit: String(node.points),
    CreditDownlineMaxLimit: '0',
    CreditDownlineMinLimit: '0',
    IsResetPWD: 'false',
    IsSecResetPWd: 'false',
    IsP2PAllowedAllDownline: 'false',
    IsOpenAll: 'false',
    IsOpenAl2: 'false',
    IsOpenAll1: 'false',
    IsOpenAl3: 'false',
    IsOpenAl4: 'false',
    IsOpenAl5: 'false',
    IsOpenAl6: 'false',
    IsOpenAl7: 'false'
  })

  const answer = response.text.trim()
  if (answer !== 'yes') {
    const reason = CREATE_ERRORS[answer] ?? `Failed operation (${answer.slice(0, 100) || 'empty'})`
    throw new Error(`Create ${userName}: ${reason}`)
  }
  console.log(`[CreateAccount:3IN1BET] Created ${node.tier} ${userName}`)
  return userName
}
