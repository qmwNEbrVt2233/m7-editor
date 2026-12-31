<div align="center">
  <h1>m7-editor<h1>

  <img src="public/favicon.svg" alt="m7-editor"  style="width: 200px; height: 200px;">
  <h3>m7-editor是一个面向 M7 / B 站特效弹幕场景的可视化编辑器</h3>

</div>

# 如何使用

- 现提供一键安装使用选择，请从[release](https://github.com/qmwNEbrVt2233/m7-editor/releases)获取最新版本
- 安装包解压后应用程序大小约12mb
- 本项目依赖[webview2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)，若启动后白屏，请检查是否安装了webview，其一般绑定为系统组件，随edge预装。如果你没有，请前往[microsoft webview](https://developer.microsoft.com/en-us/microsoft-edge/webview2/?form=MA13LH#download)下载
- 目前桌面应用支持 windows 与 mac 系统

# 技术栈
[![Vue](https://img.shields.io/badge/-Vue-4FC08D?style=flat-square&logo=vue.js&logoColor=white)](https://vuejs.org/)
[![Vite](https://img.shields.io/badge/-Vite-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Pinia](https://img.shields.io/badge/-Pinia-FFDD5F?style=flat-square&logo=vitest&logoColor=black)](https://pinia.vuejs.org/)
[![TypeScript](https://img.shields.io/badge/-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
<a href="https://v2.tauri.app/"><img src="https://v2.tauri.app/_astro/logo.BQPqkdSq.svg" style="width: 66px; height: 20px"></a>
<a href="https://mathjs.org/"><img src="https://mathjs.org/css/img/mathjs.svg" style="width: 66px; height: 20px"></a>
<a href="https://mediabunny.dev/"><img src="https://mediabunny.dev/mediabunny-logo.svg" style="width: 20px; height: 20px"></a>

原生 DOM / FileReader / Blob API

# 安装依赖

项目使用 `npm` 管理依赖

```bash
npm install
```

当前主要依赖如下：

- `vue`
- `pinia`
- `vue-router`
- `vite`
- `@vitejs/plugin-vue`
- `mathjs`
- `mediabunny`
- `emojibase-data`
- `unicode-name`
- `terser`
- `tauri`
- `@tauri-apps/api`
- `@tauri-apps/cli`
- `@tauri-apps/plugin-clipboard-manager`

MCP 服务依赖如下：

- `@modelcontextprotocol/server`
- `zod`

建议使用较新的 Node.js 版本运行，以保证与当前 Vite 版本兼容

## 本地运行

启动开发环境：

```bash
npm run dev
```

构建生产版本：

```bash
npm run build
```

本地预览构建结果：

```bash
npm run preview
```
<a href="https://v2.tauri.app/"><img src="https://v2.tauri.app/_astro/logo.BQPqkdSq.svg" style="width: 66px; height: 20px"></a>

使用tauri构建应用：

```bash
npm run tauri build
```

启用tauri开发环境：

```bash
npm run tauri dev
```

# MCP 编辑器控制

MCP 服务控制当前运行的桌面编辑器会话。它通过 stdio 与 MCP 客户端通信，再经带随机令牌的本机桥连接正在运行的 Tauri 应用。需要 Node.js 22.6 或更新版本。

编辑器桥只绑定 `127.0.0.1`，端口由系统动态分配（`127.0.0.1:0`），不需要固定端口。应用把端口和随机令牌写入 Tauri 用户配置目录下的 `mcp` 子目录，独立运行的 stdio 服务从同一目录发现当前会话；系统临时目录仅作为旧版本兼容路径。Tauri 桌面应用和 MCP stdio 服务可以分别启动和退出，需在同一用户下运行。

**如果您不是开发者，请在[release](https://github.com/qmwNEbrVt2233/m7-editor/releases)下载对应版本的 MCP 服务并进行以下操作：**
1. 解压文件
2. 安装node.js
3. 在解压目录运行 `npm install`
4. 打开桌面应用并在解压目录运行协议检查，如果成功则说明您完成了将服务连接至 agent 应用的前置条件
5. agent在使用时可能遇到各种问题，建议安装[danmaku-skill](https://github.com/qmwNEbrVt2233/danmaku-skill)中的`m7-editor-MCP`skill以达到流畅使用的效果，此仓库中配套的其他skill也可按需安装

## 本机检查

运行一次性协议检查：

```bash
npm run mcp:check
```

此命令会启动服务进程、完成 MCP 握手、列出工具，并调用只读的 `get_editor_state`。如果编辑器没运行，会明确显示 MCP 协议正常但编辑器离线；启动应用程序后再运行即可检查本机桥接。如果显示编辑器服务无响应但桌面应用实为运行中可尝试再运行一次检查

扩展工具详见[server.ts](src/mcp/server.ts)或[MCP_skill](https://github.com/qmwNEbrVt2233/danmaku-skill/blob/main/m7/m7-editor-mcp/references/mcp-api.md)

## 连接 Codex

在 Codex 桌面端打开 **Settings → MCP servers → Add server**，选择 **STDIO**，填入：

- **Command**：`node`
- **Arguments**：`--experimental-strip-types`、`C:/path/to/m7-editor/src/mcp/server.ts`
- **Working directory**：`C:/path/to/m7-editor`

把示例路径替换为本机仓库的绝对路径，保存后重启 MCP 连接。也可以将下面的配置合并到 `%USERPROFILE%\.codex\config.toml`：

```toml
[mcp_servers.m7-editor]
command = "node"
args = ["--experimental-strip-types", "C:/path/to/m7-editor/src/mcp/server.ts"]
cwd = "C:/path/to/m7-editor"
startup_timeout_sec = 30
tool_timeout_sec = 120
```

Codex 会负责启动 stdio 服务；不要先在终端单独运行 `npm run --silent mcp` 再期待 Codex 自动接管它。单独运行该命令时，它会等待 MCP 客户端握手，所以进程保持运行是正常状态；启动提示写在 stderr，stdout 留给 MCP 协议。通用客户端的配置格式见 [mcp-client.example.json](mcp-client.example.json)。

# 使用帮助

按下`h`可唤出使用文档，在左上角图标悬停可查看快捷键，点击图标亦可唤出帮助
- 若您需要查看旧版文档，请前往：[README_1.7.0.md](old_doc/README_1.7.0.md)

# 项目文件结构

<details>
<summary>展开</summary>

```text
│   .gitattributes
│   .gitignore
│   index.html
│   LICENSE
│   m7-editor.ps1
│   mcp-client.example.json
│   package-lock.json
│   package.json
│   README.md
│   tsconfig.json
│   tsconfig.node.json
│   vite.config.js
│
├───.github                      #GitHub Actions 自动化配置
│   └───workflows                #网页版部署与多平台发布工作流
│           deploy-pages.yml
│           release.yml
│
├───old_doc                      #历史版本文档归档
│       README_1.7.0.md
│
├───public                       #静态公开资源与旧版文档
│   │   favicon.svg
│   │   ...
│
├───src                          #前端应用源码
│   │   App.vue
│   │   main.js
│   │   style.css
│   │
│   ├───assets                   #静态资源
│   │   └───icons                #工具栏 SVG 图标资源
│   │           ...
│   │
│   ├───components               #Vue 视图组件
│   │   ├───animation            #动画烘焙器与多段贝塞尔速度曲线编辑器
│   │   ├───creation             #高级批量创建工具、实时预览画布与预设管理
│   │   ├───dialogs              #BAS/视频导出、字幕导入与发送前体检弹窗
│   │   ├───editor               #核心属性编辑面板、工具栏、大纲抽屉与历史快照
│   │   ├───layout               #顶边栏、工程管理界面与全局通知提示
│   │   ├───player               #播放器、WebGL2/DOM 渲染层、共享预览画布与导出窗口
│   │   ├───preference           #独立分栏设置面板与帮助文档
│   │   ├───timeline             #时间轴、轨道管理、音频波形与频谱图渲染层
│   │   └───tools                #字符字/画生成器、特殊字符面板与模板库
│   │
│   ├───core                     #核心领域引擎与渲染/导出管线
│   │   ├───danmaku              #弹幕数据结构、XML 编解码、BAS 导出与文字测量
│   │   ├───editor               #统一编辑事务 API、命令助手、历史快照与保存基线
│   │   ├───render               #实时预览 WebGL2 渲染器与播放计时
│   │   ├───timeline             #轨道编组、BPM 节奏网格、拖动预览与频谱 Worker
│   │   └───videoExport          #视频导出渲染、编解码 Worker 与流式输出
│   │
│   ├───mcp                      #stdio MCP 服务与协议自检脚本
│   ├───platform                 #Tauri 桌面端 IPC 封装与运行环境适配
│   ├───storage                  #自动保存崩溃恢复、本地缓存与网页版 IndexedDB 存储
│   ├───store                    #Pinia 全局状态管理（编辑器、帮助文档、通知日志）
│   ├───types                    #第三方库 TypeScript 类型声明
│   │
│   └───utils                    #专项算法引擎与通用工具
│       ├───animation            #贝塞尔路径/2D 镜头震屏烘焙与 FFT 音频律动算法
│       ├───charArt              #字符字/画生成与 M7 原图几何图元拟合引擎
│       ├───common               #ID 区间压缩、时间格式化与字段校验工具
│       ├───creation             #高级批量生成算法、公式解析与预设读写校验
│       ├───io                   #B 站发送前体检修复与多格式字幕/EXO 导入
│       └───specialChars         #特殊字符/Emoji/Unicode 索引与输入框光标插入
│
└───src-tauri                    #Tauri 桌面端 Rust 后端与打包配置
    │   .gitignore
    │   build.rs
    │   Cargo.lock
    │   Cargo.toml
    │   tauri.conf.json
    │
    ├───capabilities             #应用权限配置
    │       default.json
    │
    ├───icons                    #桌面端各平台应用图标
    │       ...
    │
    └───src                      #Rust 后端源码
        │   lib.rs
        │   main.rs
        │
        ├───library              #弹幕模板与高级创建预设本地读写管理
        ├───mcp                  #MCP 本机 HTTP 桥接服务与文件读写命令
        ├───projects             #文件夹工程、单文件导入、备份与媒体管理
        ├───system               #应用配置日志、窗口托盘、原生对话框、文件工具与媒体授权
        └───video_export         #FFmpeg 管道编码、分片写入、独立渲染窗口与跨平台截图
```

</details>

# 相关项目

- 一些工具脚本，用于解决一些在m7编辑器中难以处理的小问题：https://github.com/qmwNEbrVt2233/SVxml_.srt_.exo
- 弹幕制作配套的skill，让AI丝滑使用此工具制作弹幕：https://github.com/qmwNEbrVt2233/danmaku-skill
- 弹幕发送工具，最终上传时的稳定选择：https://github.com/qmwNEbrVt2233/DMsender_CLI
- MCP服务源代码：[分支：MCP-server](https://github.com/qmwNEbrVt2233/m7-editor/tree/MCP-server)
- 网页版部署代码：[分支：gh-pages](https://github.com/qmwNEbrVt2233/m7-editor/tree/gh-pages)
- 演示工程下载：[m7-editor_v1.8.0_projectExample.zip](https://github.com/qmwNEbrVt2233/m7-editor/releases/download/1.8.0/m7-editor_v1.8.0_projectExample.zip)
- 模板样例包下载：[templatePack_v1.9.0.zip](https://github.com/qmwNEbrVt2233/m7-editor/releases/download/1.9.0/templatePack_v1.9.0.zip)

# 联系作者

- bilibili
  - 个人主页：[jerryeee](https://space.bilibili.com/108382388)
- QQ
  - 邮箱：1968029490@qq.com
  - 弹幕art研究社：[1006093326](https://qm.qq.com/q/4T5woMsPY4)
  - 作者的小群：[710815012](https://qm.qq.com/q/3exSBilgmk)

# License

MIT License
