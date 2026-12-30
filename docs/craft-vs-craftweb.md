# Craft 3.7.4 vs Craft Web — 主要功能差距对比

> 说明：Craft 侧信息来自对 macOS 3.7.4 客户端的静态逆向（符号、字符串、本地化文案、84 个官方模板）以及实际操作界面；具体交互细节未逐一动态验证。Craft Web 侧以当前代码与 ego-browser 实测为准（2026-12-30）。
>
> **更新提示**：本文是较早的总体差距对比，部分 Craft Web 状态已过时（现已支持深浅主题、页面样式、Mermaid/KaTeX/callout/bookmark、pageCard 子页与首页真实预览卡）。最新状态、问题与路线图见 [roadmap.md](roadmap.md)。

## 一句话总结

**Craft** 是成熟的多端协作知识库：原生客户端 + 云同步 + 实时协作 + 对象数据库（多维表格）+ 白板 + AI 助手 + 任务/日历/每日笔记 + 发布分享。

**Craft Web** 是单用户自托管的「Craft 文档核心」：文档 + 块编辑器 + 空间/文件夹/收藏/标签 + 全文搜索 + 84 个官方模板 + 图标/封面 + Craft 模板/ZIP/Markdown 导入。能做到个人日常笔记的骨架，但离 Craft 完整产品还差很多模块。

## 总览表

| 模块 | Craft 3.7.4 | Craft Web | 状态 |
| --- | --- | --- | --- |
| 平台/客户端 | 原生 macOS（Catalyst）+ iOS/iPad + Windows + Android + Web | 纯 Web（桌面浏览器，窄屏勉强可用） | 差距大 |
| 账号与租户 | 邮箱/Apple/Google/Microsoft SSO、团队/访客/权限、Setapp、订阅权益 | 单密码单用户；无团队/角色/访客/订阅 | 定位不同 |
| 空间 | 个人/团队空间、空间图标与设置、成员管理 | 新建/切换空间；API 支持改名/图标，UI 仅新建与切换 | 部分 |
| 文件夹 | 多层文件夹、拖拽/移动/排序 | 多层数据模型；侧栏暗/亮主题、收藏/文件夹/标签分组、折叠/重命名/删除；文档可下拉移动；无拖拽排序/图标编辑；已归档示例文档 | 部分 |
| 收藏 | 星标/收藏、侧栏收藏 | 星标 + 跨空间收藏视图 | 基本对齐 |
| 标签 | 标签设置、颜色、Tag Rules 自动标签、筛选 | 手动标签 + 侧栏筛选；无颜色/规则/自动标签/管理 | 部分 |
| 文档页 | 页面图标、封面、多种页面样式、回收站、历史、复制、置顶、模板、每日笔记 | 图标、封面（渐变/上传）、页面样式（纸面/主题/字体/分隔符/宽页/间距）、所属文件夹、标签、收藏、置顶、自动保存；无回收站/历史版本/发布页 | 部分 |
| 块编辑器基础块 | 段落、标题、列表、待办、折叠、代码、引用、分隔线、图片、视频、文件、表格、链接 | 段落、标题、4 种列表、引用、代码块、分隔线、表格、图片、视频、文件、链接（BlockNote 提供，中文） | 基本可用 |
| 高级块 | 对象/对象数据库、白板/绘图、Mermaid、公式、embed、smart link/bookmark、PDF 等 | Mermaid、KaTeX、callout、bookmark、pageLink 已实现；对象数据库/白板/embed/PDF 仍缺，对象块导入为占位文字 | 部分 |
| 对象数据库（多维表格） | 核心功能：schema、属性类型（select/multiSelect/relation/person/media/number/date/checkbox/linkToBlock）、table 视图、filters/sort/group/calculation；模板中大量使用 | 无 | 缺失（大） |
| 白板 | 内嵌 Excalidraw 白板、手绘、图片 | 无 | 缺失 |
| 任务/提醒/日历 | 待办块 + 任务视图、提醒/循环/位置触发、日历、跨文档任务 | 仅编辑器里的待办复选框 | 缺失 |
| 每日笔记 | Daily Notes、Daily Note 模板、日期导航 | 无（只有官方模板手动创建） | 缺失 |
| 全文搜索 | 快速搜索、内容索引、CoreSpotlight、搜索过滤 | 标题+正文内容搜索（服务端），结果带片段，无排名/高亮/过滤 | 部分 |
| 模板 | 官方+自定义模板、模板管理、插入现有文档、每日笔记模板 | 84 个官方模板中心一键成文 + Craft JSON 导入；无自定义模板/插入现有文档 | 部分 |
| 导入 | Notion、Evernote、Google Docs、Readwise、Markdown、TextBundle、Craft JSON 等 | Craft 块树 JSON、Markdown、ZIP（Markdown/TextBundle + 素材本地化）、本应用 JSON；ZIP 不重建目录为文件夹 | 部分 |
| 导出/发布 | Markdown/PDF/DOCX/TextBundle 等导出；发布网页、自定义域名、秘密链接 | Markdown/JSON 导出；无 PDF/DOCX/发布 | 部分/缺失 |
| 资源/附件 | 图片/视频/文件上传、云同步、客户端缓存 | 上传到 `uploads/`；导入时把 Craft 远程图片/视频下载本地化；无配额/访问控制/资源管理 | 部分 |
| AI 助手 | Craft Agent 工具集、远程模型、BYOK/OpenAI、MLX 本地模型、Apple FoundationModels、MCP Server、Imagine | 无 | 缺失（大） |
| 实时协作 | 多人实时协作、在线光标、评论、@提及、活动 | 无 | 缺失（大） |
| 版本/备份 | 云端备份、文档活动、版本恢复、外部位置文件历史 | 无版本历史；仅能手动备份 SQLite + uploads | 缺失 |
| 分享/权限 | 发布分享页、自定义域名、权限/访客、秘密链接 | 无 | 缺失 |
| 通知/系统集成 | 通知中心、提醒通知、Share Extension、Widgets、App Intents、Quick Entry、Drafts/Things/Notion 等集成 | 无 | 缺失 |
| 离线 | 离线文档、设备上外部位置、离线 AI | 无 PWA/离线；服务器不可达时不可用 | 缺失 |
| 同步 | 本地 Realm + WebSocket 实时同步、多设备 | 单服务端 SQLite，多设备经浏览器访问同一实例；无本地优先同步 | 架构不同 |
| 多语言/主题 | 15 种语言、深色模式、页面主题/字体/标签颜色等 | 中文硬编码（BlockNote 中文）；深/浅主题切换、默认深色、页面主题/字体/纸面/分隔符；无跟随系统/多语言/标签颜色 | 部分 |
| 快捷键/命令 | 完整命令、Quick Open、快捷键、拖拽交互 | BlockNote 自带编辑快捷键；无全局 Quick Open/命令面板 | 部分 |
| 安全模型 | OAuth/SSO、沙盒、Keychain、角色权限、加密传输 | 单密码 + HttpOnly 会话 + 建议 HTTPS/Cookie Secure；无 2FA/角色/审计 | 定位不同 |
| 数据主权 | SaaS 云、闭源、订阅制 | 自托管 Docker、数据在自己 VPS/SQLite，可完全自持 | Craft Web 优势 |

