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

### 桌面版（Electron）
- 前后端、数据库全部打包，双击 `exe` 即可使用，无需单独启动服务
- 应用数据与开发模式**隔离**，保存在系统用户目录
- 端口被占用时（如 `EADDRINUSE :3001`）自动顺延到 3002 / 3003…，桌面窗口自动适配实际端口，可与浏览器版共存
- 原生菜单支持「导入文件夹」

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
│   ├── index.js            # Express REST API、媒体流、文件夹删除安全校验
│   ├── db.js               # SQLite 建表 / 迁移 / transaction 兼容层
│   └── fsUtils.js          # 目录浏览、异步分批扫描、图片尺寸识别
├── src/                    # React 前端
│   ├── App.jsx             # 主界面、状态管理、批量操作、导航
│   ├── api.js              # 前端 API 封装
│   ├── styles.css          # 全局样式
│   └── components/
│       ├── FolderPicker.jsx      # 导入弹窗 + 进度
│       ├── PhotoGrid.jsx         # 图片网格
│       ├── PhotoDetail.jsx       # 图片详情、标签编辑、删除
│       ├── FullscreenViewer.jsx  # 全屏预览、缩放平移、自动播放
│       └── NewTagModal.jsx       # 新建标签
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
| `folders` | `id, path, name, last_scan` | 已导入的文件夹 |
| `photos` | `id, folder_id, path, filename, mtime, size, width, height, added_at` | 图片索引 |
| `tags` | `id, name, color, created_at` | 标签 |
| `photo_tags` | `photo_id, tag_id, created_at` | 图片与标签的多对多关联 |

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
| `GET` | `/api/stats` | 统计信息 |
| `GET` | `/api/health` | 健康检查 |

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

**Q：删除的图片还能找回吗？**
A：「从相册移除」只删除索引，磁盘文件仍在，重新导入即可恢复；「从磁盘删除」为永久删除，不可恢复。

---

## 许可证

[MIT](./LICENSE) © 2026 dreamos
