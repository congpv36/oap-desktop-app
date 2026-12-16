import React, { Fragment, useState } from 'react'
import { ChevronRightIcon, Cross2Icon, MinusIcon, SquareIcon } from '@radix-ui/react-icons'
import { useNavItems } from '@renderer/layouts/navItems'

import LanguageSwitcher from '@renderer/components/LanguageSwitcher'
import { ConfirmLogOut } from '@renderer/components/Modal/ConfirmLogOut'

const AppTopBar: React.FC = () => {
  const [openConfirmLogOut, setOpenConfirmLogOut] = useState(false)
  const { activeItem, activeChild } = useNavItems()
  const handleMinimize = () => window.electron.ipcRenderer.send('window-control', 'minimize')
  const handleMaximize = () => window.electron.ipcRenderer.send('window-control', 'maximize')

  const handleClose = () => {
    setOpenConfirmLogOut(true)
  }

  const controlClass =
    'flex size-8 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-hover-default hover:text-text-default'

  return (
    <Fragment>
      <header
        className="flex h-14 shrink-0 select-none items-center justify-between border-b border-border-default bg-white pl-6 pr-2"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex min-w-0 items-center gap-3">
          {activeItem && (
            <span className="flex size-8 items-center justify-center rounded-lg bg-main-color-light text-main-color">
              {activeItem.icon}
            </span>
          )}
          {activeChild ? (
            <div className="flex min-w-0 items-center gap-2 text-lg">
              <span className="shrink-0 font-medium text-gray-400">{activeItem?.name}</span>
              <ChevronRightIcon className="size-4 shrink-0 text-gray-400" />
              <h1 className="truncate font-semibold">{activeChild.name}</h1>
            </div>
          ) : (
            <h1 className="truncate text-lg font-semibold">{activeItem?.name}</h1>
          )}
        </div>

        <div
          className="flex items-center gap-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <LanguageSwitcher className="mr-2" />
          <button aria-label="Minimize" className={controlClass} onClick={handleMinimize}>
            <MinusIcon className="size-4" />
          </button>
          <button aria-label="Maximize" className={controlClass} onClick={handleMaximize}>
            <SquareIcon className="size-3.5" />
          </button>
          <button
            aria-label="Close"
            className="flex size-8 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-red-600 hover:text-white"
            onClick={handleClose}
          >
            <Cross2Icon className="size-4" />
          </button>
        </div>
      </header>
      <ConfirmLogOut
        openConfirmLogOut={openConfirmLogOut}
        setOpenConfirmLogOut={setOpenConfirmLogOut}
      />
    </Fragment>
  )
}

export default AppTopBar
