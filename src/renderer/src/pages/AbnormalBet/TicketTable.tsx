import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeftIcon, ChevronRightIcon } from '@radix-ui/react-icons'
import { type CancelledTicket, isAbnormal, toDayFirst } from '@shared/abnormalBet'

import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'

const PAGE_SIZE = 100

const HEAD_CLASS =
  'sticky top-0 z-10 whitespace-nowrap border border-[#2d4f7c] bg-[#3f6aa1] px-2 py-1.5 text-center text-[11px] font-semibold text-white'
const CELL_CLASS = 'border border-slate-200 px-2 py-1.5 align-top'

const statusClass = (ticket: CancelledTicket) =>
  isAbnormal(ticket)
    ? 'text-red-600'
    : /reject/i.test(ticket.status)
      ? 'text-orange-600'
      : /refund/i.test(ticket.status)
        ? 'text-violet-600'
        : 'text-slate-700'

export default function TicketTable({ tickets }: { tickets: CancelledTicket[] }) {
  const { t } = useTranslation('layout', { keyPrefix: 'abnormal_bet_page' })
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(tickets.length / PAGE_SIZE))

  useEffect(() => {
    if (page >= pages) setPage(pages - 1)
  }, [page, pages])

  if (!tickets.length) {
    return <p className="py-6 text-center text-[12px] text-slate-400">{t('table_empty')}</p>
  }

  const start = page * PAGE_SIZE
  const visible = tickets.slice(start, start + PAGE_SIZE)

  return (
    <div className="flex flex-col gap-2">
      <div className="custom-scrollbar max-h-[65vh] overflow-auto rounded-md border border-slate-300">
        <table className="w-full border-collapse text-[12px] text-text-default">
          <thead>
            <tr>
              <th className={HEAD_CLASS}>#</th>
              <th className={HEAD_CLASS}>{t('col_super')}</th>
              <th className={HEAD_CLASS}>{t('col_member')}</th>
              <th className={HEAD_CLASS}>{t('col_trans_time')}</th>
              <th className={HEAD_CLASS}>{t('col_choice')}</th>
              <th className={HEAD_CLASS}>{t('col_odds')}</th>
              <th className={HEAD_CLASS}>{t('col_stake')}</th>
              <th className={HEAD_CLASS}>{t('col_status')}</th>
              <th className={HEAD_CLASS}>{t('col_platform')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((ticket, index) => (
              <tr
                key={`${ticket.superName}:${ticket.refNo}`}
                className={cn(
                  'even:bg-slate-50 hover:bg-amber-50',
                  isAbnormal(ticket) && 'bg-red-50/60 even:bg-red-50'
                )}
              >
                <td className={`${CELL_CLASS} text-center tabular-nums text-slate-500`}>
                  {start + index + 1}
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-center font-medium`}>
                  {ticket.superName}
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-center`}>{ticket.member}</td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-center tabular-nums`}>
                  <div className="text-slate-500">Ref No: {ticket.refNo}</div>
                  <div>{toDayFirst(ticket.transTime)}</div>
                </td>
                <td className={`${CELL_CLASS} min-w-[16rem] text-right`}>
                  <div
                    className={cn(
                      'font-semibold',
                      ticket.side === 'favorite' ? 'text-red-600' : 'text-blue-700'
                    )}
                  >
                    {ticket.selection}
                  </div>
                  <div className="font-semibold text-slate-700">{ticket.betType}</div>
                  <div className="text-slate-600">{ticket.match}</div>
                  <div className="text-slate-500">
                    <span className="font-medium">{ticket.sport}</span>
                    {ticket.league && <span> {ticket.league}</span>}
                  </div>
                  <div className="tabular-nums text-slate-400">{toDayFirst(ticket.eventDate)}</div>
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-right tabular-nums`}>
                  <div
                    className={cn(
                      'font-semibold',
                      ticket.odds.startsWith('-') ? 'text-red-600' : 'text-blue-700'
                    )}
                  >
                    {ticket.odds}
                  </div>
                  <div className="text-[11px] text-slate-500">{ticket.oddsType}</div>
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-right tabular-nums`}>
                  {ticket.stake}
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-center`}>
                  <div className={cn('font-semibold', statusClass(ticket))}>{ticket.status}</div>
                  <div className="text-blue-700">{ticket.ip}</div>
                  <div className="text-slate-500">{ticket.country}</div>
                </td>
                <td className={`${CELL_CLASS} whitespace-nowrap text-center`}>{ticket.platform}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="tabular-nums">
          {t('table_range', {
            from: start + 1,
            to: start + visible.length,
            total: tickets.length
          })}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPage((prev) => prev - 1)}
              disabled={page === 0}
              className="h-7 w-7 px-0"
            >
              <ChevronLeftIcon />
            </Button>
            <span className="tabular-nums">
              {page + 1}/{pages}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPage((prev) => prev + 1)}
              disabled={page >= pages - 1}
              className="h-7 w-7 px-0"
            >
              <ChevronRightIcon />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
