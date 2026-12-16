import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDownIcon } from '@radix-ui/react-icons'
import { isPathActive, NavItem, useNavItems } from '@renderer/layouts/navItems'
import clsx from 'clsx'

import { useSidebar } from '@renderer/context/SidebarContext'
import ChevronLeft from '@renderer/icons/chevron-left'
import ChevronRight from '@renderer/icons/chevron-right'
import Feature from '@renderer/icons/feature'

const NavItemComponent = ({
  item,
  collapsed,
  pathname
}: {
  item: NavItem
  collapsed: boolean
  pathname: string
}) => {
  const isActive = isPathActive(pathname, item.path)
  const hasChildren = !!item.children?.length
  const [open, setOpen] = useState(isActive)

  useEffect(() => {
    if (isActive) setOpen(true)
  }, [isActive])

  const handleClick = () => {
    if (!hasChildren) return
    setOpen((prev) => (isActive ? !prev : true))
  }

  return (
    <li>
      <Link
        to={item.path}
        title={collapsed ? item.name : ''}
        onClick={handleClick}
        aria-expanded={hasChildren ? open : undefined}
        className={clsx(
          'relative flex h-10 items-center gap-3 rounded-lg text-sm transition-colors',
          collapsed ? 'justify-center' : 'px-3',
          isActive && !hasChildren && 'bg-main-color-light font-semibold text-main-color',
          isActive && hasChildren && 'font-semibold text-main-color hover:bg-gray-100',
          !isActive && 'font-medium text-gray-600 hover:bg-gray-100 hover:text-text-default'
        )}
      >
        {isActive && !hasChildren && (
          <span className="absolute -left-3 top-2 h-6 w-1 rounded-r-full bg-main-color" />
        )}
        <span className="relative flex shrink-0 items-center">{item.icon}</span>
        {!collapsed && <span className="flex-1 truncate">{item.name}</span>}
        {!collapsed && hasChildren && (
          <ChevronDownIcon
            className={clsx('size-4 shrink-0 transition-transform', open && 'rotate-180')}
          />
        )}
      </Link>

      {hasChildren && open && (
        <ul
          className={clsx(
            'mt-1 flex list-none flex-col gap-1',
            !collapsed && 'ml-[21px] border-l border-border-default pl-3'
          )}
        >
          {item.children?.map((child) => {
            const isChildActive = isPathActive(pathname, child.path)
            return (
              <li key={child.path}>
                <Link
                  to={child.path}
                  title={collapsed ? child.name : ''}
                  className={clsx(
                    'relative flex h-9 items-center rounded-lg text-sm transition-colors',
                    collapsed ? 'justify-center text-xs' : 'px-3',
                    isChildActive
                      ? 'bg-main-color-light font-semibold text-main-color'
                      : 'font-medium text-gray-600 hover:bg-gray-100 hover:text-text-default'
                  )}
                >
                  {isChildActive && !collapsed && (
                    <span className="absolute -left-[13px] top-2 h-5 w-0.5 rounded-full bg-main-color" />
                  )}
                  <span className="truncate">{collapsed ? child.code : child.name}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

const BREAKPOINT = 1200

const AppSidebar: React.FC = () => {
  const { t } = useTranslation('layout')

  const { navItems } = useNavItems()

  const [isBreakpoint, setIsBreakpoint] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= BREAKPOINT : false
  )

  const { collapsed, setCollapsed } = useSidebar()
  const location = useLocation()
  const toggleSidebar = () => setCollapsed((prev) => !prev)
  const username = localStorage.getItem('username')
  const profile = JSON.parse(localStorage.getItem('profile') || '{}')
  const [noticeUpdate, setNoticeUpdate] = useState(() => {
    const savedNotice = sessionStorage.getItem('noticeUpdate')
    return savedNotice ? JSON.parse(savedNotice) : false
  })
  // user popup state
  const [showUserPopup, setShowUserPopup] = useState(false)
  const userContainerRef = useRef<HTMLDivElement | null>(null)
  const version = localStorage.getItem('version')
  const toggleUserPopup = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    setShowUserPopup((s) => !s)
  }

  useEffect(() => {
    const updateAvailableListener = () => {
      setNoticeUpdate(true)
      sessionStorage.setItem('noticeUpdate', JSON.stringify(true))
    }
    window.electron.ipcRenderer.on('UpdateAvailable', updateAvailableListener)

    return () => {
      window.electron.ipcRenderer.removeAllListeners('UpdateAvailable')
    }
  }, [])

  // close user popup on outside click or Escape
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!userContainerRef.current) return
      if (!userContainerRef.current.contains(e.target as Node)) {
        setShowUserPopup(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowUserPopup(false)
      }
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  // --- Breakpoint logic ---
  useEffect(() => {
    if (typeof window === 'undefined') return

    const mq = window.matchMedia(`(max-width: ${BREAKPOINT}px)`)

    const handler = (e: MediaQueryListEvent | MediaQueryList) => {
      const matches = 'matches' in e ? e.matches : mq.matches
      setIsBreakpoint((prev) => (prev === matches ? prev : matches))
    }

    handler(mq)

    if ('addEventListener' in mq) {
      mq.addEventListener('change', handler as EventListener)
    } else {
      // @ts-ignore legacy
      mq.addListener(handler)
    }

    return () => {
      if ('removeEventListener' in mq) {
        mq.removeEventListener('change', handler as EventListener)
      } else {
        // @ts-ignore legacy
        mq.removeListener(handler)
      }
    }
  }, [])

  useEffect(() => {
    setCollapsed(isBreakpoint)
  }, [isBreakpoint])
  // --- end breakpoint logic ---

  const displayName = username ?? profile?.username ?? ''

  return (
    <>
      <aside
        className={clsx(
          'flex h-full shrink-0 flex-col border-r border-border-default bg-white transition-[width] duration-300 ease-in-out',
          collapsed ? 'w-[72px]' : 'w-60'
        )}
      >
        {/* Logo + Toggle */}
        <div
          className={clsx(
            'flex h-14 shrink-0 items-center border-b border-border-default',
            collapsed ? 'justify-center' : 'justify-between pl-5 pr-3'
          )}
        >
          {!collapsed && (
            <Link to="create-account" className="flex items-center">
              <img src="images/logo-app.png" alt="Logo" className="h-9 w-auto cursor-pointer" />
            </Link>
          )}
          <button
            className="flex size-8 cursor-pointer items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-text-default"
            onClick={toggleSidebar}
            aria-label="Toggle sidebar"
          >
            {collapsed ? <ChevronRight /> : <ChevronLeft />}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          {/* Nav Items */}
          <nav className="custom-scrollbar overflow-y-auto px-3 py-4">
            {!collapsed && (
              <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                {t('menu')}
              </p>
            )}
            <ul className="flex list-none flex-col gap-1">
              {navItems.map((item, index) => (
                <NavItemComponent
                  key={index}
                  item={item}
                  collapsed={collapsed}
                  pathname={location.pathname}
                />
              ))}
            </ul>
          </nav>

          {/* Footer */}
          <div className="flex flex-col gap-3 p-3">
            {/* Feature Box */}
            {noticeUpdate && (
              <div
                title={collapsed ? t('update_available') : ''}
                className={clsx(
                  'rounded-lg text-main-color',
                  collapsed ? 'flex justify-center py-2' : 'bg-main-color-light p-3'
                )}
              >
                <Feature />
                {!collapsed && (
                  <div className="mt-2 text-text-default">
                    <p className="text-sm font-semibold">{t('update_available')}</p>
                    <p className="mt-0.5 text-xs leading-5 text-gray-600">
                      {t('update_available_desc')}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Admin Info + user popup */}
            <div
              ref={userContainerRef}
              className={clsx(
                'relative flex items-center gap-3 rounded-lg border border-border-default',
                collapsed ? 'justify-center border-transparent p-1' : 'p-2'
              )}
            >
              <button
                type="button"
                title={collapsed ? displayName : ''}
                className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-main-color text-sm font-semibold uppercase text-main-color-foreground focus:outline-none"
                aria-expanded={showUserPopup}
              >
                {displayName.charAt(0)}
              </button>
              {!collapsed && (
                <div
                  className="min-w-0 flex-1 cursor-pointer"
                  onClick={toggleUserPopup}
                  role="button"
                  tabIndex={0}
                  aria-label="User info"
                >
                  <p className="truncate text-sm font-semibold leading-5">{displayName}</p>
                  <p className="truncate text-xs leading-4 text-gray-500">
                    {`${import.meta.env.VITE_BUILD_TARGET} ${version || '1.0.0'}`}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}

export default AppSidebar
