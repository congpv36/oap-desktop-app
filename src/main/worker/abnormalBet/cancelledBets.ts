import {
  CANCELLED_PRODUCTS,
  CANCELLED_STATUSES,
  type CancelledBetsFilter,
  type CancelledTicket,
  dateRangeValue,
  isAbnormal,
  parseSiteDate,
  resolveDateRange
} from '@shared/abnormalBet'

import { FieldError } from '../createAccount/errors'
import { decodeHtml, type HttpResponse, HttpSession, readInput } from '../createAccount/http'
import { think } from '../createAccount/pacing'
import { login } from '../createAccount/viva88/auth'
import { isVerifyPage, verifySecurityCodePage } from '../createAccount/viva88/securityCode'

const INDEX_PATH = '/tickets/CancelledBets/Index'
const PRODUCT_IDS = CANCELLED_PRODUCTS.map((item) => item.id).join(',')
const STATUS_IDS = CANCELLED_STATUSES.map((item) => item.id).join(',')
const PAGE_SIZE = 50
const MAX_PAGES = 400

export interface CancelledBetsReport {
  fromDate: string
  toDate: string
  checked: number
  tickets: CancelledTicket[]
}

const text = (html = '') =>
  decodeHtml(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()

const firstByClass = (html: string, className: string) => {
  const pattern = new RegExp(
    `<(\\w+)[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>([\\s\\S]*?)</\\1>`,
    'i'
  )
  return text(html.match(pattern)?.[2])
}

const allByClass = (html: string, className: string) => {
  const pattern = new RegExp(
    `<(\\w+)[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>([\\s\\S]*?)</\\1>`,
    'gi'
  )
  return [...html.matchAll(pattern)].map((match) => text(match[2])).filter(Boolean)
}

const readCells = (row: string) =>
  [...row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)].map(([, attributes, body]) => ({
    className: attributes.match(/class="([^"]*)"/i)?.[1] ?? '',
    body
  }))

const cellByClass = (cells: ReturnType<typeof readCells>, className: string) =>
  cells.find((cell) => cell.className.split(/\s+/).includes(className))?.body ?? ''

