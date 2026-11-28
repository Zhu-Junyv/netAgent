'use strict'

const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, dialog, shell } = require('electron')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const http = require('node:http')
const WebSocket = require('ws')

const APP_TITLE = 'Dingzhen Agent'
const TRAY_ICON = path.join(__dirname, 'assets', 'icon.png')

let mainWindow = null
let tray = null
let backendProc = null
let backendPort = 0
let quitting = false
let alertSocket = null
let retryTimer = null

// ---------------- 后端进程 ----------------
function runtimeDir() {
  return app.isPackaged
    ? path.join(app.getPath('userData'), 'backend')
    : path.join(__dirname, '.runtime', 'backend')
}

function sourceDir() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'backend')
  const fallback = path.join(__dirname, 'backend')
  const candidates = [
    process.env.DINGZHEN_BACKEND,
    fallback,
    path.join(__dirname, '..', 'release-v3', 'Dingzhen-Agent'),
    path.join(__dirname, '..', 'release', 'Dingzhen-Agent'),
    path.join(__dirname, '..', '..', 'release-v3', 'Dingzhen-Agent'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'Dingzhen-Agent.exe'))) return candidate
  }
  return fallback
}

function ensureBackend() {
  const dir = runtimeDir()
  const exe = path.join(dir, 'Dingzhen-Agent.exe')
  if (fs.existsSync(exe)) return exe
  const src = sourceDir()
  if (!fs.existsSync(path.join(src, 'Dingzhen-Agent.exe'))) {
    throw new Error('未找到后端程序。请确认以下目录存在：\n' + src)
  }
  fs.mkdirSync(dir, { recursive: true })
  fs.cpSync(src, dir, { recursive: true })
  return exe
}

function findFreePort(start) {
  return new Promise((resolve, reject) => {
    const attempt = (port) => {
      const server = net.createServer()
      server.once('error', () => {
        if (port >= start + 20) reject(new Error('没有可用的本地端口'))
        else attempt(port + 1)
      })
      server.once('listening', () => server.close(() => resolve(port)))
      server.listen(port, '127.0.0.1')
    }
    attempt(start)
  })
}

function waitBackend(port, timeout = 60000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(
        { host: '127.0.0.1', port, path: '/api/system/metrics', timeout: 1500 },
        (res) => {
          res.resume()
          if (res.statusCode === 200) resolve()
          else retry()
        },
      )
      req.on('error', retry)
      req.on('timeout', () => { req.destroy(); retry() })
    }
    const retry = () => {
      if (Date.now() - started > timeout) {
        reject(new Error('后端启动超时，请查看数据目录下的 server.log'))
        return
      }
      setTimeout(check, 700)
    }
    check()
  })
}

async function startBackend() {
  const exe = ensureBackend()
  backendPort = await findFreePort(18080)
  backendProc = spawn(exe, ['--port', String(backendPort), '--probe-mode', 'auto'], {
    cwd: path.dirname(exe),
    windowsHide: true,
    stdio: 'ignore',
  })
  backendProc.on('exit', (code) => {
    backendProc = null
    if (!quitting) {
      notify('后端服务已退出', `退出码 ${code}。请重新启动桌面端。`)
    }
  })
  await waitBackend(backendPort)
}

function stopBackend() {
  if (!backendProc) return
  const pid = backendProc.pid
  backendProc = null
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
    } else {
      process.kill(pid, 'SIGTERM')
    }
  } catch {
    // 忽略清理失败
  }
}

// ---------------- HTTP ----------------
function requestJson(pathname, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: backendPort, path: pathname, method, timeout: 10000 },
      (res) => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { data += chunk })
        res.on('end', () => {
          try { resolve(data ? JSON.parse(data) : {}) } catch { resolve({}) }
        })
      },
    )
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.end()
  })
}

// ---------------- 窗口 ----------------
function stateFile() {
  return path.join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) } catch { return {} }
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try { fs.writeFileSync(stateFile(), JSON.stringify(mainWindow.getBounds())) } catch { /* ignore */ }
}

function createWindow() {
  const state = loadWindowState()
  mainWindow = new BrowserWindow({
    width: state.width || 1440,
    height: state.height || 900,
    x: state.x,
    y: state.y,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    backgroundColor: '#050506',
    autoHideMenuBar: true,
    title: APP_TITLE,
    icon: TRAY_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })

  mainWindow.loadURL(`http://127.0.0.1:${backendPort}`)
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      mainWindow.hide()
    }
  })
  mainWindow.on('resize', saveWindowState)
  mainWindow.on('move', saveWindowState)
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// ---------------- 通知 ----------------
function notify(title, body) {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body: body || '', icon: TRAY_ICON })
  notification.on('click', showWindow)
  notification.show()
}

function connectAlerts() {
  if (alertSocket) {
    try { alertSocket.terminate() } catch { /* ignore */ }
  }
  alertSocket = new WebSocket(`ws://127.0.0.1:${backendPort}/ws`)
  alertSocket.on('message', (raw) => {
    try {
      const message = JSON.parse(raw.toString())
      if (message.type === 'alert' && message.data) {
        const alert = message.data
        if (alert.level === 'critical' || alert.level === 'warning') {
          notify(
            `[${alert.level === 'critical' ? '严重告警' : '警告'}] ${alert.title}`,
            alert.message || '',
          )
        }
      }
    } catch { /* ignore */ }
  })
  alertSocket.on('error', () => { /* ignore */ })
  alertSocket.on('close', () => {
    if (quitting) return
    clearTimeout(retryTimer)
    retryTimer = setTimeout(connectAlerts, 3000)
  })
}

// ---------------- 托盘 ----------------
async function triggerScan() {
  try {
    const result = await requestJson('/api/scan', 'POST')
    showWindow()
    notify('全量扫描完成', `在线设备 ${result.devices ?? '--'} 台`)
  } catch (error) {
    notify('全量扫描失败', String(error.message || error))
  }
}

function refreshTrayMenu() {
  if (!tray) return
  const login = app.getLoginItemSettings()
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开控制台', click: showWindow },
    { label: '全量扫描局域网', click: () => { triggerScan() } },
    { type: 'separator' },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: Boolean(login.openAtLogin),
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    {
      label: '打开数据目录',
      click: () => shell.openPath(path.join(runtimeDir(), 'data')),
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => { quitting = true; app.quit() },
    },
  ]))
}

function createTray() {
  let icon = nativeImage.createFromPath(TRAY_ICON)
  if (!icon.isEmpty()) icon = icon.resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip(`${APP_TITLE} · 端口 ${backendPort}`)
  refreshTrayMenu()
  tray.on('double-click', showWindow)
  tray.on('click', showWindow)
}

// ---------------- 生命周期 ----------------
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', showWindow)

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.dingzhen.agent')
    try {
      await startBackend()
    } catch (error) {
      dialog.showErrorBox(`${APP_TITLE} 启动失败`, String(error.message || error))
      app.quit()
      return
    }
    createWindow()
    createTray()
    connectAlerts()
  })

  app.on('before-quit', () => {
    quitting = true
    clearTimeout(retryTimer)
    if (alertSocket) {
      try { alertSocket.close() } catch { /* ignore */ }
    }
    stopBackend()
  })

  app.on('window-all-closed', () => {
    // 保持托盘常驻，不退出
  })
}