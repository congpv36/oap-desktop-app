import type { DownlineRole } from '@shared/withdrawClose'

import { decodeHtml, type HttpSession, requireInput } from '../createAccount/http'
import { ROLE_ID } from '../createAccount/viva88/customer'
import { isVerifyPage, verifySecurityCodePage } from '../createAccount/viva88/securityCode'

const CREDIT_BALANCE_PATH = '/settings/CreditBalance'
const CUSTOMER_LIST_PAGE = '/settings/CustomerList/master'
const GIVEN_CREDIT_PATH = '/account-info/SearchAccount/GivenCredit'
const ALL_STATUS = '0'
const PAGE_SIZE = '500'

export interface ViVaSession {
  session: HttpSession
  origin: string
  custId: number
  securityCode: string
}

export interface CreditRow {
  custId: number
  username: string
  roleId: number
  credit: number
  closed: boolean
}

interface SiteResponse {
  Code?: number
  code?: number
  Message?: string | null
  message?: string | null
}

export const ROLE_OF: Record<number, DownlineRole> = {
  [ROLE_ID.master]: 'master',
  [ROLE_ID.agent]: 'agent',
  [ROLE_ID.member]: 'member'
}

const parseCredit = (value: string) => {
  const parsed = Number(decodeHtml(value).replace(/[,\s]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

const expectOk = (result: SiteResponse, step: string) => {
  const code = result.Code ?? result.code
  if (code !== 0) {
    throw new Error(`${step}: ${result.Message || result.message || `error code ${code}`}`)
  }
}

const parseCreditRows = (html: string): CreditRow[] => {
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] ?? ''
  return body
    .split(/<tr\b/i)
    .slice(1)
    .flatMap((block) => {
      const link = block.match(
        /class=['"]link creditlink['"][^>]*data-custid=['"](\d+)['"][^>]*data-username=['"]([^'"]+)['"][^>]*data-levelid=['"](\d+)['"][^>]*>([^<]*)</i
      )
      if (!link) return []
      const status = block.match(/column-st['"]>([^<]*)</i)?.[1]?.trim() ?? ''
      return [
        {
          custId: Number(link[1]),
          username: decodeHtml(link[2]),
          roleId: Number(link[3]),
          credit: parseCredit(link[4]),
          closed: /closed/i.test(status)
        }
      ]
    })
}

const openCreditBalance = async ({ session, origin }: ViVaSession, query: URLSearchParams) => {
  const url = `${origin}${CREDIT_BALANCE_PATH}?${query}`
  const page = await session.getPage(url, `${origin}/main/`)
  if (new URL(page.url).pathname.toLowerCase() !== CREDIT_BALANCE_PATH.toLowerCase()) {
    throw new Error('Credit balance page is not available, please login again')
  }
  return parseCreditRows(page.text)
}

interface UserNameSuggestion {
  UserName: string
  UserName2?: string
}

const resolveUserName = async ({ session, origin, custId }: ViVaSession, name: string) => {
  const query = new URLSearchParams({
    custid: String(custId),
    DirectDownlines: 'true',
    Query: name,
    isAccInfo: 'false',
    excludeCashMember: 'true'
  })
  const suggestions = await session.getJson<UserNameSuggestion[]>(
    `${origin}/settings/UserNameSuggestion?${query}`,
    `${origin}${CREDIT_BALANCE_PATH}`
  )
  const key = name.toUpperCase()
  const match = (Array.isArray(suggestions) ? suggestions : []).find(
    (item) => item.UserName?.toUpperCase() === key || item.UserName2?.toUpperCase() === key
  )
  return match?.UserName ?? name
}

export const findMaster = async (site: ViVaSession, master: string) => {
  const userName = await resolveUserName(site, master)
  const rows = await openCreditBalance(
    site,
    new URLSearchParams({
      UserName: userName,
      StatusId: ALL_STATUS,
      LevelType: '0',
      CustId: String(site.custId),
      CustLevelId: String(ROLE_ID.super),
      PageIndex: '1',
      PageSize: PAGE_SIZE
    })
  )
  return (
    rows.find(
      (row) =>
        row.roleId === ROLE_ID.master && row.username.toUpperCase() === userName.toUpperCase()
    ) ?? null
  )
}

export const listDownlines = (site: ViVaSession, parent: CreditRow) =>
  openCreditBalance(
    site,
    new URLSearchParams({
      custId: String(parent.custId),
      custLevelId: String(parent.roleId),
      statusId: ALL_STATUS,
      PageSize: PAGE_SIZE
    })
  )

export const closeAccount = async ({ session, origin }: ViVaSession, row: CreditRow) => {
  const page = await session.getPage(`${origin}${CUSTOMER_LIST_PAGE}`, `${origin}/main/`)
  const token = requireInput(page.text, '__RequestVerificationToken', 'Customer list page')
  const result = await session.postAjax<SiteResponse>(
    `${origin}/settings/CustomerList/UpdateCustomerStatus`,
    {
      SearchAccountId: String(row.custId),
      SearchAccountName: row.username,
      SearchAccountRoleId: String(row.roleId),
      StatusName: 'Closed',
      StatusValue: 'True',
      AgentId: '0'
    },
    token,
    page.url
  )
  expectOk(result, `Close ${row.username}`)
}

const openGivenCredit = async (site: ViVaSession, row: CreditRow) => {
  const { session, origin, securityCode } = site
  const url = `${origin}${GIVEN_CREDIT_PATH}?${new URLSearchParams({
    SearchAccountId: String(row.custId),
    SearchAccountName: row.username,
    SearchAccountRoleId: String(row.roleId)
  })}`
  let page = await session.getPage(url, `${origin}${CREDIT_BALANCE_PATH}`)
  if (isVerifyPage(page)) {
    await verifySecurityCodePage(session, origin, page, securityCode)
    page = await session.getPage(url, `${origin}${CREDIT_BALANCE_PATH}`)
  }
  if (new URL(page.url).pathname.toLowerCase() !== GIVEN_CREDIT_PATH.toLowerCase()) {
    throw new Error(`Cannot open given credit page of ${row.username}`)
  }

  const current = page.text.match(/currentGivenCredit:\s*'([^']*)'/)?.[1]
  return {
    url: page.url,
    token: requireInput(page.text, '__RequestVerificationToken', 'Given credit page'),
    current: current === undefined ? row.credit : parseCredit(current)
  }
}

export const withdrawCredit = async (site: ViVaSession, row: CreditRow) => {
  const page = await openGivenCredit(site, row)
  if (page.current === 0) return 0

  const result = await site.session.postJson<SiteResponse>(
    `${site.origin}/account-info/SearchAccount/UpdateGivenCredit`,
    { searchAccountId: row.custId, searchAccountRoleId: row.roleId, creditAmount: 0 },
    page.token,
    page.url
  )
  expectOk(result, `Withdraw ${row.username}`)
  return page.current
}