## 实现方式上的根本差异

| 维度 | Craft | Craft Web |
| --- | --- | --- |
| 形态 | 原生客户端 + 云端服务 | Web 前端（React 19 + BlockNote 0.59）+ 自研后端（Fastify 5 + Node `node:sqlite`） |
| 数据模型 | 原生 Realm 对象模型 + 块树 + CRDT 风格同步事务 | SQLite 单表 documents（blocks JSON 字符串）+ spaces/folders 表；搜索依赖提取的 `search_text` |
| 导入方式 | 内部同构格式 | **转换器**（`server/src/craftImport.ts`）：Craft 块树 → BlockNote 块；对象数据库/白板等不可表达内容会占位或丢失 |
| 编辑体验 | 自研块编辑器（CBE_*）+ 原生排版 | BlockNote/ProseMirror 编辑器；斜杠菜单、拖拽手柄、表格等由 BlockNote 提供，并非 Craft 原生行为 |
| 同步/协作 | WebSocket 实时同步、离线优先、多端 | REST 自动保存（700ms 防抖），无多人并发处理、无冲突合并 |
| 认证 | OAuth/SSO/订阅权益/设备管理 | 单一 `APP_PASSWORD` + 30 天会话 Cookie |
| 规模 | 面向团队、海量文档、多端 | 单用户/小规模；列表全量加载、无分页/压测/回收站 |
| 数据主权 | 官方云 | 自己的 VPS，Docker 部署，备份自行负责 |

## 渲染/样式还原的差距

- Craft Web 用 BlockNote 渲染，视觉外壳已按 Craft 重做（暖灰背景、白色圆角主面板、卡片墙、页内大标题、封面、图标、轻量侧栏）；但编辑器内部排版、间距、工具栏、拖拽交互仍是 BlockNote 的，不是 Craft 原生。
- 导入时的样式只映射了：粗体/斜体/删除线/行内代码/链接、Craft `color`→BlockNote 命名文字色、`highlightColor`→背景高亮、对齐、封面（`coverImage*` 字段）；Craft 的页面主题、字体、背景装饰、页面样式、精确色值（只取最近命名色）、callout/装饰等会丢失或降级。
- 对象数据库、白板、高级块、Mermaid/公式等无法用 BlockNote 默认块表达，导入会显示占位文字。

## 如果继续补，优先级建议

- **P1（个人日常体验最明显）**：任务汇总视图 + 每日笔记、版本历史/快照（SQLite 快照即可）、PWA 离线阅读、ZIP 目录重建为文件夹、自定义模板 + 模板插入现有文档。
- **P2（向 Craft 靠拢的大模块）**：对象数据库（先用 BlockNote 自定义块/表实现轻量版）、白板（Excalidraw 嵌入）、AI 助手（可接 OpenAI/本地模型）、多人协作（Yjs 或锁定单写）、发布分享。
- **不建议为「用官方 Craft 客户端连自己服务器」再投入**：之前分析过客户端 API 写死且协议私有，自研前端 + 自有后端是更现实的数据主权路线。

## 结论

作为**个人自托管笔记**：Craft Web 的文档/组织/搜索/模板/导入已经可用，但距离 Craft 日常体验还差任务与每日笔记、版本历史、离线与更完整的导入。

作为**Craft 完整替代品**：还差对象数据库、白板、AI、协作、发布、通知/系统集成、多端 App 等大模块，工程量和 Craft 多年的产品积累不在一个量级——更适合按上面的 P1/P2 按需选择，不必追求 1:1。
