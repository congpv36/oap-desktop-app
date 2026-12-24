import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import AppSidebar from '@renderer/layouts/AppSidebar'
import AppTopBar from '@renderer/layouts/AppTopBar'
import { isPathActive } from '@renderer/layouts/navItems'
import AbnormalBet from '@renderer/pages/AbnormalBet'
import ChangeMemberPassword from '@renderer/pages/ChangeMemberPassword'
import CreateAccount from '@renderer/pages/CreateAccount'
import SuperCredential from '@renderer/pages/SuperCredential'
import WithdrawClose from '@renderer/pages/WithdrawClose'

const PAGES = [
  { path: 'create-account', element: <CreateAccount /> },
  { path: 'withdraw-close', element: <WithdrawClose /> },
  { path: 'change-member-password', element: <ChangeMemberPassword /> },
  { path: 'super-credential', element: <SuperCredential /> },
  { path: 'abnormal-bet', element: <AbnormalBet /> }
]

const LayoutContent: React.FC = () => {
  const { pathname } = useLocation()
  const activePath = PAGES.find((page) => isPathActive(pathname, page.path))?.path
  const [visited, setVisited] = useState<string[]>(activePath ? [activePath] : [])

  if (activePath && !visited.includes(activePath)) {
    setVisited([...visited, activePath])
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F4F5F7]">
      <AppSidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopBar />

        <main className="relative min-h-0 flex-1">
          <Outlet />
          {PAGES.filter((page) => visited.includes(page.path)).map((page) => (
            <div
              key={page.path}
              className={`custom-scrollbar h-full overflow-auto p-6 ${page.path === activePath ? '' : 'hidden'}`}
            >
              {page.element}
            </div>
          ))}
        </main>
      </div>
    </div>
  )
}

const AppLayout: React.FC = () => {
  return <LayoutContent />
}

export default AppLayout
