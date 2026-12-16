import type { CreateAccountNode, Tier } from '@shared/createAccount'

import { expectSuccess, HttpSession, requireInput, type SiteResult } from '../http'
import { think } from '../pacing'
import { encryptText } from './crypto'
import { ensureSecurityCodeVerified } from './securityCode'

const CREATE_PAGE = '/settings/Customer/Create?lng=en-US&isDarkMode=false'
const ODDS_GROUP = 'a'
const PREFIX_PATTERN = /^[0-9A-Z]+$/

export const ROLE_ID = {
  member: 1,
  agent: 2,
  master: 3,
  super: 4
} as const

export const UPLINE_ROLE_ID: Record<Tier, number> = {
  master: ROLE_ID.super,
  agent: ROLE_ID.master,
  member: ROLE_ID.agent
}

const ROLE_NAME: Record<number, string> = {
  [ROLE_ID.member]: 'Member',
  [ROLE_ID.agent]: 'Agent',
  [ROLE_ID.master]: 'Master',
  [ROLE_ID.super]: 'Super'
}

const roleName = (roleId: number) => ROLE_NAME[roleId] ?? `role ${roleId}`

const GROUP_TYPE = {
  parlayMaxPayout: 152,
  positionTaking: 153
} as const

interface CreatePageParams {
  uplineId: number
  uplineRoleId: number
  suggestUsername: string
  productGroupId: number
}

export interface CreatePage {
  url: string
  token: string
  secretKey: string
  systemId: number
  params: CreatePageParams
}

type GroupItem = Record<string, unknown> & { s4?: number }

interface GroupType {
  id: number
  groupItems: GroupItem[]
  [key: string]: unknown
}

interface ProductGroup {
  groupTypes: (GroupType | null)[]
  [key: string]: unknown
}

export interface CustomerSetting {
  generalInfo: Record<string, unknown> & {
    uplineUserName: string
    maxCredit: number
    memberMaxCredit: number
    siteLabel: string
  }
  productGroups: ProductGroup[]
}

interface CreateCustomerResult extends SiteResult {
  newCustIds?: number[] | null
}

const readScriptJson = <T>(html: string, name: string): T => {
  const match = html.match(new RegExp(`const ${name} = (\\{[^;]*\\});`))
  if (!match) throw new Error(`Add account page: missing ${name}`)
  return JSON.parse(match[1]) as T
}

export const openCreatePage = async (
  session: HttpSession,
  origin: string,
  uplineRoleId: number
): Promise<CreatePage> => {
  const page = await session.getPage(`${origin}${CREATE_PAGE}`, `${origin}/main/`)
  const path = new URL(page.url).pathname
  const title = `Add New ${roleName(uplineRoleId - 1)} page`
  if (!/\/settings\/Customer\/Create$/i.test(path)) {
    throw new Error(`Cannot open ${title} (landed on ${path})`)
  }

  const params = readScriptJson<CreatePageParams>(page.text, 'params')
  if (params.uplineRoleId !== uplineRoleId) {
    throw new Error(
      `Logged in account is not a ${roleName(uplineRoleId)} (${roleName(params.uplineRoleId)})`
    )
  }

  return {
    url: page.url,
    token: requireInput(page.text, '__RequestVerificationToken', title),
    secretKey: requireInput(page.text, 'SecretKey', title),
    systemId: readScriptJson<{ systemId: number }>(page.text, 'appConfig').systemId,
    params
  }
}

export const fetchCustomerSetting = (session: HttpSession, origin: string, page: CreatePage) => {
  const query = new URLSearchParams({
    custId: String(page.params.uplineId),
    roleId: String(page.params.uplineRoleId),
    uplineRoleId: '0',
    isGetUpline: 'false',
    systemId: String(page.systemId),
    siteLabel: '',
    productGroupId: String(page.params.productGroupId),
    isMultipleMode: 'false',
    groupName: '',
    isCopy: 'false',
    agentId: '0'
  })
  return session.getJson<CustomerSetting>(
    `${origin}/settings/Customer/GetCustomerSetting?${query}`,
    page.url
  )
}

