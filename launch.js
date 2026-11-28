'use strict'

/**
 * 启动器：某些环境会设置 ELECTRON_RUN_AS_NODE=1，
 * 导致 Electron 进入纯 Node 模式、无法加载 app 模块。
 * 这里在子进程中清除该变量后再启动 Electron。
 */
const { spawn } = require('node:child_process')

let electronPath
try {
  electronPath = require('electron')
} catch (error) {
  console.error('未找到 Electron，请先执行 npm install。\n', error.message)
  process.exit(1)
}

if (typeof electronPath !== 'string') {
  console.error('Electron 安装不完整：未找到可执行文件。请重新执行 npm install。')
  process.exit(1)
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(electronPath, ['.'], {
  cwd: __dirname,
  stdio: 'inherit',
  env,
})

child.on('error', (error) => {
  console.error('启动 Electron 失败：', error.message)
  process.exit(1)
})

child.on('exit', (code) => process.exit(code ?? 0))