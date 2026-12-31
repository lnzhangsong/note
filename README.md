# Note — 自托管笔记

一个可自托管的个人知识库：React 19 + BlockNote 块编辑器，Fastify + SQLite（Node 内置 `node:sqlite`），单密码登录，支持 Docker 一键部署。

## 功能概览

- **文档与组织**：空间、文件夹（支持子文件夹与展开文档）、标签、收藏、全文搜索、快速打开（⌘/Ctrl+K）、回收站。
- **编辑器**：段落、标题、列表（无序/编号/待办/折叠）、引用、代码块（语法高亮、行号、语言标签、主题切换、提醒、全屏）、表格（尺寸选择、列宽拖拽、合并拆分、单元格背景、表头、边框/圆角/条纹行）、图片（灯箱、说明/替代文本、缩放、预设比例与裁剪、多图排版与拖拽排序）、文件、链接卡片、页面链接与反向链接、提示框、KaTeX 公式（块级与行内）、Mermaid、分页符、四种分隔线、块菜单/右键菜单/组合分组。
- **页面与外观**：页面图标、封面上传/渐变、页面样式（配色、字体、宽度、间距、预设）、分隔符样式、深色/浅色/跟随系统。
- **批注与反馈**：选区评论、表情回应，顶栏批注面板。
- **版本与数据安全**：自动/手动版本快照与恢复、回收站（恢复/永久删除）、整站数据库备份与恢复（每日自动备份、最近 10 份轮转）。
- **模板与导入导出**：84 个内置模板；模板 JSON、Markdown、ZIP 导入；Markdown / JSON / HTML 导出与打印/PDF。
- **其他**：自动保存、图片/视频素材本地化、窄屏基本适配。

## 快速开始

要求：**Node 24+**、**pnpm 12**。

```bash
cp .env.example .env      # 至少设置 APP_PASSWORD
pnpm install
pnpm build
pnpm start                # http://127.0.0.1:8788
```

首次启动会在数据目录创建 SQLite 数据库、上传目录与备份目录。

### 开发模式

```bash
pnpm dev
# 前端 Vite HMR: http://127.0.0.1:8788
# 后端 API:     http://127.0.0.1:8789
```

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `APP_PASSWORD` | 无（必须设置） | 登录密码，公网部署务必使用强密码 |
| `PORT` | `8788` | 服务监听端口 |
| `HOST` | `127.0.0.1` | 监听地址；Docker 内为 `0.0.0.0` |
| `COOKIE_SECURE` | `0` | HTTPS 下设为 `1` |
| `DATA_DIR` | `./data` | 数据目录（SQLite、uploads、backups） |
| `WEB_DIST` | `./web/dist` | 前端构建产物目录（可选） |
| `SITE_ADDRESS` | — | 仅 Caddy HTTPS 部署使用，如 `notes.example.com` |
| `TZ` | `Asia/Shanghai` | 时区 |

## Docker 部署

VPS 需要 Docker + Docker Compose，以及解析到该机器的域名。

1. 上传项目到服务器，例如 `/opt/note`。
2. 在项目根目录创建 `.env`：

```dotenv
APP_PASSWORD=换成一个强密码
COOKIE_SECURE=1
SITE_ADDRESS=notes.example.com
TZ=Asia/Shanghai
```

3. 启动：

```bash
# 仅本机/反代访问（端口绑定 127.0.0.1:8788）
docker compose up -d --build

# 带 Caddy 自动 HTTPS
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d --build
```

4. 更新版本：拉取代码后重新执行 `up -d --build`。

## 开发与测试

```bash
pnpm typecheck     # 前后端类型检查
pnpm test          # 单元测试 + 服务端集成测试
pnpm build         # 构建前端与后端
pnpm test:e2e      # Playwright 端到端测试（需先 build，并安装 Chrome）
pnpm check:links   # 检查文档父子链接与孤儿/环
```

## 数据与备份

- 所有运行数据位于 `DATA_DIR`（默认 `data/`）：SQLite 数据库、`uploads/` 上传文件、`backups/` 备份。
- 备份仅覆盖数据库；`uploads/` 等附件需自行备份。
- 数据目录、`.env` 与日志文件均已加入 `.gitignore`，不要提交到版本库。

## 安全建议

- 首次部署必须修改 `APP_PASSWORD`，避免使用弱口令。
- 通过 HTTPS 提供服务，并设置 `COOKIE_SECURE=1`。
- 应用默认只监听 `127.0.0.1`；公网访问请置于 Caddy/Nginx 等反向代理之后。
- 定期备份数据库与上传目录。

## 项目结构

```text
web/      前端（React + Vite + BlockNote）
server/   后端（Fastify + SQLite，模板与种子数据）
e2e/      端到端测试（Playwright）
docs/     路线图与实现说明
data/     运行数据（不入库）
```

更多说明：[路线图](docs/roadmap.md) · [样式审计](docs/style-audit.md)