export const isAccountAvailable = async (session: HttpSession, origin: string, account: string) => {
  const response = await session.request(
    `${origin}/settings/Customer/CheckExistedCustomer?userName=${encodeURIComponent(account)}`,
    { headers: { accept: 'application/json, text/plain, */*' } }
  )
  const answer = response.text.trim().toLowerCase()
  if (answer === 'false') return true
  if (answer === 'true') return false
  const reason =
    response.status === 200 ? 'session expired, please login again' : `HTTP ${response.status}`
  throw new Error(`Cannot check account ${account} (${reason})`)
}

const ensureAccountAvailable = async (session: HttpSession, origin: string, account: string) => {
  if (!(await isAccountAvailable(session, origin, account))) {
    throw new Error(`Account ${account} already exists`)
  }
}

const buildProductGroups = (productGroups: ProductGroup[]) =>
  productGroups.map((group) => ({
    ...group,
    groupTypes: group.groupTypes
      .filter((type): type is GroupType => type !== null)
      .map((type) => ({
        ...type,
        groupItems: type.groupItems.map((item) => {
          if (type.id === GROUP_TYPE.positionTaking) {
            return { ...item, isMultipleModeChecked: true, s3: item.s4, upline: { ...item } }
          }
          if (type.id === GROUP_TYPE.parlayMaxPayout) {
            return {
              ...item,
              isMultipleModeChecked: true,
              upline: { ...item },
              original: { ...item }
            }
          }
          return { ...item, isMultipleModeChecked: true, upline: { ...item } }
        })
      }))
  }))

const resolvePrefix = (node: CreateAccountNode, uplineUserName: string, width: number) => {
  if (uplineUserName.toUpperCase() !== node.parent.toUpperCase()) {
    throw new Error(`Upline mismatch: site shows ${uplineUserName}, expected ${node.parent}`)
  }
  const prefix = node.account.slice(node.parent.length).toUpperCase()
  if (prefix.length !== width || !PREFIX_PATTERN.test(prefix)) {
    throw new Error(`Prefix "${prefix}" must be ${width} characters of 0-9 or A-Z`)
  }
  return prefix
}

export const createCustomer = async (
  session: HttpSession,
  origin: string,
  node: CreateAccountNode,
  securityCode: string
) => {
  const uplineRoleId = UPLINE_ROLE_ID[node.tier]
  await ensureSecurityCodeVerified(session, origin, securityCode, uplineRoleId)
  const page = await openCreatePage(session, origin, uplineRoleId)
  const setting = await fetchCustomerSetting(session, origin, page)
  const { custId: _custId, ...uplineInfo } = setting.generalInfo

  const prefix = resolvePrefix(
    node,
    setting.generalInfo.uplineUserName,
    page.params.suggestUsername.length
  )
  const userName = `${setting.generalInfo.uplineUserName}${prefix}`.toUpperCase()
  await ensureAccountAvailable(session, origin, userName)

  const generalInfo = {
    ...uplineInfo,
    isSpecialSite: setting.generalInfo.siteLabel === '789y',
    userName,
    newUserName: prefix,
    password: encryptText(node.firstLoginPassword ?? node.password, page.secretKey),
    maxCredit: node.points,
    memberMaxCredit: 0,
    roleId: page.params.uplineRoleId - 1,
    uplineRoleId: page.params.uplineRoleId,
    uplineCustId: page.params.uplineId,
    displayTransferCondition: page.params.uplineRoleId - 1 !== ROLE_ID.member,
    uplineMaxCredit: setting.generalInfo.maxCredit,
    uplineMemberMaxCredit: setting.generalInfo.memberMaxCredit
  }

  await think()
  const result = await session.postJson<CreateCustomerResult>(
    `${origin}/settings/Customer/Create`,
    {
      generalInfo,
      group: ODDS_GROUP,
      productGroups: JSON.stringify(buildProductGroups(setting.productGroups)),
      isDirectMember: false,
      numberOfAccounts: 1
    },
    page.token,
    page.url
  )
  expectSuccess(result, `Create ${userName}`)
  console.log(
    `[CreateAccount:VIVA88] Created ${node.tier} ${userName} (custId ${result.newCustIds?.[0]})`
  )
  return userName
}
