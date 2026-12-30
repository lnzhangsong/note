# Craft 功能全景与 craft-web 差距清单

> 2026-12-30 更新：P0 第一轮已完成——右侧检查器 4 tab（插入/格式/样式/信息）、样式面板、格式面板补全、Reading List 版式对齐、Craft 缩进建树修复；详见 craft-web/README.md「第二轮」。

- 依据：实际点击 Craft for macOS 3.7.4 (2859) + 解包资源（84 个模板、translations-en.json 5761 个键、translations-zh-Hans.json 5981 个键、default-schemas、PageStyles、ThemePresets、符号表）。
- 参考截图：craft-web/screenshots/craft-ref/（本轮实际点击取得：插入/格式/样式/信息四个面板、左侧四个侧栏、设置页、Craft 原版 Reading List）。
- 更正此前认知：右侧检查器不是 2 个 tab，而是 **插入 / 格式 / 样式 / 信息 4 个 tab**；样式是完整的页面样式系统。
- 之前为什么没逆向出来：上一轮只做了静态二进制分析（符号/字符串/资源/模板），写出了“存储/网络/架构”报告；没有运行 App 点击 UI，也没有把 5761 条本地化字符串和 84 个模板按用户功能整理。MVP 只需要导入字段，所以这些材料被“够用就好”地截断了。

## 1. 本轮实际点击看到的界面

### 1.1 右侧检查器（4 tab）

#### 插入（8 组，34 项；截图 craft-ref/insert-top.webp、insert-bottom.webp）

| 分组 | 项目 |
| --- | --- |
| 建议 | 卡片、页面、任务列表、表格 / 白板、图片、文件、分页符 |
| 富区块 | 表格、智能链接、白板、代码块 / 公式、Mermaid |
| 集合 | 表格、图库、Kanban |
| 嵌入内容 | 页面、卡片 |
| 分隔符 | 超薄、薄型、常规、小标题 / 分页符 |
| 媒体 | 图片、Unsplash、文件 |
| 列表 | 无序列表、任务列表、折叠列表、编号 |
| 文本样式 | H1 标题、H2 副标题、H3 中标题、St 小标题 / Aa 正文、Ca 说明 |

顶部有拖拽提示和搜索框（插入项可搜）、可拖到文档中。

#### 格式（截图 craft-ref/format.webp、panel-format.png）

- 行内：B / I / S / 代码
- 列表：任务列表、折叠列表、无序列表、编号列表
- 缩进：减少/增加；对齐：左/中/右/两端
- 布局：三档块宽度（小 / 常规 / 中）
- 装饰：焦点 / 块（Focus / Block）
- 颜色：文本色 10 个预设 + 自定义取色器；块背景色 10 个预设 + 自定义取色器
- 选中文字时另有：链接、高亮、评论、行内公式、行内块链接、Smart Link 等（字符串 style.inline.*）

#### 样式（截图 craft-ref/style.webp、panel-style.png；字符串 style.* 323 条）

- 样式预设卡片（此文档为 Geometric）+ 所有样式 / 定制风格
- 颜色：背景 / 文档颜色 / 文本颜色
- 封面：封面图片 + 添加
- 分隔符样式：虚线（可选线型）
- 字体：Aa 系统 / Ss 衬线 / Mono 等宽 / Rr 圆体
- 高级：宽页开关
- 字符串中另有：页面背景（无/纯色/渐变/图片/模糊/沉浸）、页宽、间距（经典/动态）、卡片样式（Default/Sticky/Booklet/Collage/Task/Hero/Emoji Cloud、背景色图、卡片布局）、样式保存/复制/粘贴/设为默认、Washi Tape/Paper/Doodle/Grid、TOC 等
- 模板 pageStyleProps：font-family / background-color / color / card-assets / backdrop / separator-style / theme-id（Reading List：system-mono、#f8eed5、#775225、doodle、D38B5BA8…；实际屏幕呈浅灰纸面，说明 theme-id/card-assets 会覆盖底色）

#### 信息（截图 craft-ref/info.webp、panel-info.png）

