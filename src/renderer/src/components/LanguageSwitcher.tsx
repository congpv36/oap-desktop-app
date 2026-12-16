import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckIcon, ChevronDownIcon, GlobeIcon } from '@radix-ui/react-icons'
import { LANGUAGES, setLanguage } from '@renderer/i18n/i18n'
import clsx from 'clsx'

type Props = {
  className?: string
}

const LanguageSwitcher = ({ className }: Props) => {
  const { t, i18n } = useTranslation('layout')
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const current = LANGUAGES.find((lang) => lang.code === i18n.language) ?? LANGUAGES[0]

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <button
        type="button"
        title={t('language')}
        aria-label={t('language')}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-gray-500 transition-colors hover:bg-hover-default hover:text-text-default"
        onClick={() => setOpen((prev) => !prev)}
      >
        <GlobeIcon className="size-4" />
        <span>{current.short}</span>
        <ChevronDownIcon className={clsx('size-3.5 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label={t('language')}
          className="absolute right-0 top-full z-50 mt-1 min-w-40 list-none rounded-lg border border-border-default bg-white p-1 shadow-lg"
        >
          {LANGUAGES.map((lang) => {
            const selected = lang.code === current.code
            return (
              <li key={lang.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={clsx(
                    'flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-gray-100',
                    selected ? 'font-semibold text-main-color' : 'text-text-default'
                  )}
                  onClick={() => {
                    setLanguage(lang.code)
                    setOpen(false)
                  }}
                >
                  <span>{lang.label}</span>
                  {selected && <CheckIcon className="size-4" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default LanguageSwitcher
