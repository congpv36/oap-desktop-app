import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DownloadIcon, ExternalLinkIcon, ReloadIcon } from '@radix-ui/react-icons'
import {
  ABNORMAL_BET_CHANNEL,
  type AbnormalExportInput,
  type AbnormalExportResult
} from '@shared/abnormalBet'

import { Button } from '@renderer/components/ui/button'

export default function ExportFileButton({
  disabled,
  buildInput
}: {
  disabled: boolean
  buildInput: () => AbnormalExportInput
}) {
  const { t } = useTranslation('layout', { keyPrefix: 'abnormal_bet_page' })
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ path: string; count: number } | null>(null)
  const [error, setError] = useState('')

  const handleExport = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result: AbnormalExportResult = await window.electron.ipcRenderer.invoke(
        ABNORMAL_BET_CHANNEL.exportFile,
        buildInput()
      )
      if (result.canceled) return
      if (!result.success || !result.path) {
        setError(result.message || t('export_failed'))
        return
      }
      setSaved({ path: result.path, count: result.count ?? 0 })
    } finally {
      setBusy(false)
    }
  }

  const handleShow = () => {
    if (saved) window.electron.ipcRenderer.invoke(ABNORMAL_BET_CHANNEL.showFile, saved.path)
  }

  return (
    <div className="relative">
      <Button
        size="sm"
        onClick={handleExport}
        disabled={disabled || busy}
        className="h-8 text-[12px]"
      >
        {busy ? <ReloadIcon className="animate-spin" /> : <DownloadIcon />}
        {t(busy ? 'exporting_file' : 'export_file')}
      </Button>
      {saved && (
        <div className="absolute right-0 top-full z-20 mt-1 flex w-max max-w-[min(36rem,70vw)] items-center gap-2 rounded bg-white/95 text-[11px]">
          <span className="truncate text-emerald-600" title={saved.path}>
            {t('export_saved', { count: saved.count })}: {saved.path}
          </span>
          <button
            type="button"
            onClick={handleShow}
            className="flex shrink-0 items-center gap-1 text-main-color hover:underline"
          >
            <ExternalLinkIcon className="size-3" />
            {t('open_folder')}
          </button>
        </div>
      )}
      {error && (
        <span className="absolute right-0 top-full z-20 mt-1 w-max max-w-[min(36rem,70vw)] rounded bg-white/95 text-[11px] text-red-500">
          {error}
        </span>
      )}
    </div>
  )
}
