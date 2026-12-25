import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckIcon, ClipboardCopyIcon } from '@radix-ui/react-icons'
import { formatPoints, type SuperSummary } from '@shared/abnormalBet'

import { Card } from '@renderer/components/Panel'
import { Button } from '@renderer/components/ui/button'
import { copyTable } from '@renderer/lib/clipboard'

const HEAD_CLASS =
  'whitespace-nowrap border border-[#2d4f7c] bg-[#3f6aa1] px-3 py-1.5 text-[11px] font-semibold text-white'
const CELL_CLASS = 'border border-slate-200 px-3 py-1.5'

export default function SuperSummaryCard({ summary }: { summary: SuperSummary }) {
  const { t } = useTranslation('layout', { keyPrefix: 'abnormal_bet_page' })
  const [copied, setCopied] = useState(false)

  useEffect(() => setCopied(false), [summary])

  const handleCopy = async () => {
    if (!summary.rows.length) return
    await copyTable(
      [
        ...summary.rows.map((row, index) => [
          index + 1,
          row.superName,
          row.count,
          formatPoints(row.stake)
        ]),
        ['', t('summary_total'), summary.count, formatPoints(summary.stake)]
      ],
      ['#', t('summary_col_super'), t('summary_col_count'), t('summary_col_points')]
    )
    setCopied(true)
  }

  return (
    <Card
      title={t('summary_title')}
      description={t('summary_desc', {
        supers: summary.rows.length,
        count: summary.count,
        points: formatPoints(summary.stake)
      })}
      extra={
        summary.rows.length > 0 && (
          <Button variant="ghost" size="sm" onClick={handleCopy} className="h-8 px-2">
            {copied ? <CheckIcon /> : <ClipboardCopyIcon />}
            {t(copied ? 'copied' : 'copy_summary')}
          </Button>
        )
      }
    >
      {!summary.rows.length ? (
        <p className="py-4 text-center text-[12px] text-slate-400">{t('summary_empty')}</p>
      ) : (
        <div className="custom-scrollbar max-h-[40vh] overflow-auto rounded-md border border-slate-300">
          <table className="w-full border-collapse text-[12px] text-text-default">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={`${HEAD_CLASS} w-12 text-center`}>#</th>
                <th className={`${HEAD_CLASS} text-left`}>{t('summary_col_super')}</th>
                <th className={`${HEAD_CLASS} text-right`}>{t('summary_col_count')}</th>
                <th className={`${HEAD_CLASS} text-right`}>{t('summary_col_points')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row, index) => (
                <tr key={row.superName} className="even:bg-slate-50 hover:bg-amber-50">
                  <td className={`${CELL_CLASS} text-center tabular-nums text-slate-500`}>
                    {index + 1}
                  </td>
                  <td className={`${CELL_CLASS} font-medium`}>{row.superName}</td>
                  <td className={`${CELL_CLASS} text-right tabular-nums`}>{row.count}</td>
                  <td className={`${CELL_CLASS} text-right tabular-nums`}>
                    {formatPoints(row.stake)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0">
              <tr className="bg-red-50 font-bold text-red-700">
                <td className={CELL_CLASS} colSpan={2}>
                  {t('summary_total')}
                </td>
                <td className={`${CELL_CLASS} text-right tabular-nums`}>{summary.count}</td>
                <td className={`${CELL_CLASS} text-right tabular-nums`}>
                  {formatPoints(summary.stake)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  )
}