- 页面信息：属性（已创建/已更新/作者）、文档审查（检查语法和拼写/获取结构方面的反馈/检查语气/确保清晰）、动作（展示/移动到…/收藏文档/查看备份/删除）、位置、拼写检查、统计·完整文档
- 操作：在页面中查找、快速开启、打开助手、添加评论、组合/取消组合、上移/下移/移至顶部/底部、移动到新文档、移至每日笔记、重命名、剪切/复制/粘贴、删除块、复制深层链接/块链接、导出、查看活动、查看备份、@Links To This Page、提及列表、页内搜索

### 1.2 左侧文档侧栏（4 tab）

| tab | 实际内容 |
| --- | --- |
| 目录 | 用标题/页面/卡片生成目录；空态“使用标题、页面或卡片创建目录” |
| 任务 | 本文档中的任务；空态“本文档中的任务将出现在此处” |
| 附件 | 本页所有链接/图片/文件；实际是智能链接卡片列表 |
| 搜索 | 页内查找 + 上一处/下一处；空态“暂无结果 在文档中” |

### 1.3 其它实际看到的界面

- 顶部左侧：返回、+ 插入、文档图标/标题/位置（如“读书笔记”）；右侧：共享（图标+文字）、检查器按钮、窗口侧栏/全宽切换。
- 窗口侧栏：顶部文档缩略图/标题/“2年前”，可折叠；可多标签（打开设置后出现“设置”tab）。
- 选中/悬停链接块底部浮动条：打开链接、转成文本链接、转成富预览链接、打开、添加表情回应、添加评论、更多。
- 共享：出现“轻松协作/开始使用”引导；字符串确认有 Secret Link、发布到网络、邮件访问、密码、到期、域名限制、QR、社交分享等。
- 设置窗口：空间设置（模板、已发布内容、统计、本地文件夹、标签、空间设置）、常规设置（外观和声音、语言与拼写、高级设置）、你的账户（账户设置、我的订阅、我的空间、集成、助手、通知）、诊断、关于 Craft。
- 外观和声音：系统/浅色/深色、10 个强调色、声音、触感、对应用使用文档样式、减少动画、窗口透明度、5 个应用图标。
- 语言与拼写：语言（简体中文）、拼写检查（已禁用）。
- 模板设置：Daily Note 模板、新建模板。

### 1.4 命令/快捷键（commands.* 356 条）

新建/打开/移动/复制文档与文件夹、每日笔记、快速开启、命令菜单、搜索、侧栏/标签页/窗口、导出/导入、分享、评论、提醒、任务（截止/日程/指派/重复）、块选择/合并/移动、Markdown 快捷输入、Smart Dashes/Quotes、拼写、主题/缩放、演示/焦点模式、备份/活动、Deep link；快捷键分 General/Editing/Style/Documents/Organize/Window/Home Screen。支持命令面板筛选和快捷键徽标。

## 2. Craft 功能全景与 craft-web 现状

图例：✅ 已实现并验证；🟡 部分/近似；❌ 未实现。

### 2.1 应用壳与导航

| 功能 | Craft | craft-web |
| --- | --- | --- |
| 多窗口 / 标签页 | ✅ | ❌ |
| 窗口侧栏（文档列表、可折叠） | ✅ | 🟡 侧栏有列表但不能折叠 |
| 右侧检查器 4 tab | ✅ | 🟡 只有格式/信息 |
| 左侧文档侧栏 4 tab | ✅ | ❌ |
| 快速开启 ⌘O | ✅ | ❌ |
| 命令面板 ⌘K | ✅ | ❌ |
| 页内查找 ⌘F | ✅ | ❌ |
| 全局搜索（FTS5、过滤） | ✅ | 🟡 标题+正文 LIKE |
| 最近删除/回收站 | ✅ | ❌ |
| 每日笔记/日历视图 | ✅ | ❌ |
| 焦点模式/全屏/演示模式 | ✅ | ❌ |

### 2.2 空间、文档与组织

