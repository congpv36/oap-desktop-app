import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { Path } from '@renderer/route/Path'

import Grid01 from '@renderer/icons/grid-01'
import Key01 from '@renderer/icons/key-01'
import Lock01 from '@renderer/icons/lock-01'
import TicketAlert from '@renderer/icons/ticket-alert'
import Wallet01 from '@renderer/icons/wallet-01'

export type NavChild = {
  name: string
  code: string
  path: string
}

export type NavItem = {
  name: string
  icon: React.ReactNode
  path: string
  children?: NavChild[]
}

export const isPathActive = (pathname: string, path: string) => {
  const target = `${Path.main}/${path}`
  return pathname === target || pathname.startsWith(`${target}/`)
}

export const useNavItems = () => {
  const { t } = useTranslation('layout')
  const location = useLocation()

  const navItems: NavItem[] = [
    { icon: <Grid01 />, name: t('create_account'), path: 'create-account' },
    { icon: <Wallet01 />, name: t('withdraw_close'), path: 'withdraw-close' },
    { icon: <Lock01 />, name: t('change_member_password'), path: 'change-member-password' },
    { icon: <Key01 />, name: t('super_credential'), path: 'super-credential' },
    { icon: <TicketAlert />, name: t('abnormal_bet'), path: 'abnormal-bet' }
  ]

  const activeItem = navItems.find((item) => isPathActive(location.pathname, item.path))
  const activeChild = activeItem?.children?.find((child) =>
    isPathActive(location.pathname, child.path)
  )

  return { navItems, activeItem, activeChild }
}
