# 相册系统（Local Photo Album）

![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.5-339933?logo=node.js&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-2F3241?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-blue)
![License](https://img.shields.io/badge/license-MIT-green)

基于 **React + Node.js + SQLite** 的本地相册管理系统：加载本地磁盘文件夹、给图片打标签、按标签过滤浏览，并提供桌面版（Electron）与浏览器版两种运行方式。

> **为什么需要本地后端？** 浏览器安全沙箱禁止网页直接读取本地磁盘。本项目由一个本地 Node 服务负责扫描文件夹、建立索引，并以 HTTP 方式把图片提供给前端。所有数据只在本机流转，**不上传任何内容到云端**。

---

## 目录

- [功能特性](#功能特性)
- [快捷键](#快捷键)
- [系统架构](#系统架构)
- [快速开始](#快速开始)
- [自动打包与发布（GitHub Actions）](#自动打包与发布github-actions)
- [项目结构](#项目结构)
- [数据表结构](#数据表结构)
- [API 参考](#api-参考)
- [配置](#配置)
- [安全与隐私说明](#安全与隐私说明)
- [常见问题](#常见问题)
- [许可证](#许可证)

---

## 功能特性

### 文件夹与导入
- 浏览磁盘目录（Windows 自动列出各盘符），递归扫描导入图片
- **增量导入**：重复扫描不产生重复记录，只新增或更新变化的图片
- **大文件夹友好**：异步分批扫描 + 实时进度（已遍历项数、发现图片数、入库进度），导入期间界面不假死，可随时查看服务健康状态
- 单文件夹数千张图片（实测 9300+ 张）稳定入库

### 浏览与检索
- 图片网格浏览、大图详情、文件信息展示（尺寸 / 大小 / 修改时间 / 路径）
- 文件名搜索，按修改时间 / 文件名 / 大小排序
- 支持 `jpg / png / gif / bmp / webp / avif / tif` 等常见格式
- 图片以 **HTTP Range** 方式流式传输，大图浏览更流畅
- 详情模式支持**上一张 / 下一张**导航，并显示当前位置（如 `3 / 120`）

### 标签
- 给图片添加 / 移除标签，支持在详情内即时输入创建新标签
- 侧边栏一键新建、删除标签
- 多选图片**批量打标签**
- 标签过滤支持「任一标签」与「同时满足全部标签」两种模式

### 全屏预览
- 窗口内全屏 / 系统全屏（`F` 键）两种模式
- 滚轮 / 按钮缩放（25%–600%，以鼠标位置为中心）、拖动平移、双击放大、一键适应屏幕
- 上一张 / 下一张循环翻页、**自动播放**（2.8 秒 / 张）
- 完整的键盘快捷键支持（见下表）

### 删除与移除
- 图片支持两种删除：**从相册移除**（仅删索引，保留磁盘文件）与**从磁盘删除**（永久删除，二次确认，不可恢复）
- 批量删除同样支持上述两种模式
- 文件夹支持两种移除：**从相册移除**（保留磁盘文件夹）与**从磁盘删除整个文件夹**（递归永久删除，二次确认）
- 内置安全校验：拒绝删除磁盘根目录、用户主目录、系统目录、AppData、项目目录、数据目录及其祖先目录

### 保险箱（私密文件夹）
- **首次使用设置密码**：密码使用 `scrypt` 加盐哈希保存到本地数据库，不上传；之后每次打开需输入密码解锁
- **移入保险箱**：主相册的文件夹可一键移入保险箱——**不移动文件夹物理位置**，直接对原路径执行 Windows 命令 `attrib +s +h "目标文件夹路径"` 设为**系统+隐藏**属性；图片索引、标签一并保留
- **保险箱内直接导入**：支持直接导入文件夹（保留原位置，仅 `attrib +s +h` 隐藏）或勾选图片文件导入（移动到数据目录 `.vault` 下自动创建「直接导入-时间」文件夹），导入后同样隐藏
- **解锁浏览**：解锁后侧边栏显示保险箱文件夹，可正常浏览大图/详情/全屏预览；锁定状态下接口与媒体流均拒绝访问
- **临时显示**：可对某个文件夹执行 `attrib -s -h "目标文件夹路径"` 临时在磁盘上显示；在**锁定/关闭保险箱**（含页面关闭、应用退出、服务重启）时自动重新执行 `attrib +s +h` 隐藏
- **移出保险箱**：文件夹保持在原位置，仅执行 `attrib -s -h "目标文件夹路径"` 取消系统+隐藏属性，恢复显示并重新回到主相册（历史已移入 `.vault` 的文件夹会移回 `origin_path`）

### 系统设置（开机密码）
- 侧边栏「系统」区新增**系统设置**入口，Electron 原生菜单「文件 → 系统设置」（`Ctrl+,`）也可打开
- 开机密码为**可选项**，支持首次设置、修改（需旧密码）、取消（需当前密码）、立即锁定
- 启用后打开软件先显示锁屏页，输入正确密码才能进入主界面；未解锁时不会加载任何业务数据
- 后端全局门禁：所有 `/api/*` 与 `/media/*` 请求都需有效会话令牌（`X-Startup-Token` 或 `?startupToken=`），直接访问接口或图片地址同样被拦截
- 令牌只存在于服务进程内存，软件/服务重启后自动失效，需重新输入密码

### 系统设置（自动锁定）
- 系统设置弹框可选择**自动锁定超时时间**：关闭（默认）、快捷 1 / 5 / 15 / 30 分钟，或自定义 1～1440 分钟整数
- **仅在设置了开机密码后有效**；取消开机密码后自动锁定不再生效（偏好保留，重新启用密码后恢复）
- 在设定时长内无任何操作（鼠标移动/点击、键盘、滚轮、触摸、滚动、窗口获得焦点）即自动锁定，清除服务端会话并回到开机密码界面，锁屏会提示「长时间无操作，已自动锁定」
- **全屏预览的自动播放模式不计时**：播放期间暂停空闲计时，结束播放后重新从完整时长开始计时
- 服务端只保存配置并在前端到时调用 `/api/settings/lock` 清除会话，因此所有已打开窗口会同时失效

### 桌面版（Electron）
- 前后端、数据库全部打包，双击 `exe` 即可使用，无需单独启动服务
- 应用数据与开发模式**隔离**，保存在系统用户目录
- 端口被占用时（如 `EADDRINUSE :3001`）自动顺延到 3002 / 3003…，桌面窗口自动适配实际端口，可与浏览器版共存
- 原生菜单支持「导入文件夹」与「系统设置」

---

## 快捷键

**全屏预览**

| 按键 | 功能 |
|---|---|
| `←` / `→` | 上一张 / 下一张（循环） |
| `+` / `=` | 放大 |
| `-` / `_` | 缩小 |
| `0` | 复位 / 适应屏幕 |
| 滚轮 | 以鼠标为中心缩放 |
| 拖动 / 双击 | 平移 / 快速放大 |
| `空格` | 开始 / 暂停自动播放 |
| `F` | 切换系统全屏 |
| `Esc` | 退出全屏预览 |

**图片详情**

| 按键 | 功能 |
|---|---|
| `←` / `→` | 上一张 / 下一张 |
| `Esc` | 关闭详情 |

> 在输入框中输入时，方向键不会被劫持。

---

## 系统架构

```mermaid
flowchart LR
    subgraph Client["客户端"]
        UI["React 18 + Vite 6<br/>网格 / 详情 / 全屏 / 标签"]
    end
    subgraph Shell["运行外壳"]
        BROWSER["浏览器 dev 模式"]
        ELECTRON["Electron 桌面版"]
    end
    subgraph Server["本地服务"]
        API["Express REST API<br/>/api/* + /media/*"]
        DB[("SQLite<br/>node:sqlite")]
        FS[("本地磁盘<br/>图片原文件")]
    end
    BROWSER --> UI
    ELECTRON --> UI
    UI -- "HTTP /api /media" --> API
    API <--> DB
    API -- "扫描 / 流式读取" --> FS
```

开发模式下 Vite 将 `/api`、`/media` 代理到后端；桌面版由 Electron 主进程内嵌 Express 并静态托管构建产物 `dist`。

---

## 快速开始

### 环境要求

- **Node.js 22.5+**（需内置 `node:sqlite`；桌面版打包用 Electron 45，内置 Node 24）
- Windows 10/11（其他平台可运行浏览器版，桌面版脚本与打包配置针对 Windows）

### 方式一：Electron 桌面版（推荐）

无需浏览器，双击即用，前后端与数据库全部打包在一起。

**直接运行已打包版本**：双击 `release-app\相册系统.exe`（免安装目录版）。

**开发调试**：

```bash
npm install
npm run electron
```

**自行打包 exe**：

```bash
npm run dist       # 生成 NSIS 安装包 + 便携版，输出到 release/
npm run dist:dir   # 仅生成免安装目录版，输出到 release/win-unpacked/
```

> 打包使用国内镜像加速，配置见 `.npmrc`。桌面版应用数据保存在 `%APPDATA%/<应用名>/album-data/album.db`，与开发模式隔离。

### 方式二：浏览器版

双击项目根目录的 `一键启动.bat`，脚本会自动安装依赖、启动前后端并打开浏览器。或手动运行：

```bash
npm install
npm run dev
```

- 前端：<http://localhost:5173>
- 后端 API：<http://localhost:3001>
- 数据库：`data/album.db`

点击左侧「＋ 导入文件夹」，浏览并进入目标目录，点击「导入此文件夹」即可开始扫描。

**生产构建**：

```bash
npm run build
npm run preview
```

> 桌面版与浏览器版共用同一套前后端代码，区别仅是外壳不同。

---

## 自动打包与发布（GitHub Actions）

仓库已配置 `.github/workflows/release.yml`，推送代码后由 GitHub 云端自动打包，无需本机安装 electron-builder（也绕开了本机安全策略对批量文件操作的限制）。

**触发方式**

| 触发条件 | 行为 |
|---|---|
| 推送任意标签（如 `V1.0.2`） | 三平台并行打包，安装包自动上传到该标签对应的 GitHub Release（直接发布，可下载） |
| 推送到 `main` 分支 | 仅打包并上传为 Artifacts，用于验证（**不会**发布 Release） |
| 在 Actions 页手动 Run workflow | 默认仅打包并上传为 Artifacts；若在 `tag` 输入框填写版本号（如 `V1.0.2`），则把产物发布到该标签的 Release（标签不存在时会按大小写自动匹配，仍未找到则在本次构建的提交上创建） |

**产出平台**：Windows x64（NSIS 安装包 + 便携版）、macOS x64（dmg/zip）、Linux x64（AppImage）。标签触发后，安装包直接出现在对应 **Release** 的 Assets 里；非标签触发的构建则保存在工作流的 **Artifacts** 中。

**产物文件名为什么是英文**：GitHub 会静默剥离 Release 资产名中的所有非 ASCII 字符。若直接用中文 `productName` 命名，`相册系统-1.0.2.dmg` 会变成 `-1.0.2.dmg`，且安装版与便携版剥掉中文后同名互相覆盖。因此 `package.json` 为各平台显式配置了 ASCII 的 `artifactName`，而中文 `productName` 仍然保留——窗口标题、安装目录、桌面快捷方式显示的都是中文。

以 `version = 1.0.2` 为例，产物名为：

```
LocalPhotoAlbum-Setup-1.0.2-win-x64.exe       # NSIS 安装包
LocalPhotoAlbum-Portable-1.0.2-win-x64.exe    # 免安装便携版
LocalPhotoAlbum-1.0.2-mac-x64.dmg / .zip
LocalPhotoAlbum-1.0.2-linux-x64.AppImage
```

**打一个版本发布**：

```bash
# 先在 package.json 里把 version 改成与标签一致，再提交
git add .
git commit -m "release: V1.0.2"
git push

git tag V1.0.2                # 标签必须打在含本次提交的 commit 上
git push origin V1.0.2        # 单独推标签才会触发；普通 git push 不带标签
```

随后到仓库 **Actions** 页查看打包进度，完成后到 **Releases** 页即可在 Assets 中看到各平台安装包。

**几点说明**：

- 发布由 `release.yml` 里的 `gh release` 命令显式完成：先创建该标签的 Release，再逐个上传安装包。因此即使 Release 是事先手动建好的，产物也会正确追加进去，不会出现「只有源码、没有安装包」的情况。
- 发布 job 不检出代码，因此通过环境变量 `GH_REPO` 告知 `gh` 目标仓库；缺少它时 `gh` 会报 `fatal: not a git repository`。
- 使用内置的 `secrets.GITHUB_TOKEN`，无需手动配置 Token；公开仓库 Actions 免费不限量，私有仓库免费额度约 2000 分钟/月，打一次包几分钟，够用。
- workflow 用环境变量覆盖了 `.npmrc` 中的国内镜像，让海外 runner 从官方源下载 Electron，避免下载失败。
- macOS 产物未签名，首次打开需在「系统设置 → 隐私与安全性」中手动允许；如需正式分发，在仓库 Secrets 配置 Apple 证书后开启签名与公证。

---

## 项目结构

```
.
├── .github/workflows/
│   └── release.yml         # GitHub Actions：三平台打包 + 发布 Release
├── electron/               # Electron 外壳
│   ├── main.js             # 主进程：内嵌 Express、窗口管理、原生菜单、端口顺延
│   └── preload.js          # 预加载脚本，暴露 window.electronAPI
├── server/                 # 本地后端
│   ├── index.js            # Express REST API、媒体流、文件夹删除安全校验、开机密码门禁
│   ├── vault.js            # 保险箱：密码/会话、移入移出、attrib 隐藏/显示、保险箱导入
│   ├── settings.js         # 系统设置：开机密码哈希、会话令牌、自动锁定配置、全局访问守卫
│   ├── db.js               # SQLite 建表 / 迁移 / transaction 兼容层
│   └── fsUtils.js          # 目录浏览、异步分批扫描、图片尺寸识别
├── src/                    # React 前端
│   ├── App.jsx             # 主界面、状态管理、批量操作、导航、保险箱状态、开机密码门禁
│   ├── api.js              # 前端 API 封装（含保险箱令牌与开机令牌）
│   ├── styles.css          # 全局样式
│   └── components/
│       ├── FolderPicker.jsx      # 导入弹窗 + 进度
│       ├── PhotoGrid.jsx         # 图片网格
│       ├── PhotoDetail.jsx       # 图片详情、标签编辑、删除
│       ├── FullscreenViewer.jsx  # 全屏预览、缩放平移、自动播放
│       ├── NewTagModal.jsx       # 新建标签
│       ├── VaultModal.jsx        # 保险箱密码设置/解锁/文件夹管理
│       ├── VaultImportPicker.jsx # 保险箱内直接导入文件夹或图片文件
│       ├── StartupLock.jsx       # 开机密码锁屏
│       └── SettingsModal.jsx     # 系统设置（开机密码、自动锁定超时）
├── data/                   # 浏览器版数据库（运行时生成）
├── dist/                   # 前端构建产物（运行时生成）
├── 一键启动.bat             # 浏览器版一键启动
├── 启动桌面版.bat           # 桌面版启动
├── 打包桌面版.bat           # 桌面版打包
└── vite.config.js          # 前端配置与 API 代理
```

---

## 数据表结构

| 表 | 字段 | 说明 |
|---|---|---|
| `folders` | `id, path, name, last_scan, vault, origin_path, temp_shown` | 已导入的文件夹；`vault=1` 表示在保险箱中（文件夹保留在原位置），`origin_path` 仅兼容记录历史已移动文件夹的原位置，`temp_shown=1` 表示临时显示在磁盘 |
| `photos` | `id, folder_id, path, filename, mtime, size, width, height, added_at` | 图片索引 |
| `tags` | `id, name, color, created_at` | 标签 |
| `photo_tags` | `photo_id, tag_id, created_at` | 图片与标签的多对多关联 |
| `vault_config` | `id, password_hash, salt, created_at, updated_at` | 保险箱密码（`scrypt` 加盐哈希与盐值） |
| `app_settings` | `id, startup_password_hash, startup_salt, auto_lock_minutes, updated_at` | 系统设置；开机密码启用时保存 `scrypt` 加盐哈希与盐值；`auto_lock_minutes` 为自动锁定超时分钟数（0 = 关闭） |

通过外键级联删除保证数据一致性；数据库层封装了 `transaction()` 兼容层，便于在不同 SQLite 驱动间切换。

---

## API 参考

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/roots` | 列出磁盘根目录 |
| `GET` | `/api/dirs?path=` | 浏览目录 |
| `POST` | `/api/import` | 导入文件夹（body: `{ path }`） |
| `GET` | `/api/import/progress` | 查询导入进度 |
| `GET` | `/api/folders` | 文件夹列表 |
| `DELETE` | `/api/folders/:id` | 从相册移除文件夹（保留磁盘文件） |
| `DELETE` | `/api/folders/:id/disk` | 递归删除整个磁盘文件夹 + 索引 |
| `GET` | `/api/photos?tags=&mode=&search=&folder=&sort=` | 图片列表与过滤 |
| `GET` | `/api/photos/:id` | 单张图片详情 |
| `DELETE` | `/api/photos/:id` | 仅移除索引（保留磁盘文件） |
| `DELETE` | `/api/photos/:id/disk` | 删除磁盘原文件 + 索引 |
| `POST` | `/api/photos/batch-delete` | 批量删除（body: `{ ids, fromDisk }`） |
| `GET` | `/media/:id` | 图片文件流（支持 Range） |
| `GET` | `/api/tags` | 标签列表 |
| `POST` / `PUT` / `DELETE` | `/api/tags` | 新建 / 更新 / 删除标签 |
| `POST` | `/api/photos/:id/tags` | 给图片打标签（按 ID 或名称） |
| `DELETE` | `/api/photos/:id/tags/:tagId` | 移除图片标签 |
| `POST` | `/api/photos/batch-tags` | 批量打标签 |
| `GET` | `/api/vault/status` | 保险箱是否已设置密码、当前请求是否已解锁 |
| `POST` | `/api/vault/setup` | 首次设置保险箱密码（body: `{ password }`），返回会话令牌 |
| `POST` | `/api/vault/unlock` | 解锁保险箱（body: `{ password }`），返回会话令牌 |
| `POST` | `/api/vault/lock` | 锁定保险箱，并自动重新隐藏临时显示的文件夹 |
| `GET` | `/api/vault/folders` | 保险箱文件夹列表（需解锁） |
| `POST` | `/api/vault/move-in/:id` | 将主相册文件夹移入保险箱（原地 `attrib +s +h`，不移动位置） |
| `POST` | `/api/vault/move-out/:id` | 将文件夹移出保险箱（原地 `attrib -s -h`，不移动位置） |
| `POST` | `/api/vault/folders/:id/reveal` | 临时在磁盘显示文件夹（`attrib -s -h`） |
| `POST` | `/api/vault/folders/:id/hide` | 重新隐藏文件夹（`attrib +s +h`） |
| `DELETE` | `/api/vault/folders/:id` | 永久删除保险箱中的文件夹 |
| `POST` | `/api/vault/import-folder` | 直接在保险箱中导入文件夹（body: `{ path }`） |
| `POST` | `/api/vault/import-files` | 直接在保险箱中导入图片文件（body: `{ paths: [] }`） |
| `GET` | `/api/settings/status` | 开机密码是否已启用、当前请求是否已解锁（公开） |
| `POST` | `/api/settings/unlock` | 校验开机密码并返回会话令牌（body: `{ password }`，公开） |
| `POST` | `/api/settings/startup-password` | 首次设置 / 修改开机密码（修改需 `{ password, oldPassword }` 与有效令牌） |
| `DELETE` | `/api/settings/startup-password` | 取消开机密码（body: `{ password }`，需有效令牌） |
| `POST` | `/api/settings/lock` | 立即锁定，已有令牌全部失效（自动锁定到时同样调用此接口） |
| `GET` | `/api/settings/auto-lock` | 读取自动锁定超时（分钟，0 = 关闭） |
| `PUT` | `/api/settings/auto-lock` | 设置自动锁定超时（body: `{ minutes }`，0～1440 整数；需开机密码已启用并解锁） |
| `GET` | `/api/stats` | 统计信息 |
| `GET` | `/api/health` | 健康检查 |

> 除 `status` / `setup` / `unlock` 外，保险箱接口需携带请求头 `X-Vault-Token`；保险箱图片的 `/media/:id` 需附加查询参数 `?vaultToken=...`（前端已自动处理）。保险箱内接口统一位于 `/api/vault/*`，导入进度复用 `/api/import/progress`。
>
> 启用开机密码后，除 `/api/health`、`/api/settings/status`、`/api/settings/unlock`、`/api/vault/lock` 外，所有 `/api/*` 与 `/media/*` 请求都需携带 `X-Startup-Token`（图片标签用 `?startupToken=...`）；未携带或令牌失效返回 `401` 且 `code: STARTUP_LOCKED`，前端收到后自动回到锁屏。

---

## 配置

通过环境变量调整（一般无需设置，默认值即可满足日常使用）：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3001` | 后端监听端口（被占用时自动顺延） |
| `ALBUM_DB` | `<数据目录>/album.db` | 数据库文件路径 |
| `ALBUM_DATA_DIR` | `./data` | 浏览器版数据目录（桌面版由 Electron 自动设置为用户目录） |

---

## 安全与隐私说明

- **数据不出本机**：扫描、索引、浏览全部在本地完成，无任何云端上传。
- **删除分级**：默认所有删除只移除数据库索引，磁盘文件保留；涉及磁盘永久删除的操作均需**二次确认**且不可恢复，请谨慎操作。
- **删除范围保护**：后端校验并拒绝删除磁盘根目录、用户主目录、系统目录、AppData、项目目录、数据目录及其祖先路径。
- **端口自动避让**：端口被占用不会导致崩溃，后端自动顺延并让桌面窗口加载实际端口。
- **导入期间稳定性**：使用异步分批扫描与事务分批提交，避免大目录导入时界面假死或服务无响应。
- **保险箱保护**：主相册默认不显示保险箱文件夹与图片；未解锁时相关接口与媒体流返回 401/403，保险箱图片响应禁止浏览器缓存；锁定、关闭页面、退出应用或服务重启时都会自动重新隐藏临时显示的文件夹。
- **开机密码保护**：可选启用，密码以 `scrypt` 加盐哈希存于本机数据库且不可找回；启用后由后端全局门禁拦截所有未授权的接口与图片请求，令牌仅存内存、重启即失效。
- **自动锁定保护**：可设置无操作超时，到时清除服务端会话并回到锁屏；全屏自动播放期间不计时，避免播放中被打断。

---

## 常见问题

**Q：导入时报 `Failed to fetch`？**
A：后端服务未启动。请确认已运行「一键启动.bat」或桌面版程序，前端无法连接时会给出相同提示。

**Q：桌面版报错 `EADDRINUSE :::3001`？**
A：说明 3001 端口被其他程序占用。当前版本已支持端口自动顺延，请更新到最新版（桌面版会自动使用 3002 等可用端口）。

**Q：导入大文件夹时程序无响应 / 闪退？**
A：旧版同步扫描会阻塞事件循环。当前版本已改为异步分批扫描并显示实时进度，请更新到最新版。

**Q：为什么用 `node:sqlite` 而不是 `better-sqlite3`？**
A：`better-sqlite3` 需要本地 C++ 编译工具链，在无 Visual Studio 的环境下无法安装。Node 22.5+ 内置的 `node:sqlite` 无需原生编译，满足全部需求。

**Q：忘记开机密码怎么办？**
A：密码以加盐哈希保存，软件内无法找回。可以在关闭软件后直接删除本机数据库 `album.db` 中 `app_settings` 表的 `startup_password_hash` / `startup_salt` 字段（置空），即可取消开机密码；照片与标签数据不受影响。请务必牢记密码。

**Q：删除的图片还能找回吗？**
A：「从相册移除」只删除索引，磁盘文件仍在，重新导入即可恢复；「从磁盘删除」为永久删除，不可恢复。

---

## 许可证

[MIT](./LICENSE) © 2026 dreamos
