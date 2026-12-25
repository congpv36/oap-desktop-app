export const MAX_ABNORMAL_SUPERS = 100

export const SITE_UTC_OFFSET_HOURS = -4

export const ABNORMAL_BET_CHANNEL = {
  start: 'AbnormalBet:Start',
  stop: 'AbnormalBet:Stop',
  status: 'AbnormalBet:Status',
  exportFile: 'AbnormalBet:ExportFile',
  showFile: 'AbnormalBet:ShowFile'
} as const

export type AbnormalSuperStatus = 'pending' | 'processing' | 'done' | 'failed' | 'stopped'

export interface AbnormalSuper {
  id: string
  loginName: string
  password: string
  securityCode: string
}

export const CANCELLED_PRODUCTS = [
  { id: 1, label: 'Sportsbook' },
  { id: 3, label: 'Number Game' },
  { id: 28, label: 'Lottery' },
  { id: 63, label: 'Sports Lottery' },
  { id: 8, label: 'RNG Keno' },
  { id: 40, label: 'Table Game' },
  { id: 5, label: 'Virtual Sports' },
  { id: 38, label: 'Virtual Games' }
] as const

export const CANCELLED_STATUSES = [
  { id: 102, label: 'Void' },
  { id: 101, label: 'Reject' },
  { id: 103, label: 'Refund' }
] as const

export const DATE_RANGES = [
  { key: 'yesterday', value: 1 },
  { key: 'specific', value: 7 }
] as const

export type DateRangeKey = (typeof DATE_RANGES)[number]['key']

export const DEFAULT_DATE_RANGE: DateRangeKey = 'yesterday'

export interface CancelledBetsFilter {
  range: DateRangeKey
  fromDate: string
  toDate: string
}

export const defaultFilter = (): CancelledBetsFilter => ({
  range: DEFAULT_DATE_RANGE,
  fromDate: '',
  toDate: ''
})

export interface AbnormalBetPayload {
  supers: AbnormalSuper[]
  filter: CancelledBetsFilter
}

export interface CancelledTicket {
  superName: string
  refNo: string
  member: string
  transTime: string
  selection: string
  betType: string
  match: string
  sport: string
  league: string
  eventDate: string
  odds: string
  oddsType: string
  stake: string
  side: string
  status: string
  ip: string
  country: string
  platform: string
}

export interface AbnormalSuperEvent {
  id: string
  status: AbnormalSuperStatus
  fromDate?: string
  toDate?: string
  checked?: number
  tickets?: CancelledTicket[]
  message?: string
  retryable?: boolean
}

export interface AbnormalBetResult {
  success: boolean
  stopped?: boolean
  message?: string
}

export interface AbnormalSummaryLabels {
  sheet: string
  superName: string
  count: string
  points: string
  total: string
}

export interface AbnormalExportInput {
  rangeLabel: string
  tickets: CancelledTicket[]
  summaryLabels?: AbnormalSummaryLabels
}

export interface AbnormalExportResult {
  success: boolean
  canceled?: boolean
  path?: string
  count?: number
  message?: string
}

export const TICKET_COLUMNS: { key: keyof CancelledTicket; label: string }[] = [
  { key: 'superName', label: 'Super' },
  { key: 'member', label: 'Member' },
  { key: 'refNo', label: 'Ref No' },
  { key: 'transTime', label: 'Trans.Time' },
  { key: 'selection', label: 'Choice' },
  { key: 'betType', label: 'Bet Type' },
  { key: 'match', label: 'Match' },
  { key: 'sport', label: 'Sport' },
  { key: 'league', label: 'League' },
  { key: 'eventDate', label: 'Event Date' },
  { key: 'odds', label: 'Odds' },
  { key: 'oddsType', label: 'Odds Type' },
  { key: 'stake', label: 'Stake' },
  { key: 'status', label: 'Status' },
  { key: 'ip', label: 'IP' },
  { key: 'country', label: 'Country' },
  { key: 'platform', label: 'Platform' }
]

const DATE_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/
const DAY_MS = 86_400_000

const pad = (value: number) => String(value).padStart(2, '0')

const formatDate = (date: Date) =>
  `${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/${date.getUTCFullYear()}`

export const parseSiteDate = (value: string) => {
  const match = value.match(DATE_PATTERN)
  if (!match) return null
  const [, month, day, year] = match.map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null
}

export const siteToday = (now = Date.now()) =>
  formatDate(new Date(now + SITE_UTC_OFFSET_HOURS * 3_600_000))

export const isoToSiteDate = (iso: string) => {
  const [year, month, day] = iso.split('-')
  return year && month && day ? `${month}/${day}/${year}` : ''
}

export const siteDateToIso = (value: string) => {
  const date = parseSiteDate(value)
  return date ? date.toISOString().slice(0, 10) : ''
}

export const dateRangeValue = (range: DateRangeKey) =>
  DATE_RANGES.find((item) => item.key === range)?.value ?? 1

export const resolveDateRange = (filter: CancelledBetsFilter, today: string) => {
  const base = parseSiteDate(today)
  if (!base) throw new Error(`Invalid site date ${today}`)
  const shift = (days: number) => formatDate(new Date(base.getTime() + days * DAY_MS))
  if (filter.range === 'specific') return { fromDate: filter.fromDate, toDate: filter.toDate }
  return { fromDate: shift(-1), toDate: shift(-1) }
}

export const formatRange = (fromDate: string, toDate: string) =>
  fromDate === toDate ? fromDate : `${fromDate} - ${toDate}`

export const filterError = (filter: CancelledBetsFilter) => {
  if (!DATE_RANGES.some((item) => item.key === filter?.range)) return 'invalid_range'
  if (filter.range !== 'specific') return null
  const from = parseSiteDate(filter.fromDate)
  const to = parseSiteDate(filter.toDate)
  if (!from || !to) return 'missing_dates'
  if (from > to) return 'invalid_dates'
  return null
}

export const toDayFirst = (text: string) =>
  text.replace(
    /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
    (_, month, day, year) => `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`
  )

export const isAbnormal = (ticket: CancelledTicket) => /abnormal/i.test(ticket.status)

export const parseStake = (text: string) => {
  const value = Number(String(text ?? '').replace(/[,\s]/g, ''))
  return Number.isFinite(value) ? value : 0
}

export const formatPoints = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 2 })

export interface SuperSummaryRow {
  superName: string
  count: number
  stake: number
}

export interface SuperSummary {
  rows: SuperSummaryRow[]
  count: number
  stake: number
}

export const summarizeBySuper = (tickets: CancelledTicket[]): SuperSummary => {
  const bySuper = new Map<string, SuperSummaryRow>()
  tickets.filter(isAbnormal).forEach((ticket) => {
    const row = bySuper.get(ticket.superName) ?? { superName: ticket.superName, count: 0, stake: 0 }
    row.count++
    row.stake += parseStake(ticket.stake)
    bySuper.set(ticket.superName, row)
  })
  const rows = [...bySuper.values()]
  return {
    rows,
    count: rows.reduce((sum, row) => sum + row.count, 0),
    stake: rows.reduce((sum, row) => sum + row.stake, 0)
  }
}
