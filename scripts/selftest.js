'use strict'

/**
 * 无 GUI 自检：验证桌面端依赖的后端启动、端口分配与 HTTP 接口。
 * 不启动 Electron，可在无桌面环境中确认后端链路是否正常。
 */
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const http = require('node:http')

const BACKEND_DIR = path.join(__dirname, '..', '.runtime', 'backend')
const EXE = path.join(BACKEND_DIR, 'Dingzhen-Agent.exe')
const BASE_PORT = 18080

function findFreePort(start) {
  return new Promise((resolve, reject) => {
    const attempt = (port) => {
      const server = net.createServer()
      server.once('error', () => {
        if (port >= start + 20) reject(new Error('没有可用端口'))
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
        reject(new Error('后端启动超时'))
        return
      }
      setTimeout(check, 700)
    }
    check()
  })
}

function requestJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 8000 }, (res) => {
      let data = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => {
        try { resolve(JSON.parse(data)) } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('请求超时')))
  })
}

function stop(proc) {
  if (!proc) return
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {})
    } else {
      proc.kill('SIGTERM')
    }
  } catch { /* ignore */ }
}

async function main() {
  if (!fs.existsSync(EXE)) {
    console.error('未找到后端，请先运行一次 npm start 以完成后端复制。')
    process.exit(1)
  }
  const port = await findFreePort(BASE_PORT)
  console.log('backend port =', port)
  const proc = spawn(EXE, ['--port', String(port), '--probe-mode', 'auto'], {
    cwd: BACKEND_DIR,
    windowsHide: true,
    stdio: 'ignore',
  })
  try {
    await waitBackend(port)
    const info = await requestJson(port, '/api/system/info')
    const metrics = await requestJson(port, '/api/system/metrics')
    console.log('READY version =', info.version, '| probe =', info.probe_resolved,
      '| rss =', metrics.process_rss_mb, 'MB')
    process.exitCode = 0
  } catch (error) {
    console.error('FAIL:', error.message)
    process.exitCode = 1
  } finally {
    stop(proc)
    setTimeout(() => process.exit(process.exitCode || 0), 800)
  }
}

main()