| 功能 | Craft | craft-web |
| --- | --- | --- |
| 空间（切换/新建/图标/设置/成员） | ✅ | 🟡 切换/新建；无图标/设置/成员 |
| 文件夹树（子文件夹/拖拽/重命名/移动） | ✅ | 🟡 单层 + 筛选；无嵌套/拖拽 |
| 收藏、最近、固定（pin） | ✅ | 🟡 只有收藏筛选；无最近/固定 |
| 标签（嵌套/颜色/规则/忽略/pin） | ✅ | 🟡 扁平标签 |
| 文档图标/封面 | ✅ | ✅ emoji + 封面；🟡 无 Unsplash/裁剪 |
| 移动到…/位置 | ✅ | 🟡 仅所属文件夹下拉 |
| 复制文档/复制到… | ✅ | ✅ 复制文档 |
| 自定义模板/每日模板 | ✅ | 🟡 84 个内置模板 |
| 文档活动/统计/作者 | ✅ | 🟡 创建/更新/字数 |

### 2.3 编辑器与块

| 能力 | Craft | craft-web |
| --- | --- | --- |
| 文本样式 | 标题/副标题/中标题/小标题/正文/说明/卡片/Strong | 🟡 标题+3 级标题+正文+引用 |
| 列表 | 无序/编号/任务/折叠/待办 | ✅ BlockNote 4 种 |
| 分隔符 | 超薄/薄型/常规/小标题 + 分页符 | 🟡 仅普通分隔线 |
| 焦点/块装饰 | Focus、Block | 🟡 引用有；块背景仅命名色；无 Focus |
| 块布局 | 小/常规/中 | ❌ |
| 文本色/块背景色 | 各 10 预设 + 自定义 | 🟡 命名色 |
| 行内格式 | B/I/S/代码/链接/高亮/行内评论/行内块链接/行内公式 | 🟡 B/I/S/代码/链接/部分高亮 |
| @ 提及 | 文档/页面/块/人员/空间成员 | 🟡 仅文档 @ |
| 反向链接 | 提及面板，可排序/折叠 | 🟡 底部列表 |
| 块链接/Deep link | ✅ | ❌ |
| 智能链接 | 粘贴即富预览；文本链接/富链接/预览切换；集成 | 🟡 Bookmark 卡片可输 URL |
| 页面块/卡片块（嵌套） | ✅ | ❌（仅 pageLink） |
| 表格 | 单元格颜色/样式/合并/公式/引擎 | 🟡 基础表格 |
| 代码块 | 语言选择/复制/拆分视图 | ✅ Shiki；🟡 无语言选择/复制 |
| 公式 | 行内+块 | 🟡 仅块级 KaTeX |
| Mermaid | ✅ | ✅ |
| 图片 | 裁剪/缩放/对齐/尺寸/图库/Unsplash | 🟡 基础上传/显示 |
| 视频/文件 | 上传/播放/下载 | 🟡 基础 |
| 白板 | Excalidraw | ❌ |
| 集合/对象数据库 | 表格/图库/Kanban | ❌ |
| 分页符/嵌入/PDF | ✅ | ❌ |
| Turn into / 组合 / 多块移动 | ✅ | 🟡 拖拽；无 Turn into/组合 |
| 复制为 MD/HTML/纯文本/RTF/DeepLink | ✅ | ❌（仅整篇 MD/JSON 导出） |
| 行内评论/块评论/表情回应 | ✅ | ❌ |

### 2.4 右侧检查器

| 面板 | Craft | craft-web |
| --- | --- | --- |
| 插入 | 8 组 34 项 + 拖拽 + 搜索 | 🟡 顶栏弹窗 5 项 |
| 格式 | 行内格式/列表/缩进/对齐/布局/装饰/颜色 | 🟡 字体/背景/文字样式/列表/对齐/块背景 |
| 样式 | 预设/背景/文档色/文本色/封面/分隔符/字体/宽页/页宽/间距/卡片 | ❌ 无此面板 |
| 信息 | 页面信息 + 操作（前述） | 🟡 部分页面信息 + 少量操作 |

### 2.5 集合 / 对象数据库（collections.* 242 条）

