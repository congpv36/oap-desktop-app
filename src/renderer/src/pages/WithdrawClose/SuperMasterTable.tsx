import { useTranslation } from 'react-i18next'
import { parseMasterNames, superKey } from '@renderer/pages/WithdrawClose/MasterLogList'
import { MAX_WITHDRAW_SUPERS } from '@shared/withdrawClose'

import { controlClass } from '@renderer/components/Panel'
import type { SuperCredentialRow } from '@renderer/lib/superList'
import { cn } from '@renderer/lib/utils'

const HEAD_CLASS =
  'sticky top-0 z-10 whitespace-nowrap border-b border-border-default bg-slate-100 px-2 py-1.5 text-left text-[11px] font-semibold text-slate-600'

export default function SuperMasterTable({
  supers,
  masters,
  disabled,
  onChange
}: {
  supers: SuperCredentialRow[]
  masters: Record<string, string>
  disabled: boolean
  onChange: (key: string, value: string) => void
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'withdraw_close_page' })

  if (!supers.length) {
    return (
      <p className="rounded-md border border-dashed border-border-default px-3 py-4 text-center text-[11px] text-slate-400">
        {t('master_table_empty')}
      </p>
    )
  }

  return (
    <div className="custom-scrollbar max-h-[45vh] overflow-auto rounded-md border border-border-default">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <th className={`${HEAD_CLASS} w-8 text-center`}>#</th>
            <th className={`${HEAD_CLASS} w-32`}>{t('master_col_super')}</th>
            <th className={HEAD_CLASS}>
              {t('account')}
              <span className="ml-0.5 text-red-500">*</span>
            </th>
            <th className={`${HEAD_CLASS} w-12 text-right`}>{t('master_col_count')}</th>
          </tr>
        </thead>
        <tbody>
          {supers.map((superRow, index) => {
            const key = superKey(superRow)
            const value = masters[key] ?? ''
            const count = parseMasterNames(value).length
            return (
              <tr key={superRow.id} className="border-b border-slate-100 last:border-0">
                <td className="px-2 py-1 text-center align-top tabular-nums text-slate-500">
                  {index + 1}
                </td>
                <td className="break-all px-2 py-1.5 align-top font-mono text-xs font-medium">
                  {superRow.loginName}
                </td>
                <td className="px-2 py-1 align-top">
                  {superRow.error ? (
                    <span className="text-[11px] text-red-600">
                      {t(`super_error_${superRow.error}`, { max: MAX_WITHDRAW_SUPERS })}
                    </span>
                  ) : (
                    <textarea
                      value={value}
                      onChange={(e) => onChange(key, e.target.value)}
                      placeholder={t('master_input_placeholder')}
                      disabled={disabled}
                      spellCheck={false}
                      rows={1}
                      className={cn(
                        controlClass,
                        'custom-scrollbar h-auto min-h-8 resize-y py-1.5 font-mono text-xs leading-5 disabled:bg-slate-50 disabled:text-slate-500'
                      )}
                    />
                  )}
                </td>
                <td
                  className={cn(
                    'px-2 py-1.5 text-right align-top tabular-nums',
                    count ? 'font-semibold text-main-color' : 'text-slate-400'
                  )}
                >
                  {count}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
