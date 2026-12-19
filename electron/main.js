const { app, BrowserWindow, Menu, shell, dialog } = require('electron')
const path = require('path')
const fs = require('fs')

// 开发模式：加载 Vite dev server；生产模式：由 Express 托管打包后的 dist
const isDev = process.argv.includes('--dev')
const PORT = process.env.PORT || 3001

// 数据目录：生产模式放到用户数据目录（asar 内只读，不可写）
if (app.isPackaged) {
  process.env.ALBUM_DATA_DIR = path.join(app.getPath('userData'), 'album-data')
}

let mainWindow = null
let server = null
let actualPort = PORT

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: '相册系统',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.js')
    }
  })

  mainWindow.loadURL(url)

  // 外链用系统浏览器打开，不在应用内跳转
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('http')) shell.openExternal(target)
    return { action: 'deny' }
  })

  // 开发模式打开开发者工具
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' })

  mainWindow.on('closed', () => { mainWindow = null })
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '导入文件夹', accelerator: 'CmdOrCtrl+I', click: () => mainWindow?.webContents.send('menu:import') },
        { type: 'separator' },
        { label: '系统设置', accelerator: 'CmdOrCtrl+,', click: () => mainWindow?.webContents.send('menu:settings') },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        { label: '关于', click: () => {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: '关于相册系统',
            message: '相册系统 v1.0.0',
            detail: '基于 React + Node.js + SQLite 的本地相册管理工具。\n所有数据仅保存在本机，不会上传。'
          })
        } }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function start() {
  // 内嵌启动后端服务（与 Electron 同进程，node:sqlite 在此运行）
  // startServer 在端口被占用时会自动顺延，并用实际端口加载窗口，避免与网页版冲突
  const { startServer } = require('../server/index')
  server = await startServer(PORT)
  actualPort = server.actualPort || PORT

  buildMenu()

  if (isDev) {
    // 开发模式：Vite 前端（热更新），API 走 5173 代理到后端
    createWindow('http://localhost:5173')
  } else {
    // 生产模式：Express 已托管 dist，用实际监听端口加载
    createWindow(`http://localhost:${actualPort}`)
  }
}

app.whenReady().then(start).catch(err => {
  dialog.showErrorBox('启动失败', '应用启动失败：\n' + (err.stack || err.message))
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    const url = isDev ? 'http://localhost:5173' : `http://localhost:${actualPort}`
    createWindow(url)
  }
})

app.on('before-quit', () => {
  // 退出时重新隐藏保险箱中临时显示的文件夹，避免退出后仍暴露在磁盘上
  try { require('../server/index').vault?.hideAllTempShown?.() } catch (e) {}
  if (server) { try { server.close() } catch (e) {} }
})
