import { initReactI18next } from 'react-i18next'
import LAYOUT_EN from '@renderer/locales/en/layout.json'
import LAYOUT_VI from '@renderer/locales/vi/layout.json'
import LAYOUT_ZH from '@renderer/locales/zh/layout.json'
import i18n from 'i18next'

export const resources = {
  en: {
    layout: LAYOUT_EN
  },
  vi: {
    layout: LAYOUT_VI
  },
  zh: {
    layout: LAYOUT_ZH
  }
}
export const defaultNS = 'layout'

export type Language = keyof typeof resources

export const LANGUAGES: { code: Language; label: string; short: string }[] = [
  { code: 'vi', label: 'Tiếng Việt', short: 'VI' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'zh', label: '中文', short: '中' }
]

const LANGUAGE_KEY = 'language'
const DEFAULT_LANGUAGE: Language = 'en'

const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && value in resources

const readLanguage = (): Language => {
  const saved = localStorage.getItem(LANGUAGE_KEY)
  return isLanguage(saved) ? saved : DEFAULT_LANGUAGE
}

export const setLanguage = (lng: Language) => {
  localStorage.setItem(LANGUAGE_KEY, lng)
  i18n.changeLanguage(lng)
}

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
})

window.addEventListener('storage', (e) => {
  if (e.key === LANGUAGE_KEY && isLanguage(e.newValue) && e.newValue !== i18n.language) {
    i18n.changeLanguage(e.newValue)
  }
})

i18n.use(initReactI18next).init({
  resources,
  lng: readLanguage(),
  ns: ['layout'],
  fallbackLng: 'en',
  defaultNS,
  interpolation: {
    escapeValue: false
  }
})

export default i18n