- 视图：表格、图库（卡片大小/封面/显示字段）、Kanban（按单选/状态分组）。
- 字段：标题（固定）、文本、数字、单选、多选、复选框/状态、日期、关联（双向/Relation Beta）、人员、媒体、Block 链接等；内置 schema：Task、Project、Book。
- 操作：增删改字段、隐藏/排序字段、默认值、过滤（Is/Is not/Contains/Is empty/Is before…）、多排序、分组、多视图、视图重命名/复制/删除、行/列增删移动、复制/删除行、行内编辑、列宽、卡尺寸、计算行（Count/Unique/Empty/Sum/Avg/Median/Min/Max/Percent…）、CSV 导出、全部项导出 Markdown、Move Out (Beta)、关联、Turn into Collection。
- 模板中含 object 1035、objectList 46、table 120 个块（84 个模板统计）。
- **craft-web：完全未实现**，导入时 object/objectList 只能输出占位段落。

### 2.6 任务 / 提醒 / 日历 / 每日笔记（tasks.* 155、calendar.* 88）

- 任务：独立任务列表/checkbox、Tasks 视图（All Tasks、Docs with Tasks、Completed、group by、display）、任务面板、按文档聚合。
- 任务属性：状态（To do/In progress/Completed/Cancelled/Backlog）、截止日期、日程、重复（完成后、每 N 天/周/月/年、含周末）、指派人、从 Apple Reminders 导入。
- 提醒：单条/自定义、延后（20 分钟/1 小时/3 小时/1 周/明天）、重复、过期/完成提醒。
- 日历：事件、每日笔记、任务按日展示、事件笔记/参与者/地点、日历任务。
- 每日笔记：Daily Note 模板、在日历中查看/完成/延期。
- **craft-web：无**（仅有块内待办列表）。

### 2.7 白板（whiteboard.* 67）

- Excalidraw：选择/形状/箭头/线/画笔/文字/便签/图片/橡皮/激光笔；画布背景（网格/点阵/横线/蓝图/卡纸）；对齐/分布/堆叠/拉伸/层级/打包/智能对齐；PNG/SVG 导出；图片≤50、视频≤10、单文件≤100MB。
- **craft-web：无**。

### 2.8 搜索 / 命令 / 快速打开

- 全局搜索（标题+正文、FTS5、过滤语言/主题）、快速开启 ⌘O、页内查找 ⌘F、命令菜单 ⌘K（全部命令、快捷键徽标、快速操作、常用命令重置）。
- **craft-web**：🟡 侧栏搜索（LIKE）；无命令面板/快速打开/页内查找。

### 2.9 引用、链接与反向链接

- @ 提及：文档/页面/块/人员/空间成员，分组（最近使用、常用、本文档内、页面、人员），支持折叠/排序。
- 块链接：复制块深层链接/当前选择/当前视图；块可被提及、被分享。
- 反向链接：@Links To This Page 面板，按字母/链接数/创建时间排序、展开/折叠。
- 智能链接：link-preview 服务抓取标题/描述/图片/站点；文本链接/富链接/预览链接切换；平台集成；刷新链接信息。
- **craft-web**：🟡 Bookmark、pageLink、@ 文档提及与基础反链；缺块链接、行内提及、人员、完整面板。

### 2.10 模板

- 84 个内置模板（10 类）、自定义模板、每日笔记模板、模板中心、New Doc from Template、Inline insert from Template、Use This Template。
- **craft-web**：✅ 84 个内置 + 分类 + 使用 + 素材本地化 + 部分样式映射；❌ 自定义/每日/行内插入。

### 2.11 导入导出

- 导出：Markdown（多种 flavor/标题/线/斜体/加粗/删除线/高亮/列表号/frontmatter）、PDF（A4/US Letter、深色、字号、页码、水印、隐藏标题、封面）、MS Word DocX、HTML、RTF、纯文本、TextBundle、图片（竖/横/方/适应、字号、封面、水印）、打印、Send To（社交/邮件）。
- 导入：Markdown、TextBundle、Craft JSON、ZIP、Notion、Evernote、Google Docs、HTML→Markdown；CSV 可导入为集合；进度与限制提示。
- **craft-web**：🟡 导入 Craft JSON/MD/ZIP；导出 MD/JSON；缺 PDF/Word/HTML/RTF/TextBundle/图片/打印/Notion/Evernote/Google Docs/CSV。

