/* eslint-disable @typescript-eslint/no-explicit-any */
import { join } from 'path'

import { dropLegacyTables } from '@db/model'
import { is, optimizer } from '@electron-toolkit/utils'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { autoUpdater } from 'electron-updater'

import { createMainWindow } from '@/browserWindows/mainWindow'
import { stopAbnormalBetWorker } from '@/worker/abnormalBet'
import { stopChangePasswordWorker } from '@/worker/changePassword'
import { stopCreateAccountWorker } from '@/worker/createAccount'
import { systemLogToFile } from '@/worker/lib/systemLogToFile'
import { stopSuperCredentialWorker } from '@/worker/superCredential'

let loginWindow: BrowserWindow | null = null
let mainWindow: BrowserWindow | null = null

const LOCAL_USERNAME = 'admin'
const LOCAL_PASSWORD = 'admin123'

app.setAppUserModelId(import.meta.env.VITE_APP_USER_MODEL_ID)

if (!app.commandLine.hasSwitch('remote-debugging-port')) {
  app.commandLine.appendSwitch('remote-debugging-port', '0')
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1')
}

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
}

function createWindow() {
  const loginWindow = new BrowserWindow({
    width: 880,
    height: 560,
    maximizable: false,
    minimizable: false,
    resizable: false,
    show: false,
    autoHideMenuBar: true,
    center: true,
    frame: false,
    titleBarOverlay: false,
    transparent: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    trafficLightPosition: { x: 15, y: 10 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  ipcMain.on('CloseLoginWindow', () => {
    loginWindow.close()
    app.quit()
  })

  ipcMain.on('AttemptLogin', async (event, { username, password }) => {
    if (username !== LOCAL_USERNAME || password !== LOCAL_PASSWORD) {
      await systemLogToFile('Login: Invalid credentials.', 'Error')
      return event.reply('LoginResult', { success: false, message: 'Invalid credentials.' })
    }

    try {
      await systemLogToFile(`[Login] SetupCheckUpdate has been activated`, 'Program')
      setupCheckUpdate(event, loginWindow)
    } catch (error) {
      console.log('[Login] Error in setupCheckUpdate', error)
      await systemLogToFile(`[Login] CheckUpdateVersion: ${JSON.stringify(error)}`, 'Error')
    }
  })

  loginWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    loginWindow.loadURL('http://localhost:5174/#/login')
  } else {
    loginWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'login' })
  }

  loginWindow.webContents.once('did-finish-load', () => {
    loginWindow.show()
  })

  return loginWindow
}

function setupCheckUpdate(event: Electron.IpcMainEvent, loginWindow: BrowserWindow) {
  if (is.dev) {
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: import.meta.env.VITE_URL_RELEASES
    })
    // Skip update check in dev mode
    openMainWindow(event, loginWindow)
    return
  }

  autoUpdater.checkForUpdates()

  autoUpdater.on('checking-for-update', async () => {
    await systemLogToFile(`[Login] Checking for update...`, 'Program')

    console.log('Login: Checking for update...')
  })

  autoUpdater.on('update-available', async () => {
    await systemLogToFile(`[Login] Update-available...`, 'Program')

    console.log('Login: Update available, downloading...')
    if (loginWindow) {
      loginWindow.webContents.send('show-loading')
    }
    autoUpdater.downloadUpdate()
  })

  autoUpdater.on('update-not-available', async () => {
    await systemLogToFile(`[Login] Update-not-available...`, 'Program')

    console.log('Login: No update available.')
    openMainWindow(event, loginWindow)
  })

  autoUpdater.on('error', async (err) => {
    await systemLogToFile(`[Login] CheckForUpdates: ERR_NAME_NOT_RESOLVED`, 'Program')

    console.log('Login: AutoUpdater error:', err)
    openMainWindow(event, loginWindow)
  })

  autoUpdater.on('download-progress', async (progress) => {
    await systemLogToFile(`[Login] Download-progress: ${Math.round(progress.percent)}%`, 'Program')

    console.log(`Login:  Downloading... ${Math.round(progress.percent)}%`)

    if (loginWindow) {
      loginWindow?.webContents.send('update-download-progress', Math.round(progress.percent))
    }
  })

  autoUpdater.on('update-downloaded', async () => {
    await systemLogToFile(`[Login] Update-downloaded.`, 'Program')

    console.log('Login: Update-downloaded')

    loginWindow?.webContents.send('update-downloaded')
    await new Promise((resolve) => setTimeout(resolve, 4000))
    autoUpdater.quitAndInstall(true, true)
  })
}

async function openMainWindow(event: Electron.IpcMainEvent, loginWindow: BrowserWindow) {
  autoUpdater.removeAllListeners()

  const account = {
    id: 'local-admin',
    username: LOCAL_USERNAME,
    isActive: true,
    role: 'admin',
    isTrialAccount: false
  }

  event.reply('LoginResult', {
    success: true,
    message: 'success',
    data: { account, version: `v${app.getVersion()}` }
  })

  mainWindow = await createMainWindow()
  mainWindow.webContents.once('did-finish-load', () => {
    loginWindow?.close()
  })
}

app.on('second-instance', () => {
  if (loginWindow && !loginWindow.isDestroyed()) {
    if (loginWindow.isMinimized()) loginWindow.restore()
    loginWindow.focus()
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(() => {
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  loginWindow = createWindow()

  dropLegacyTables()
})

app.on('activate', function () {
  if (BrowserWindow.getAllWindows().length === 0) {
    loginWindow = createWindow()
  }
})

app.on('before-quit', () => {
  stopCreateAccountWorker()
  stopChangePasswordWorker()
  stopAbnormalBetWorker()
  stopSuperCredentialWorker()
})

app.on('window-all-closed', async () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
