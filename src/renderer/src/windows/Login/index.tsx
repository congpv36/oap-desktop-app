import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Cross2Icon } from '@radix-ui/react-icons'
import LoadingLogin from '@renderer/windows/Login/LoadingLogin'
import LoadingUpdateApp from '@renderer/windows/Login/LoadingUpdateApp'

import LanguageSwitcher from '@renderer/components/LanguageSwitcher'
import { Checkbox } from '@renderer/components/ui/checkbox'
import Eye from '@renderer/icons/eye'
import EyeSlash from '@renderer/icons/eye-slash'

export default function Login() {
  const { t } = useTranslation('layout', { keyPrefix: 'login_page' })
  const isAttemptingLogin = useRef(false)

  const [loadingLogin, setLoadingLogin] = useState(false)
  const [loadingUpdateApp, setLoadingUpdateApp] = useState(false)

  const [username, setUserName] = useState<string>('')
  const [password, setPassword] = useState<string>('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)

  const [errorMessage, setErrorMessage] = useState<string>('')
  const [isSaveLogin, setIsSaveLogin] = useState<boolean>(() => {
    const savedState = localStorage.getItem('isSaveLogin')
    return savedState !== null ? JSON.parse(savedState) : false
  })

  useEffect(() => {
    localStorage.setItem('isSaveLogin', JSON.stringify(isSaveLogin))

    if (isSaveLogin) {
      const savedUserName = localStorage.getItem('username')
      const savedPassword = localStorage.getItem('password')
      if (savedUserName && savedPassword) {
        setUserName(savedUserName)
        setPassword(savedPassword)
      }
    } else {
      localStorage.removeItem('username')
      localStorage.removeItem('password')
    }
  }, [isSaveLogin])

  const CloseLoginWindow = useCallback(() => {
    window.electron.ipcRenderer.send('CloseLoginWindow')
  }, [])

  const handleLogin = useCallback(() => {
    if (isAttemptingLogin.current) return

    setErrorMessage('')

    if (!username || !password) {
      setErrorMessage(t('required'))
      return
    }

    setLoadingLogin(true)
    isAttemptingLogin.current = true
    window.electron.ipcRenderer.send('AttemptLogin', { username, password })

    window.electron.ipcRenderer.once('LoginResult', (_event, { success, message, data }) => {
      setLoadingLogin(false)
      isAttemptingLogin.current = false
      if (success) {
        const profile = {
          username: username,
          password: password,
          isTrialAccount: data?.account?.isTrialAccount || false
        }

        localStorage.setItem('profile', JSON.stringify(profile))
        localStorage.setItem('version', data?.version || '')
        if (isSaveLogin) {
          localStorage.setItem('username', username)
          localStorage.setItem('password', password)
        } else {
          localStorage.removeItem('username')
          localStorage.removeItem('password')
          localStorage.removeItem('expiredDate')
        }
      } else {
        setErrorMessage(message || t('failed'))
        localStorage.removeItem('profile')
      }
    })
  }, [username, password, isSaveLogin, t])

  useEffect(() => {
    const showLoading = () => setLoadingUpdateApp(true)
    window.electron.ipcRenderer.on('show-loading', showLoading)
    return () => {
      window.electron.ipcRenderer.removeAllListeners('show-loading')
    }
  }, [])

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      handleLogin()
    },
    [handleLogin]
  )

  const inputWrapperClass =
    'flex h-11 items-center rounded-lg border border-border-default bg-white transition-colors focus-within:border-main-color focus-within:ring-4 focus-within:ring-main-color/10'

  const appName = import.meta.env.VITE_BUILD_TARGET

  return (
    <div className="relative flex h-full overflow-hidden border border-border-default bg-white text-text-default">
      <div
        className="absolute inset-x-0 top-0 z-10 flex h-10 items-center justify-end gap-1 px-2"
        style={{ ['-webkit-app-region']: 'drag' } as React.CSSProperties}
      >
        <div style={{ ['-webkit-app-region']: 'no-drag' } as React.CSSProperties}>
          <LanguageSwitcher />
        </div>
        <button
          type="button"
          aria-label="Close"
          className="flex size-8 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-hover-default hover:text-text-default"
          style={{ ['-webkit-app-region']: 'no-drag' } as React.CSSProperties}
          onClick={CloseLoginWindow}
        >
          <Cross2Icon className="size-4" />
        </button>
      </div>

      <aside className="relative flex w-[400px] shrink-0 flex-col justify-between overflow-hidden bg-gradient-to-br from-main-color to-main-color-dark p-10 text-main-color-foreground">
        <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-white/5" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-white/5" />
        <div className="pointer-events-none absolute bottom-24 right-10 size-24 rounded-full border border-white/10" />

        <div className="relative inline-flex w-fit items-center rounded-xl bg-white px-4 py-3 shadow-lg shadow-black/20">
          <img src="images/logo-app.png" alt="Logo" className="h-10 w-auto object-contain" />
        </div>

        <div className="relative">
          <h2 className="text-3xl font-bold leading-tight">
            {t('hero_title_1')}
            <br />
            {t('hero_title_2')}
          </h2>
          <p className="mt-4 max-w-[280px] text-sm leading-6 text-white/70">{t('hero_desc')}</p>
        </div>

        <p className="relative text-xs text-white/50">{`© ${new Date().getFullYear()} ${appName}`}</p>
      </aside>

      <main className="flex flex-1 flex-col justify-center px-12">
        <div className="mb-8">
          <h1 className="text-2xl font-bold leading-8">{t('title', { appName })}</h1>
          <p className="mt-1 text-sm text-[#94979C]">{t('welcome')}</p>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="flex flex-col gap-4">
            <div>
              <label htmlFor="login-username" className="mb-1.5 block text-sm font-medium">
                {t('username')}
              </label>
              <div className={inputWrapperClass}>
                <input
                  id="login-username"
                  type="text"
                  maxLength={20}
                  autoFocus
                  autoComplete="username"
                  placeholder={t('username_placeholder')}
                  className="h-full w-full rounded-lg bg-transparent px-3.5 text-sm outline-none placeholder:text-gray-400"
                  value={username}
                  onChange={(e) => {
                    setUserName(e.target.value)
                    setErrorMessage('')
                  }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium">
                {t('password')}
              </label>
              <div className={inputWrapperClass}>
                <input
                  id="login-password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  maxLength={20}
                  autoComplete="current-password"
                  placeholder={t('password_placeholder')}
                  className="h-full w-full rounded-l-lg bg-transparent pl-3.5 text-sm outline-none placeholder:text-gray-400"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setErrorMessage('')
                  }}
                />
                <button
                  type="button"
                  aria-label={isPasswordVisible ? t('hide_password') : t('show_password')}
                  className="mr-1 flex size-9 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors hover:text-gray-600"
                  onClick={() => setIsPasswordVisible((prev) => !prev)}
                >
                  {isPasswordVisible ? <Eye /> : <EyeSlash />}
                </button>
              </div>
            </div>
          </div>

          <p className="mt-2 min-h-5 text-sm font-medium text-red-color" role="alert">
            {errorMessage}
          </p>

          <div className="mt-2 flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <Checkbox
                id="checkboxLogin"
                checked={isSaveLogin}
                onCheckedChange={(checked) => setIsSaveLogin(checked === true)}
              />
              <label htmlFor="checkboxLogin" className="cursor-pointer select-none">
                {t('remember_me')}
              </label>
            </div>
            <button
              type="button"
              className="font-medium text-main-color hover:underline"
              onClick={handleLogin}
            >
              {t('re_update')}
            </button>
          </div>

          <div className="mt-6 flex flex-col gap-3">
            <button
              type="submit"
              disabled={loadingLogin}
              className="h-11 w-full rounded-lg bg-main-color text-sm font-semibold text-main-color-foreground transition-colors hover:bg-main-color-dark disabled:opacity-60"
            >
              {t('login')}
            </button>
            <button
              type="button"
              className="h-11 w-full rounded-lg border border-border-default text-sm font-semibold transition-colors hover:bg-hover-default"
              onClick={CloseLoginWindow}
            >
              {t('exit')}
            </button>
          </div>
        </form>
      </main>

      {loadingLogin && <LoadingLogin />}
      {loadingUpdateApp && <LoadingUpdateApp />}
    </div>
  )
}