### 2.12 协作、评论、分享、发布

- 协作：实时协作、团队成员/空间成员、文档权限、Activity 历史。
- 评论：块评论、行内评论、添加/查看/隐藏、删除全部、resolved/unresolved、@ 提及、通知。
- 分享：Secret Link、访客权限（只读/可添加/可评论/可复制/可跳转块链接/查看评论）、发布到网络（craft.me/自定义域名/二维码/搜索引擎索引/密码/到期/邮箱域名限制/页眉页脚/作者/水印/演示模式/TOC/标题）、邮件发送、社交分享、嵌入、访问统计、Publish 内容列表。
- **craft-web**：单用户自托管；❌ 协作/评论/分享发布/统计。

### 2.13 历史、备份、恢复

- Backups 版本列表查看/恢复（需联网）、Activity snapshot、最近删除回收站（恢复/彻底删除）、版本历史（180 天，Pro）、活动时间线。
- **craft-web：无**（删除即永久）。

### 2.14 AI 助手（assistant.* 438、imagine.* 102）

- Craft Assistant 聊天、收集当前文档/选中块/空间上下文、工具调用（FindDocuments/GetBlocks/BlockInfo/GetComments/PageHierarchy/Tasks/Calendar/EditFolder…）、结果插入/替换/新建文档。
- 模型：远程 Craft Agent、BYOK OpenAI、本地 MLX、Apple FoundationModels、CoreML。
- Imagine（AI 图片）。
- 文档审查：语法拼写/结构/语气/清晰度；AI 续写/改写。
- **craft-web：无**。

### 2.15 设置与系统集成

- 外观：系统/浅色/深色、强调色 10 个、声音/触感、文档样式沉浸、减少动画、窗口透明度、应用图标 5 个。
- 语言与拼写、高级设置、诊断、关于。
- 空间设置：模板、已发布内容、统计、本地文件夹、标签、空间设置（名称/图标/成员）。
- 账户：账户设置、订阅、空间、集成、助手、通知。
- 系统集成：Share Extension、WidgetKit、App Intents/快捷指令（CreateNote/OpenDocument/OpenDailyNote 等 20+）、通知、Deep links、菜单栏快速录入。
- **craft-web：无设置页**（✅ Docker/VPS 部署）。

### 2.16 账户 / 订阅 / 团队（自托管可简化）

- 登录：邮箱/Google/Microsoft/Apple/Setapp、多账户切换；Free/Plus/Pro/Business/Team，存储与协作人数、版本历史 180 天、AI 额度、高级导出。
- **craft-web**：单密码登录；多用户/权限/团队未设计。

## 3. craft-web 当前已有能力（截至本轮）

- 单密码登录；空间/单层文件夹/收藏/扁平标签/标题+正文搜索；卡片墙 + Craft 风格文档页（封面、白色圆角页、标题区、文件夹/标签）；
- 编辑器：BlockNote 基础 + Callout/KaTeX/Mermaid/Bookmark/PageLink/@ 页面引用；Shiki 代码高亮；反链列表；自动保存；
- 84 个官方模板（分类/使用/素材本地化；封面、书签卡、等宽字体、块背景、颜色、对齐、高亮导入）；
- 页面样式：字体 4 种、背景 7 色；格式面板（部分）；信息面板（部分）；MD/JSON/ZIP 导入、MD/JSON 导出；Docker 部署。
- 缺口：右检查器仅 2 tab；格式缺 B/I/S/代码、布局、装饰、自定义颜色；样式面板全缺；对象数据库全缺；任务/日历/白板/AI/分享/评论/历史全缺；导入导出格式少。

## 4. 差距优先级（建议路线）

### P0 — 编辑器与样式（直接解决“样式差别大”）

