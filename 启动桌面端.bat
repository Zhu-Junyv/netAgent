@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem 1) 优先启动单独提交的桌面端 exe（同目录或相邻目录）
for %%d in ("." ".." "..\dist" "..\..") do (
  for %%f in ("%%~d\Dingzhen-Agent-Desktop-*.exe") do (
    if exist "%%~f" (
      start "" "%%~f"
      exit /b 0
    )
  )
)

rem 2) 源码模式：需要 Node.js 与后端产物
where npm >nul 2>&1
if errorlevel 1 (
  echo 未检测到桌面端 exe，也未安装 Node.js。
  echo 请把 Dingzhen-Agent-Desktop-*.exe 放到本目录，或安装 Node.js 18+ 后重试。
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo 首次运行，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络。
    pause
    exit /b 1
  )
)

call npm start
pause
