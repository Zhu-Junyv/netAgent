# Dingzhen Agent 桌面端源码

这是我的一个参赛作品，我将他上传到hithub是因为我希望有大佬能给我提供一些修改建议或者是程序存在的问题，所有的代码都由ai生成。

这是一个智能网络运维智能体Dingzhen Agent 面向「不懂网络运维」的普通用户：宿舍、家庭、小微办公、实验室等小型局域网的管理者。他们没有专职网管，网络一卡、一断，只能重启路由器或找人救火——这件事可以交给一个能自己巡检、判断、动手的智能体。

## 直接使用（推荐）

把单独提交的 `Dingzhen-Agent-Desktop-2.0.0.exe` 放到本目录，双击 `启动桌面端.bat`。
脚本会优先启动该 exe，无需安装任何运行环境。

## 从源码运行

1. 安装 Node.js 18+
2. 将后端产物放到 `backend/`（`Dingzhen-Agent.exe` 与 `_internal`）
3. 双击 `启动桌面端.bat`，首次会自动执行 `npm install`

## 目录

- `main.js`：主进程（后端启动、窗口、托盘、通知、单实例）
- `preload.js`：安全桥接
- `launch.js`：启动器（处理 ELECTRON_RUN_AS_NODE）
- `assets/icon.png`：应用与托盘图标
- `scripts/selftest.js`：无界面后端链路自检
- `scripts/make_icon.py`：图标生成

## 未包含

- `node_modules`、后端 exe、打包产物、`.runtime` 运行数据
- 这些由单独提交的 exe 或首次 `npm install` 提供