1. 右检查器 4 tab：插入/格式/样式/信息；顶栏入口与 Craft 一致。
2. 页面样式系统 v2：解析 ThemePresets/presets.json + PageStyles/default.css，至少内置 Geometric / paper 等 Reading List 风格；页面背景（纯色/渐变/图片/模糊/沉浸）、文档色、文本色、宽页、间距（经典/动态）、字体 4 种；分隔符 4 种（超薄/薄型/常规/小标题）+ 虚线（doodle）；样式预设（内置若干 + 自定义保存）。
3. 逐项对齐 Craft 参考：浅灰纸面（≈#EFEDF1）、标题下细分隔线、mono 标题/正文、toggle 圆角灰底（≈#E8E7EA）、书签卡系统无衬线 + 单行截断、虚线分隔。
4. 格式面板补全：B/I/S/代码；任务/折叠/无序/编号；缩进/对齐；布局 3 档；装饰（焦点/块）；文本色 10 + 自定义；块背景色 10 + 自定义；选中文字的行内工具条（链接/高亮/评论/公式/块链接）。
5. 块级能力：块布局、Focus/Block 装饰、4 种分隔线 + 分页符、任意色、行内高亮、图片尺寸/对齐、表格单元格基础样式、代码块语言选择/复制。
6. 块操作：Turn into、复制/粘贴格式、复制为 Markdown/HTML/纯文本/RTF/DeepLink、组合/取消组合、上移/下移/置顶/置底、移动到新文档、块链接、块评论入口；斜杠菜单/插入面板搜索与拖拽。
7. 页面/卡片块（嵌套页面）+ TOC/附件/任务/页内搜索侧栏 + 图片裁剪/Unsplash。

### P1 — 从笔记到 Craft 级应用

1. 集合/对象数据库：Table 视图 + 字段类型 + 过滤/排序/分组 + 计算；再 Gallery/Kanban；CSV；模板对象还原。
2. 任务/提醒/日历/每日笔记（任务视图 + 截止/日程/重复/提醒 + 每日模板 + 日历）。
3. 版本历史/回收站（快照 + 恢复 UI + 软删除）。
4. 评论 + @ 提及（人员/块/空间成员）；多用户/协作基础。
5. 分享发布（只读链接/密码/过期/QR/SEO）。
6. 命令面板/快速打开/页内查找/演示/焦点/全屏。
7. 导入导出补齐：PDF/Word/HTML/RTF/TextBundle/图片/打印/Markdown flavors/Notion/Evernote/Google Docs/CSV→集合。
8. 自定义模板、模板元素、多窗口/标签页/侧栏折叠、快捷键自定义、设置页。

### P2 — 大模块

1. 白板（Excalidraw）；2. AI 助手（BYOK/本地、文档审查、续写/改写）；3. 实时协作；4. 分享发布进阶（自定义域名/统计/权限）；5. 移动端/PWA/离线同步；6. 系统集成；7. 团队/权限（自托管可简化）。

## 5. 本轮产出文件

- screenshots/craft-ref/insert-top.webp、insert-bottom.webp：插入面板 8 组
- screenshots/craft-ref/format.webp、panel-format.png：格式面板
- screenshots/craft-ref/style.webp、panel-style.png：样式面板
- screenshots/craft-ref/info.webp、panel-info.png：信息面板
- screenshots/craft-ref/sidebar-toc.webp / sidebar-tasks.webp / sidebar-attachments.webp / sidebar-search.webp：左侧 4 个侧栏
- screenshots/craft-ref/settings-root.webp / settings-appearance.webp：设置页
- screenshots/craft-ref/page-reference.webp：Craft 原版 Reading List
- craft-reverse/analysis/feature_strings.tsv：2043 行界面字符串（英文 + 简体中文），按前缀 grep 即可查功能；来源 translations-en.json / translations-zh-Hans.json
- craft-reverse/reports/craft-3.7.4-static-analysis.md：旧的技术层报告（存储/网络/数据模型/架构）

## 6. 下一步

按 P0 先重做右侧检查器（4 tab）与页面样式系统，并逐项对照 crafts-ref 截图校准 Reading List 页面；随后补格式面板与块级能力，再进入 P1 的对象数据库和任务/日历。
