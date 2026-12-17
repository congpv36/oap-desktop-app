import type { DownlineRole } from '@shared/withdrawClose'

import type { AgentSession } from '../createAccount/threeInOne/auth'

const ACCOUNT_LIST_PAGE = 'Admin/Account/AccountList.aspx'
const LOGOUT_PAGE = 'Main/LogOut.aspx'
const CLOSED_STATUS = 2
const SORT_ORDER = '4'
const ALL_MEMBER_TYPES = '255'
const MAX_PAGES = 100

export type AccountType = 'MA' | 'AG' | 'MEM'

export const ROLE_OF_TYPE: Record<AccountType, DownlineRole> = {
  MA: 'master',
  AG: 'agent',
  MEM: 'member'
}

interface AccountListRow {
  AccountName: string
  ParentName: string
  UplineName?: string
  UserRole: string
  CreditLimit: number
  Status: number
}

type PageInfo = [{ PageNow: string }, { PageMax: string }, { Order: string }]

export interface AccountRow {
  username: string
  parent: string
  upline: string
  type: string
  credit: number
  closed: boolean
}

export class DuplicateMasterError extends Error {
  constructor(master: string, count: number) {
    super(
      `Found ${count} master accounts for "${master}", please check the master account name (more than 1 master exists)`
    )
    this.name = 'DuplicateMasterError'
  }
}

const listUrl = ({ origin }: AgentSession) => `${origin}${ACCOUNT_LIST_PAGE}`

const sameName = (left: string | undefined, right: string) =>
  (left ?? '').toLowerCase() === right.toLowerCase()

const post = async (site: AgentSession, data: Record<string, string>) => {
  const url = listUrl(site)
  const response = await site.session.request(url, {
    method: 'POST',
    followRedirects: false,
    headers: {
      accept: '*/*',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-requested-with': 'XMLHttpRequest',
      origin: new URL(url).origin,
      referer: url
    },
    body: new URLSearchParams(data).toString()
  })
  if (response.status !== 200) {
    throw new Error(`Account list request failed (HTTP ${response.status}), please login again`)
  }
  return response.text.trim()
}

export const openAccountList = async (site: AgentSession) => {
  const page = await site.session.getPage(listUrl(site), `${site.origin}Main/Main.aspx`)
  const path = new URL(page.url).pathname
  if (/NoAccess\.aspx/i.test(path)) {
    throw new Error('This account has no permission to open the account list')
  }
  if (!/AccountList\.aspx/i.test(path)) {
    throw new Error(`Cannot open the account list page (landed on ${path})`)
  }
}

const toRow = (item: AccountListRow): AccountRow => ({
  username: item.AccountName,
  parent: item.ParentName,
  upline: item.UplineName ?? '',
  type: item.UserRole,
  credit: Number(item.CreditLimit) || 0,
  closed: Number(item.Status) === CLOSED_STATUS
})

const parsePage = (text: string, username: string, type: AccountType) => {
  try {
    const [rows, info] = JSON.parse(text) as [AccountListRow[], PageInfo]
    if (!Array.isArray(rows) || !Array.isArray(info)) throw new Error('bad shape')
    return { rows, pageMax: Number(info[1]?.PageMax) || 0 }
  } catch {
    throw new Error(
      `Cannot read the ${type} list of ${username} (${text.slice(0, 80) || 'empty response'})`
    )
  }
}

export const searchAccounts = async (site: AgentSession, username: string, type: AccountType) => {
  const found: AccountRow[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const text = await post(site, {
      type: 'select',
      pagenow: String(page),
      order: SORT_ORDER,
      username,
      mgname: '',
      utype: type,
      mtype: ALL_MEMBER_TYPES,
      nname: '',
      curr: '',
      ty: 'search'
    })
    const { rows, pageMax } = parsePage(text, username, type)
    found.push(...rows.map(toRow).filter((row) => row.type === type))
    if (page + 1 >= pageMax) break
  }
  return found
}

export const findMaster = async (site: AgentSession, master: string) => {
  const rows = await searchAccounts(site, master, 'MA')
  if (rows.length > 1) throw new DuplicateMasterError(master, rows.length)
  const [row] = rows
  return row && sameName(row.username, master) ? row : null
}

export const listMembers = async (site: AgentSession, master: string) =>
  (await searchAccounts(site, master, 'MEM')).filter((row) => sameName(row.upline, master))

export const listAgents = async (site: AgentSession, master: string) =>
  (await searchAccounts(site, master, 'AG')).filter((row) => sameName(row.parent, master))

const expectYes = (answer: string, step: string) => {
  if (answer === 'yes') return
  if (answer === 'p2w') {
    throw new Error(`${step}: the site asks for the second password verification`)
  }
  throw new Error(`${step}: failed (${answer.slice(0, 80) || 'empty response'})`)
}

export const closeAccount = async (site: AgentSession, row: AccountRow) => {
  const answer = await post(site, {
    type: 'status',
    parname: row.parent,
    username: row.username,
    status: String(CLOSED_STATUS)
  })
  expectYes(answer, `Close ${row.username}`)
}

export const clearCredit = async (site: AgentSession, row: AccountRow) => {
  const answer = await post(site, {
    type: 'creditlimit',
    parname: row.parent,
    username: row.username,
    creditlimit: '0'
  })
  expectYes(answer, `Set credit of ${row.username} to 0`)
}

export const logout = async (site: AgentSession) => {
  await site.session.getPage(`${site.origin}${LOGOUT_PAGE}`, `${site.origin}Main/Main.aspx`)
}
