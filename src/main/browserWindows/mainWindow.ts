import { join } from 'path'

import { is } from '@electron-toolkit/utils'
import { app, BrowserWindow, ipcMain } from 'electron'

import { setupAutoUpdater } from '@/browserWindows/service/setupAutoUpdater'
import { registerAbnormalBetHandlers } from '@/worker/abnormalBet'
import { registerChangePasswordHandlers } from '@/worker/changePassword'
import { registerCreateAccountHandlers } from '@/worker/createAccount'
import { systemLogToFile } from '@/worker/lib/systemLogToFile'
import { registerSuperCredentialHandlers } from '@/worker/superCredential'
import { registerWithdrawCloseHandlers } from '@/worker/withdrawClose'

export async function createMainWindow() {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    center: true,
    frame: false,
    titleBarOverlay: false,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    trafficLightPosition: { x: 15, y: 10 },
    icon: 'build/icon.png',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL('http://localhost:5174/#/main/create-account')
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/main/create-account' })
  }

  mainWindow.webContents.once('did-finish-load', async () => {
    mainWindow.show()

    if (!is.dev) {
      await systemLogToFile(`[Main] SetupAutoCheckUpdate has been activated`, 'Program')
      setupAutoUpdater()
    }
  })

  ipcMain.on('window-control', (event, action: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    switch (action) {
      case 'minimize':
        win.minimize()
        break
      case 'maximize':
        win.isMaximized() ? win.unmaximize() : win.maximize()
        break
      case 'close':
        win.close()
        break
    }
  })
  //************************************** ConfirmLogoutWindow *********************************************** */

  ipcMain.on('QuitApp', () => {
    app.quit()
  })

  registerCreateAccountHandlers()
  registerChangePasswordHandlers()
  registerWithdrawCloseHandlers()
  registerAbnormalBetHandlers()
  registerSuperCredentialHandlers()

  return mainWindow
}