const readSelections = (choice: string) => {
  const blocks = choice.split(/<div class=['"](?=void|reject|refund|running|accept)/i).slice(1)
  const parts = blocks.length ? blocks : [choice]
  return parts.map((block) => {
    const pick = block.match(/<span class="(underdog|favorite)[^"]*">([\s\S]*?)<div/i)
    return {
      side: pick?.[1]?.toLowerCase() ?? '',
      selection: text(pick?.[2]),
      betType: firstByClass(block, 'bettype'),
      match: allByClass(block, 'match')[0]?.replace(/\s*-\s*vs\s*-\s*/i, ' vs ') ?? '',
      sport: firstByClass(block, 'sport'),
      league: firstByClass(block, 'leagueName'),
      eventDate: firstByClass(block, 'event-date')
    }
  })
}

const join = (values: string[]) => [...new Set(values.filter(Boolean))].join(' | ')

export const parseTickets = (html: string, superName: string) => {
  const rows = [...html.matchAll(/<tr id="r(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi)]
  return rows.map(([, refNo, row]): CancelledTicket => {
    const cells = readCells(row)
    const trans = cellByClass(cells, 'trans-block')
    const odds = cellByClass(cells, 'odds-block')
    const status = cellByClass(cells, 'status-block')
    const selections = readSelections(cellByClass(cells, 'choice-block'))
    return {
      superName,
      refNo,
      member: text(cells[1]?.body),
      transTime: text(trans).replace(new RegExp(`^Ref No:\\s*${refNo}\\s*`, 'i'), ''),
      selection: join(selections.map((item) => item.selection)),
      betType: join(selections.map((item) => item.betType)),
      match: join(selections.map((item) => item.match)),
      sport: join(selections.map((item) => item.sport)),
      league: join(selections.map((item) => item.league)),
      eventDate: join(selections.map((item) => item.eventDate)),
      odds: text(odds.replace(/<span class="oddstype"[\s\S]*?<\/span>/i, '')),
      oddsType: firstByClass(odds, 'oddstype'),
      stake: text(cellByClass(cells, 'stake-block')),
      side: selections.length === 1 ? selections[0].side : '',
      status: firstByClass(status, 'status'),
      ip: firstByClass(status, 'iplink'),
      country: firstByClass(status, 'country'),
      platform: text(cellByClass(cells, 'platform-block'))
    }
  })
}

const readTotal = (html: string) => {
  const value = html.match(/id="betlist-pager"[^>]*data-totalrecords="(\d+)"/i)?.[1]
  return value === undefined ? null : Number(value)
}

const ensureTicketPage = (page: HttpResponse, origin: string, loginName: string) => {
  if (new URL(page.url).origin !== origin || !/CancelledBets/i.test(page.url)) {
    throw new Error(`${loginName}: cannot open Cancelled Bets (session redirected)`)
  }
}

const openIndex = async (
  session: HttpSession,
  origin: string,
  loginName: string,
  securityCode: string
) => {
  const url = `${origin}${INDEX_PATH}`
  let page = await session.getPage(url, `${origin}/main/`)
  if (isVerifyPage(page)) {
    if (!securityCode) {
      throw new FieldError('securityCode', `${loginName}: security code is required`)
    }
    await verifySecurityCodePage(session, origin, page, securityCode)
    page = await session.getPage(url, `${origin}/main/`)
  }
  ensureTicketPage(page, origin, loginName)
  return page
}

export const fetchCancelledBets = async (
  session: HttpSession,
  origin: string,
  loginName: string,
  securityCode: string,
  filter: CancelledBetsFilter,
  isStopped: () => boolean
): Promise<CancelledBetsReport> => {
  const index = await openIndex(session, origin, loginName, securityCode)
  const today = readInput(index.text, 'from-date') ?? ''
  if (!parseSiteDate(today)) {
    throw new Error(`${loginName}: cannot read site date from Cancelled Bets`)
  }
  const { fromDate, toDate } = resolveDateRange(filter, today)
  const label = fromDate === toDate ? fromDate : `${fromDate}-${toDate}`

  const tickets: CancelledTicket[] = []
  let checked = 0
  for (let pageIndex = 1; pageIndex <= MAX_PAGES; pageIndex++) {
    if (isStopped()) break
    await think()
    const query = new URLSearchParams({
      IsFilterVisible: 'true',
      ProductIds: PRODUCT_IDS,
      StatusIds: STATUS_IDS,
      FromDate: fromDate,
      ToDate: toDate,
      UserSelectedDateRangeOption: String(dateRangeValue(filter.range)),
      PageIndex: String(pageIndex),
      PageSize: String(PAGE_SIZE)
    })
    const page = await session.getPage(`${origin}${INDEX_PATH}?${query}`, index.url)
    ensureTicketPage(page, origin, loginName)

    const rows = parseTickets(page.text, loginName)
    checked += rows.length
    tickets.push(...rows.filter(isAbnormal))

    const total = readTotal(page.text) ?? checked
    console.log(
      `[AbnormalBet:VIVA88] ${loginName} ${label} page ${pageIndex}: ${rows.length} rows (${checked}/${total})`
    )
    if (!rows.length || checked >= total) break
  }

  return { fromDate, toDate, checked, tickets }
}

export const checkCancelledBets = async (
  loginName: string,
  password: string,
  securityCode: string,
  filter: CancelledBetsFilter,
  isStopped: () => boolean
): Promise<CancelledBetsReport> => {
  const session = new HttpSession()
  const { origin } = await login(session, loginName, password)
  await think()
  return fetchCancelledBets(session, origin, loginName, securityCode, filter, isStopped)
}
