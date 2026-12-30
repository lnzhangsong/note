# Craft Web — 自托管 Craft 风格笔记（P0）

用逆向 Craft 得到的数据模型，自己写前端 + 自己后端：**React 19 + BlockNote 块编辑器**，**Fastify + SQLite（Node 内置 node:sqlite）**，单用户密码登录，支持空间/文件夹/收藏/标签/全文搜索/模板中心/图标封面/Craft 模板与 ZIP 完整导入，可一键 Docker 部署到自己的 VPS。

> **最新状态与后续计划**：见 [docs/roadmap.md](docs/roadmap.md)（2026-12-30），包含已完成基线、现存问题清单（P0/P1/P2）、三阶段路线图与最近 5 个可执行任务；**样式还原逐项审计与 backlog** 见 [docs/style-audit.md](docs/style-audit.md)。下方较早章节保留为历史实现记录，部分“仅浅色 / 无页面样式 / 卡片墙为元信息卡”的描述已被后续迭代取代。

![主界面](screenshots/15-craft-gallery.png)

## P0 功能（已实现并验证）

- **空间**：侧栏顶部空间切换、新建空间；文档/文件夹按空间隔离。
- **文件夹**：在当前空间新建、重命名、删除文件夹；按文件夹筛选文档；文档头部的「所属文件夹」下拉可移动已有文档。
- **收藏**：文档头部星标切换，侧栏「收藏」视图汇总全部空间里的收藏。
- **标签**：文档头部添加/移除标签（回车确认），侧栏标签列表点击按标签筛选。
- **全文搜索**：侧栏搜索框搜索标题 + 正文全文（服务端 `search_text` 内容索引，输入防抖 250ms），结果带命中片段。
- **模板中心**：内置 **84 个官方 Craft 模板**（`server/templates/`，按 Craft 分类），弹窗画廊按分类筛选，一键「使用」创建文档；使用时会下载模板中的远程图片/视频到本地 `uploads/`。
- **页面图标与封面**：顶部表情选择器（48 个 emoji + 移除），封面支持 8 种渐变预设、上传图片、移除封面。
- **导入 / 导出**：
  - Craft 模板/块树 JSON（`subBlocks`）导入；
  - Markdown `.md`/`.txt` 导入；
  - **ZIP 完整导入**：ZIP 内 `.md/.markdown/.txt`（如 Craft 导出的 Markdown / TextBundle 打包）逐篇生成文档，图片/视频/PDF 等素材自动上传并把 Markdown 引用改写为 `/uploads/...`；
  - 本应用导出的 JSON 再导入；导出 Markdown / JSON；
  - 导入 Craft JSON 与使用模板时，远程 Craft 素材（`res.craft.do` / `res.luki.io` / `*.craftdocs-media.com` / `images.unsplash.com`）自动下载到本地上传目录，避免外链失效。
- **编辑器**（BlockNote 0.59，中文）：段落、标题、列表（项目符号/编号/待办/折叠）、引用、代码块、分隔线、表格、图片、视频、文件、链接；斜杠菜单、拖拽手柄、格式工具条。
- **自动保存**：编辑后 700ms 防抖保存并更新搜索索引，顶部显示 保存中/已保存/保存失败。
- **附件上传**：编辑器插图/上传封面经 `/api/uploads` 保存到 `data/uploads/`。
- **种子数据**：首次启动创建《欢迎使用 Craft Web》+ 3 个官方模板文档。
- **Docker / VPS**：多阶段 Dockerfile、docker-compose、可选 Caddy 自动 HTTPS。

![模板中心](screenshots/10-template-center.png)
![文档头部功能](screenshots/11-doc-features.png)

## 视觉与样式还原（对照 Craft 实际界面）

- **整体布局**：暖灰背景（`#f3f1ed`）+ 白色圆角主面板 + 极简侧栏，去掉厚重的深蓝大按钮与渐变卡片，改用 Craft 风格的轻量行、灰色选中态和系统蓝（`#0a7cff`）强调色。
- **卡片墙**：首页/收藏/文件夹/标签/搜索结果都用瀑布流文档卡片（封面、图标、标题、标签、摘要、时间、星标），点击卡片进入文档；文档页左上角返回按钮回到卡片墙。
- **文档页**：大标题移入页面内（31px 粗体），图标按钮放在标题上方，标签与所属文件夹在标题下方；有封面时封面铺满页面顶部作背景、正文收进白色大圆角卡片（顶栏悬浮在封面上，与 Craft 页面一致）；无封面时保持白底。顶部只保留返回、面包屑、保存状态与收藏/封面/导出/删除工具。
- **模板封面**：模板中心使用模板时，从模板根属性读取封面（`coverImageEnabled` + `coverImageValueKey`/`coverImageRawUrl`），下载到本地 `uploads/` 后作为文档封面；卡片的封面区随之显示。
- **模板颜色**：导入时把 Craft `styleAttributes.color`（如 `#657587 #abbdc8`）映射到最近的 BlockNote 命名文字色；`_runAttributes.highlightColor` 映射为背景高亮色；`alignmentStyle` 映射对齐方式。
- **链接块还原**：Craft 的 `url` 块不再转成普通链接，而是解析 `properties.title/description/iconUrl + smartLinkData.decorator.url` 输出为 Bookmark 链接卡片（左侧封面图、标题、描述、底部 favicon+域名路径），Reading List 等模板里的 14 个书签卡片已验证还原。
- 截图：`screenshots/15-craft-gallery.png`（卡片墙）、`16-doc-page.png`（带封面的文档页）、`17-gallery-cover.png`（卡片封面）、`18-doc-final.png`（新文档页）。

## 编辑器核心能力（本轮升级）

针对“编辑器核心功能差很多”的问题，在 BlockNote 基础上补了 Craft 编辑器最常用的几类能力：

- **代码语法高亮**：接入 Shiki（按需懒加载 20+ 语言），代码块（javascript/typescript/json/bash/python/css/html/markdown/sql/go/rust/yaml/java/c/cpp/php/ruby/swift/diff/xml/toml 等）按 github-light 主题着色。
- **插入菜单（顶部 + 按钮）**：
  - 💡 **提示框 Callout**：带图标与底色的块，内部可直接输入富文本；点击图标可循环切换（💡⚠️✅📌ℹ️🔥❓🎯），支持 yellow/blue/green/pink/purple/gray 色调。
  - ∑ **公式 KaTeX**：编辑 LaTeX 源码（如 `E = mc^2`），下方实时渲染公式（katex 0.19）。
  - 📊 **Mermaid 图表**：编辑 Mermaid 代码，下方实时渲染 SVG 图表（默认示例 flowchart）。
  - 🔗 **链接卡片 Bookmark**：粘贴/输入 URL → 服务端抓取 `<title>`、`og:title/description/image`、favicon（带 SSRF 防护：拒绝 localhost/内网 IP/非 HTML）→ 展示为带图文的链接卡片，可再次编辑 URL。
  - 📄 **页面链接**：弹窗选择文档后插入页面链接卡片；点击卡片跳转到目标文档。
- **反向链接**：后端扫描所有文档中的 `pageLink` 块，目标文档底部显示「反向链接 · N」列表，可点击跳回来源文档。
- **插入行为**：通过顶部菜单插入的块会接在当前光标块之后，并把光标移到新块末尾，连续插入按顺序追加。
- 新增块均参与保存/加载（JSON 持久化）与全文搜索文本提取；搜索预览会包含链接卡片标题、页面链接标题等。
- 截图：`screenshots/19-editor-code.png`（代码高亮）、`20-editor-blocks.png`（Callout/KaTeX/Mermaid）、`21-editor-bookmark.png`（链接卡片 + 页面链接）、`22-backlinks.png`（反向链接）、`23-editor-reload.png`（刷新后自定义块仍在）。

### 2026-12-30 第二轮：右侧检查器 4 tab + Craft 页面样式还原

对照 Craft 实际面板（截图见 `screenshots/craft-ref/`）与官方 `PageStyles/default.css` 的字号规范做了这一轮：

- 右侧检查器改为 Craft 的 **插入 / 格式 / 样式 / 信息** 四个 tab（顶栏 插入 / 格式与样式 / 信息 按钮分别打开对应 tab；原“插入块”弹窗并入“插入”tab，并用 8 个分组 + 搜索替代）。
- 新增 **样式** 面板：5 个样式预设（Original / Geometric / Morning / Paper / Mint）、字体（系统/衬线/等宽/圆体）、文档颜色、页面背景、文本颜色、分隔符样式（常规/虚线/点线）、版式（常规/宽页 + 紧凑/舒展）、封面上传/移除。字段随文档持久化（服务端白名单扩展：doc-color / page-bg / text-color / page-width / spacing / style-preset）。
- **格式** 面板补全：行内 B / I / S / 代码、列表（任务/折叠/无序/编号）、缩进/对齐、文本样式 6 种、文字颜色 10 色、块背景 10 色。
- **Reading List 版式还原**（按 Craft 参考截图实测）：
  - 页面字号回到 Craft 的 Mac 比例：标题 22px/700、二级标题 18px、正文 15px、行高 1.7；标题下细分隔线；无图标时不显示大 emoji（hover 才出现添加图标按钮）；标签/文件夹行默认收起，hover 标题区才显示。
  - 纸面底色 `#EFEDF1`；`.editor-scroll` 承载封面背景，页面卡为浅灰圆角卡片（无封面时也是 Craft 式“页面卡 + 背景”）；封面在页面卡两侧继续延伸。
  - 灰色 toggle 分组：修复 Craft `indentationLevel` 在导入时被摊平的问题（现在转换为 BlockNote children），导入的 toggle 默认展开；灰色背景包住标题与所有子块。
  - 分隔符 `separator-style=doodle` 渲染为点线；书签卡改为系统无衬线字体、112×76 图片、标题/描述单行截断、footer 横跨整卡、边框/圆角按 Craft 调整。
  - 模板自带 `theme-id`（`D38B5BA8…`）映射到 Geometric 预设；使用模板不再自动塞入分类图标。
- 截图：`screenshots/30-reading-list-craft-style.png`、`31-inspector-style.png`、`32-inspector-format.png`、`33-inspector-insert.png`、`34-inspector-info.png`。
- 浏览器已验证：样式预设切换（Paper→Geometric）会改变纸面/字体并持久化；宽页切换生效；从插入 tab 插入“提示框”成功；信息 tab 数据正常；控制台无报错。
- **顶部栏与菜单（继续对齐 Craft）**：文档顶部改为悬浮式透明毛玻璃工具栏——左侧「返回」「插入」圆形按钮（不再显示“所有文档”面包屑与保存文字），右侧「共享」蓝色胶囊 + 「格式 / 画笔（样式）/ ⓘ（信息）」白色分段胶囊；无封面文档同样悬浮在页面背景上（不再是带边框的白色横条），页面卡从工具栏下方开始。
- **右侧检查器改为贴边满高 dock**（300px、浅灰底、左侧分隔线），不再悬浮成圆角白卡片；打开时编辑区自动让出宽度、顶部胶囊仍可点击；tab 激活态改为浅灰胶囊，面板内分段按钮/插入卡片为白底。
- 验证：打开/关闭检查器、胶囊切换「格式/样式/信息」、顶部栏与检查器不互相遮挡；截图 `screenshots/37-topbar-floating.png`、`38-topbar-dock.png`。
- **页面卡宽度修正**：`.doc-sheet` 改为 `width: min(800px, 100% - 44px)` 居中（宽页 1120），两侧露出页面背景/封面；之前铺满整个文档区，看起来像“整页白卡 + 中间窄栏”。卡片阴影同步加强。
- **导入 toggle 稳定展开**：打开文档后于 0/200/600/1200ms 多次设置 toggle 展开状态（之前偶发仍折叠）；实测 Reading List 4/4 个 toggle 展开、14 张书签卡正常显示。
- 截图：`screenshots/43-card-width-fixed.png`（白卡居中）、`44-reading-list-card.png`（Reading List 卡片+展开分组）、`45-reading-list-dock.png`（配合右侧 dock）。
- **检查器菜单样式对齐 Craft（按反馈重做）**：
  - 4 个 tab 改为 Craft 的普通文字 tab：选中项黑色加粗、无胶囊背景；
  - “样式”面板重构：顶部大样式预览卡（Geometric 等名称标签）+ “所有样式 / 定制风格”胶囊按钮（点“所有样式”展开 5 个预设）；颜色区为“背景 / 文档颜色 / 文本颜色”行，点击右侧色块在行下展开色板；封面行右侧 “+” 上传；“分隔符样式 / 字体”改为浅灰轨道分段控件（选中白底蓝字）；“高级”里 宽页 / 紧凑间距 用开关；
  - 面板分组标题改成 Craft 的浅灰小字，面板背景为浅灰渐变，设置行 44px 高、细线分隔；
  - 验证：tab 计算样式为透明背景、选中 700 字重黑色；预设切换 Geometric 生效并持久化（pageStyle 写入）；背景色选择、宽页开关生效（正文 max-width 1120、页面卡 1120）；截图 `screenshots/46-inspector-style-craft.png`、`47-inspector-style-presets.png`、`48-inspector-style-popover.png`。
- 仍缺（Craft 样式面板里有的）：定制风格编辑、页面背景图片/渐变、分隔符图标样式、封面预设下拉、更多主题/样式库。
- **格式菜单对齐 Craft**：去掉零散的白色按钮和多余标签（文字格式/列表/文字样式/块背景），改为 Craft 的灰底图标分段组：B / I / S / 代码；任务 / 折叠 / 无序 / 编号；缩进 + 4 对齐；其下依次是“布局”三张卡片、“装饰”焦点 / 块、“颜色”纯色圆点 + 彩色自定义按钮。图标全部换成 lucide 矢量图标（斜体不再被渲染成“/”）；顶部胶囊去掉选中高亮（Craft 胶囊不随面板高亮）。
- 验证：格式面板含 5 个分段组、3 张布局卡、11 个颜色圆点、14 个 SVG 图标；胶囊背景透明；点“焦点”当前块转为引用、点“块”加灰底均生效；截图 `screenshots/49-format-menu-craft.png`。
- 仍缺：块布局 3 档的实际生效、自定义取色器（点了给提示）、“焦点”装饰目前只是近似为引用块。
- **插入面板对齐 Craft**：按 Craft 原版截图重排为 8 组（建议 / 富区块 / 合集 / 嵌套内容 / 分隔符 / 媒体 / 列表 / 文本样式）、共 37 个入口；去掉面板顶部搜索框（Craft 没有）；每个入口 = 58px 白底圆角预览缩略块 + 下方灰色小字标签（卡片/页面/任务列表/表格/白板/图片/文件/分页符/智能链接/代码块/公式/Mermaid/合集三种视图/分隔符四种/Unsplash/列表四种/H1-H3-St-Aa-Ca）；图标改为 CSS/SVG 预览，不再是 emoji。已实现项（页面链接、表格、代码块、公式、Mermaid、智能链接、分隔符、列表、H1-H3/正文/小标题）可正常插入，未实现项点击给出说明 toast。
- **padding 修复**：检查器根元素同时有 .side-panel 与 .inspector-panel 两个 class，后者的 `padding: 0` 覆盖了 .side-panel 的 16px，导致整个面板内容贴边（“建议”和图标距左缘只有 6px）。现在统一为 `padding: 16px 16px 20px`，实测预览块左距 18px、tab 左距 17px；四列网格列宽 61px、预览块 58px、列间距 8px、行距 12px、组间距 14px。
- 验证：8 个 section、37 个 tile、tab 插入高亮；点“代码块”插入成功；点“白板”出现“白板尚未实现”提示；截图 `screenshots/51-insert-menu-padded.png`、`52-insert-menu-bottom.png`。
- **编辑区对照 Craft（最快路径）**：
  - 编辑器字体继承页面字体（不再回退 Inter）；正文 15px、行高 1.7；标题 22/700；H1 21 / H2 18 / H3 16 / H4 15；heading 上 24 / 下 8；段落 `4px 0 8px`；caret 与选区改为蓝色，选区浅蓝；
  - **自绘 Craft 式底部选择胶囊**：隐藏 BlockNote 自带工具条，按 Craft 截图做四段结构（smile+ 回应 / comment+ 评论 / 分隔 / 深色圆形箭头 / 分隔 / … 更多），白色半透明、圆角 999、高 44、离底 20、宽 194；回应/评论/助手按钮暂提示未实现；“更多”菜单可用（加粗/斜体/删除线/代码/复制选中文字）；
  - **斜杠菜单紧凑化**：宽 244px、圆角 14、去副标题/快捷键徽章、分组标题 11px 浅灰、项高约 34、hover 浅灰；
  - 行内代码浅灰底、链接 accent 蓝 + 下划线、引用左侧灰线、复选框 15px/accent 蓝、代码块圆角 10 + 内边距 18×20/字号 13；
  - 新增逆向笔记 `docs/craft-editor-spec.md`：Craft 默认字号表（default.css，Mac ×0.882）、块/行内/列表/装饰/颜色模型、编辑器交互（含 Craft 底部选择胶囊/链接块胶囊）、4 个检查器面板结构、差距清单；
  - 验证：编辑器字体为系统字体（继承页面），15px；斜杠菜单 244px、副标题与右侧快捷键区域隐藏；截图 `screenshots/55-editor-selection-craft.png`、`56-editor-slash-craft.png`、`57-welcome-editor.png`。
- **蓝色高亮块 & 卡片渐变（2026-12-30）**：
  - 修复 Craft 彩色段落块：块内边距改为 `6px 8px`、圆角 4px、行高 1.45，`blue` 块按 Craft 改为淡紫蓝底 `#EDECFF` / 靛蓝字 `#241FC0`；文字不再贴左上角，实测块高 34px，左 8px、上 7px、下 9px。
  - pageCard 从纯色改为竖向渐变：绿色 `#EDFBF8 → #EEFAF0`、粉色 `#FDEEF2 → #FDECF7`、黄色 `#FFFDF6 → #FFF6EC`、灰色 `#F1F1F3 → #EDEDEE`；`Adding Text`、`Adding Images, Videos and Files` 两张按 Craft 为白色卡片（淡阴影），`Adding Code...` 保持灰色；圆形头像底色同步到 Craft 色系。
  - 已验证：`screenshots/72-getting-started-gradients.png`（蓝色块、卡片渐变、前两张白卡）。

- **子块竖向引导线**：列表项（编号 / 圆点 / 待办）的子块组 `.bn-block-group` 现在有 Craft 同款左侧 1px 灰色竖线（`#D2D1D5`，从子块顶部延伸到底部）；Creating Pages 里的两处编号列表子块、以及待办嵌套列表下都显示。验证截图 `screenshots/73-creating-pages-guides.png`。

- **彩色面板按色分组（修正）**：`On iOS` 与 `On Mac` 并非同一大蓝框。按 Craft 原始颜色拆分：`On iOS` 为淡蓝 `#ECF3FE` 面板，`On Mac` 为淡青 `#EBF7F7` 面板；各自 8px 圆角、左右 10px 内边距、上下 8px 内边距、中间 12px 间距。源数据 `#0085a4 #85e8ff`（青色）现在映射 `green`，`#0064ff #0094ff` 映射 `blue`；导入器已按色相区分。截图 `screenshots/78-images-two-panels-crop.png`。

- **彩色面板统一（2026-12-30）**：之前单段落彩块与标题/列表组块走了两套 padding/radius 规则，造成同类视觉不一致。现在所有带 `data-background-color` 的连续块（无论单段落还是标题+列表）都统一走 `data-cw-panel` 组面板：同一 8px 圆角、左右 12px、上下 8px 内边距、组间 12px 间距；颜色仅通过 token 区分（blue `#ECF3FE` / green `#EBF7F7` / purple `#EDECFF`）。Getting Started 的淡紫块用 purple token，文本色也统一映射紫色。

- **修正面板外框/内底色不一致**：BlockNote 会把块背景同时画在 `.bn-block` 上，之前只清了 `.bn-block-content`，导致外层 `#ECF3FE` 与内层默认蓝形成色差。现在 `.bn-block[data-background-color]` 与 `.bn-block-content[data-background-color]` 的背景统一清空，只由外层 `data-cw-panel` 铺色；同时恢复 `On Mac` bullet 的 `green` 文字 token。验证：面板 padding 区域与内容区域像素完全一致。

- **Getting Started 页面卡等高**：此前 pageCard 高度由标题/摘要行数决定，同行卡片底部参差；`.cw-pagecard` 统一为 `height: 174px; min-height: 174px; overflow: hidden`，全部 14 张卡片实测高度均为 174px，同行与跨行底部对齐（`screenshots/86-cards-equal.png`）。

- **pageCard 底部渐隐**：给所有 `.cw-pagecard` 增加统一 `::after` 渐变遮罩（58px 高，向卡片自身底色渐隐，颜色由 `--cw-card-end` token 提供）；摘要移除 3 行截断省略号，改为自然延伸到渐隐区，与 Craft 原版底部渐隐一致。`screenshots/87-cards-fade.png`、`88-cards-fade-crop.png`。

- **连续图片自动横排**：把连续 `image` 块识别为一个画廊组，2/3/4 列按数量排列（当前 4 张等宽 175px、高 180px、间距 8px、`object-fit: cover`、8px 圆角），不再纵向堆叠。实现同在 `mark()` 中统一标注 `data-cw-image-row/cols/last`；窄屏 2 列。截图 `screenshots/89-image-row.png`。

- **首页卡片改为文档内容预览（2026-12-30）**：新增 `DocPreview` 轻量渲染器，把文档标题、段落、标题、任务/列表、彩色块、pageCard 卡片、书签、代码块、图片等渲染为缩略页面，scale 自适应卡片宽度（最大 440px 高），卡片高度随内容错落排列；新增 `DocGallery` 按列均衡的瀑布流（先按顺序分列，首行保持置顶文档在前），响应式计算 1–6 列；`/api/documents` 返回 `previewBlocks`（前 10 个块，深度/长度裁剪）与 `pageStyle`；Reading List 缩略图使用浅紫纸面 `#EFEDF1`，不再被几何背景图遮住。截图 `screenshots/91-home-previews-v2.png`。

- **首页卡片比例与页面边框背景（2026-12-30）**：预览页面基准宽度从 720 调整为 600，标题 30px，瀑布流最小列宽从 290 调整为 230，1512 宽视口下为 5 列、单卡约 222px（接近 Craft 14% 窗口宽度/5 列比例），卡片比例 1.23–1.59；预览改为外层 `page-bg`/`background-color` 框架 + 内层 `doc-color` 纸张，Reading List（灰紫框）、Client Dashboard（暖黄框）、Cook Off Challenge（粉框）显示出各自边框背景。截图 `screenshots/93-home-framed.png`。

- **首页卡片继续收窄 + Reading List 背景图边框（2026-12-30）**：瀑布流最小列宽降至 190px、间距 18px、不设 1500px 最大宽度；1512 宽视口下为 6 列、单卡 184px（比例 1.26–1.62）。预览外层恢复 `page-bg-image` 作为背景（Reading List 使用 `/uploads/geometric-backdrop.jpeg` 几何图，内层仍是 `#EFEDF1` 米白纸张），`page-bg`/`background-color` 继续作为其他文档的边框背景（Client Dashboard 暖黄、Cook Off Challenge 粉）。截图 `screenshots/94-home-narrow.png`。

- **首页预览与正文排版一致（2026-12-30）**：`/api/documents` 的 `previewBlocks` 由前 10 块增至前 12 块；`DocPreview` 将连续 image 块渲染为水平图片行（4 张时 4 列、gap 8px、固定高 112px、object-fit cover），Adding Images 卡片预览现在一次展示 4 张横排图片，与实际文档一致。截图 `screenshots/95-preview-match.png`。

- **首页预览改用真实编辑器渲染 + 最短列瀑布流（2026-12-30）**：`DocPreview` 不再使用简化 DOM 渲染，而是为每张卡片创建只读 BlockNote 编辑器（复用 `editorSchema` 与 `editorExtensions`、`observeRichLayout`），卡片内容与正文使用同一套组件/样式，包含真实 pageCard、彩色块、图片横排、表格、代码块等；按可见区域懒加载（IntersectionObserver）。`DocGallery` 改为测量每张卡实际高度后按最短列优先填充的瀑布流（不是固定列轮询），置顶文档仍在第一行。修复 `/api/documents` 预览块裁剪过深导致内联项 `type` 丢失的 Bug；全 24 篇文档 `initialContent` 校验通过。点击卡片打开文档已验证（`screenshots/96-home-real-preview.png`）。`richLayout.ts` 抽出彩色块/图片行标注逻辑供主页与编辑器共用。

- **首页预览卡高度收短**：真实编辑器预览高度不再固定 230–400px，而是按卡片宽度计算：最短 `1.05×宽`、最高 `1.5×宽`；当前单卡宽 184px 时高度范围约 193–275px（实测 193/243/254/275 等），只展示文档开头一段内容，不再整篇堆长。截图 `screenshots/97-home-short.png`。

- **首页预览截短后的边框收口（2026-12-30）**：真实编辑器内容被高度上限截断时，底部看不到 page-bg/page-bg-image 边框（Reading List 尤其明显），看起来边框变了。给 `.doc-preview-clip::after` 增加底部边框覆盖层（高度=24px×zoom，使用该文档 `page-bg` / `page-bg-image`、底部圆角 13px），无论内容多长，卡片四边都有完整的页面边框；Reading List 的几何背景图边框现在上下左右闭合。截图 `screenshots/98-home-framed-closed.png`。

- **Craft 风格左侧栏（收藏 / 文件夹 / 标签，2026-12-30）**：侧栏改为暗色 `#1F1F1F`，包含工作空间切换、新建文档、所有文档（active 高亮）、收藏（空态“收藏项目以便快速访问”）、文件夹（未分类 + 考试 / 技术笔记 / 读书笔记 / 如何使用 Craft，带图标/折叠箭头/hover 重命名删除）和标签（空态“固定关键标签以便快速访问”）；搜索框移到首页标题栏；底部保留导入/退出。已通过 API 建好 4 个文件夹；点击“考试”会进入该文件夹视图（空态）。截图 `screenshots/99-sidebar.png`。

- **主题系统（2026-12-30）**：新增 `cw-theme` 主题（默认 dark，可切换 light，localStorage 持久化）；侧栏底部加入「浅色 / 深色」主题切换。深色主题下首页侧栏、标题栏、搜索框、模板按钮、卡片外框全部改为 Craft 深色风格（`#151515` 外壳、深灰径向渐变 gallery、`#1f1f1f` 卡片、白色标题）；浅色主题保留原浅色侧栏与白色画廊。首页头部新增圆形「+」新建按钮。截图 `screenshots/100-dark-home.png`、`101-light-home.png`。

- **深色主题覆盖文档页 + 文件夹实装（2026-12-30）**：默认（未定制页面样式）文档在 dark 主题下自动使用深色纸张 `#1f1f1f`、页面底 `#161616`、文字 `#e8e8e8`，编辑器占位符/链接/代码/分隔线、顶栏圆钮/共享/工具胶囊同步深色；有显式 pageStyle（Reading List、Client Dashboard 等）的文档保留自己的纸张颜色。文件夹分配：考试 3 篇（每日反思日记、康奈尔笔记、会议纪要模板）、技术笔记 4 篇（Design Showcase、Client Dashboard、Cook Off Challenge、Coffee Shop Collection）、读书笔记 1 篇（Reading List）、如何使用 Craft 17 篇（Craft 指南 + 欢迎使用 + 未命名文档），未分类 0 篇；新建文档沿用当前文件夹过滤。截图 `screenshots/102-dark-doc.png`。

- **Craft pageCard 子页不出现在所有文档（2026-12-30）**：核对 Craft 原始 JSON：pageCard 是父文档内的 `text` 块（`textStyle=pageCard`），子内容嵌在同块 `subBlocks` 中，全部块共享父 `documentId`，因此 Craft 所有文档天然只含顶层页。我们的导入器把 pageCard 物化成独立文档，现新增 `documents.parent_id`，启动时回填现有关系（14 篇子页 parent=Getting Started），导入时自动 linkChildDocs；前端文档库/文件夹/收藏/搜索全部过滤 `parentId`。验证：所有文档 11 篇、技术笔记 4、读书笔记 1、如何使用 Craft 3；点击 Getting Started 的 pageCard 仍可打开子页 “Adding Text”。截图 `screenshots/103-child-docs-hidden.png`。

- **首页预览卡跟随主题（2026-12-30）**：`DocPreview`/`DocGallery` 接收当前主题；未显式设置 pageStyle 的文档在深色主题下以 `theme='dark'` 的只读编辑器 + 深色纸张 `#1f1f1f`/页面底 `#161616`/文字 `#e8e8e8` 渲染，首页卡片不再是白色；有显式自定义页面样式的文档按编辑器同一公式解析 pageStyle（preset 表、background-color 首色）保留浅色/彩色纸张，例如 Reading List、Cook Off Challenge、Client Dashboard、Design Showcase。截图 `screenshots/105-dark-previews.png`。

- **格式面板/检查器深色适配与收口（2026-12-30）**：修复深色主题下检查器仍是浅色面板的问题，完整覆盖 tabs、分段按钮、布局卡、颜色点、插入瓦片、样式行、信息行、下拉/输入、开关、样式 pills 等；格式面板控件按 Craft 参考收紧（分段按钮 28px、布局卡 48px、颜色点 27px、更紧凑间距）；删除格式面板与信息面板中的“尚未实现”说明文字；布局卡改为可用（小/常规/大布局，对当前块应用宽度并高亮）；修复深色页面中彩色高亮块（如 Getting Started 淡紫块）文字被浅色全局文字覆盖的低对比度问题。截图 `screenshots/106-format-panel.png`、`107-format-panel-crop.png`。

- **整体检查器 / 链接 / 待办 / 反链修复（2026-12-30）**：1) 待办复选框改为 Craft 式自绘 15px 圆角描边方框，深色主题描边 `#7f7f86`，勾选蓝底白勾，与文字对齐；2) 新增链接浮层菜单（点击外部链接弹出浅色胶囊：编辑链接 / 打开 / 复制，支持内联修改 URL），通过 window 捕获监听避免 BlockNote 截断；3) 反向链接在深色主题下标题不可见的问题修复：文字 `#e7e7ea`、图标改用 Lucide FileText、分隔线/箭头暗色适配；4) 检查器深色化、紧凑化并移除未实现提示（详见上一条）。截图 `screenshots/106-format-panel.png`、`109-checkboxes-fixed.png`、`110-link-menu.png`、`111-backlinks-fixed.png`。

- **深色主题对比度与语义 Token 全面修复（2026-12-30）**：参照 Craft 做法，在 `html[data-theme='dark']` 下覆盖全局语义变量（`--bg/--panel/--text/--muted/--border/--accent/--shadow`），避免仍用浅色主题文字导致不可见；补齐登录页、模板中心弹窗、菜单/emoji 弹层、modal link 行、反向链接、折叠列表 placeholder 等暗色样式；行内高亮（yellow/green/red/blue/purple 等）改用深色半透明底色 + 浅色文字，修复 Adding Text 中 “bullet list / numbered list” 等白字压浅黄底问题；数学块 `cw-math` 深色化使 `E=mc²` 可读；深色页中的内部链接/pageLink 卡片改为深色样式；工作空间头像深色化。自动化对比度审计（dark 主题首页/文档/检查器/模板弹窗）无低对比度正文残留。截图 `screenshots/113-highlight-contrast.png`、`114-dark-template-modal.png`、`116-dark-final.png`。

### 真实文档导入（Reading List / Getting Started，2026-12-30）

- **文档置顶**：documents 表新增 `pinned` 列，列表接口按 `pinned DESC, updated_at DESC` 排序，PUT 支持 `pinned`；信息面板新增「置顶 / 取消置顶」行。已把 **Reading List** 和 **Getting Started** 设为置顶，侧栏“所有文档”与首页卡片墙的前两位即为这两篇（截图 `screenshots/66-home-pinned.png`、`67-pinned-info.png`）。


- **Reading List**：从 Craft 客户端「编辑 → 全选 → 复制为 HTML」得到 `data-craft` base64（完整块 JSON），共 31 个顶层块（16 文本 / 2 分隔线 / 13 书签），导入后 26 个块（缩进子块合并）。页面样式为 Geometric：`page-bg-image=/uploads/geometric-backdrop.jpeg`（从 Craft 主题资源 `https://res.craft.do/assets/theme/backdrop/geometric-backdrop.jpeg` 下载）、纸面 #EFEDF1、文本 #2C2D30、等宽字体、doodle 分隔符、`style-preset=geometric`。
- **Getting Started**：同样从剪贴板 JSON 导入；主文档 + **14 个 pageCard 子文档**。pageCard 按章节着色（灰/绿/粉/黄），以 3 列卡片网格显示，点击卡片打开对应子文档。
- 服务端新增：`page-bg-image` 白名单（只允许 `/uploads/...`）；导入器 `textStyle=strong` → H4、`decorations.block` → 灰色 toggle 分组、`textStyle=pageCard` → pageLink 卡片（子文档）、清理 `code` 与斜体等冲突标记（修复子文档 BlockNote initialContent 校验崩溃）。
- 修复：书签标题不再被全局链接样式染蓝（阅读列表卡片深色文字）、连续两个 toggle 的灰底合并为一个分组、页面顶部留白 132px（背景图样式）、只默认展开第一个带子内容的 toggle（与 Craft 一致）、页面卡宽度固定 800 居中。
- 验证：Reading List 13 张书签、2 个 toggle（默认 开/关）；Getting Started 14 张卡片，点卡片进入 "Adding Text" 子文档；H1 21px；截图 `screenshots/62-reading-list-fixed.png`、`63-getting-started.png`、`64-reading-list-final.png`、`65-getting-started-subdoc.png`。
- **已知差异**：Craft 书签卡中的作者行（smartLinkData 的 author）未导入；14 个子文档目前作为独立文档出现在“所有文档”，尚未做嵌套隐藏；卡片网格固定 3 列（Craft 随宽度 3~5 列）；Reading List 页卡宽度 800 vs Craft 约 755；Getting Started 图像头像来自 Craft 截图裁剪（40px 源，非原始资源），11 个彩色圆形头像用通用页面 glyph 近似。
- **标题区清理 & 头像白圈修复**：
  - Getting Started / Reading List 这类无图标文档不再显示笑脸占位；标题下的「未分类 / 添加标签」行已从标题区移除；文档顶部只保留（有图标时的）图标 + 标题 + 细分隔线，悬停不再把内容顶开。
  - 页面图标选择、标签编辑、文件夹选择都收进右侧「信息」面板；无图标文档用 `.doc-page.no-icon { padding-top: 64px }` 保持标题的垂直位置（和之前带 30px 占位时一致）。
  - 三个图片头像重新紧贴圆形裁切、去掉白底（`img.cw-pagecard-avatar { background: transparent }`），不再出现白色描边/白圈；11 个彩色圆形图标保持原样。
  - 验证：`iconPlaceholder=false`、`metaRow=false`、`.doc-page` padding-top=64px；3 个图片头像 transparent、36px；信息面板出现「页面图标 / 标签」行（`screenshots/69-getting-started-clean.png`、`70-info-icon-tags.png`）。
- **Getting Started 卡片头像 & 顶部 padding**：pageCard 卡片补上左上角头像——`Adding Text` / `Adding Images, Videos and Files` / `Adding Code, Math Formula (TeX), and Inline Equation` 三张用从 Craft 高清截图裁出的 40px 图像图标（`web/public/pagecard-icons/`）；其余 11 张按 section 着色（绿/红/黄）的圆形页面图标（`FileText` 白色 glyph）。卡片 padding 调整为 `16px 16px 14px`、图标 36px、卡片 min-height 112px、内容以图标为起点（`screenshots/68-getting-started-avatars.png`）。
- 验证：14 张卡片全部有头像（3 张 img 加载成功 + 11 个圆形图标），卡片宽 229、图标 36px；点击卡片仍可进入子文档。
- 验证（胶囊）：选中文字后自绘胶囊 rect [1183,1305,194,44]，离底 20px；按钮 title 为 添加回应 / 添加评论 / 打开助手 / 更多；更多菜单包含 加粗/斜体/删除线/代码/复制选中文字，点加粗后编辑器出现 `<strong>`；点回应提示“回应功能尚未实现”；截图 `screenshots/59-selection-capsule-craft.png`、`60-selection-capsule-more.png`；测试文档已清理。
  - 仍需补：底部选择胶囊（回应/评论/箭头/更多）与链接块底部胶囊、块布局 3 档、装饰实现、自定义颜色、高亮、行内评论/公式、图片裁剪、表格高级功能、对象数据库/白板/AI/协作；左侧窗口栏仍是旧版导航。
- 仍缺（下一步）：块布局 3 档、Focus/Block 装饰、自定义取色器、行内高亮/评论、页面背景渐变/图片、样式自定义保存、分页符、集合数据库、任务/日历、白板等。

### 页面样式与右侧面板（上一轮，保留作对照）

- **格式面板**（右上「格式」按钮）：页面字体（系统 / 等宽 / 衬线 / 圆体）、页面背景色（7 个预设）、当前块文字样式（标题 / 副标题 / 中标题 / 小标题 / 正文 / 引用）、列表类型（列表/编号/待办/折叠）、对齐（左/中/右）、块背景色（无/灰/黄/橙/红/粉/紫/蓝/绿）。页面字体与背景随文档保存（`pageStyle`），模板导入时映射 Craft `pageStyleProps`（font-family / background-color / color 等）；Reading List 的等宽字体已还原。
- **信息面板**（右上「信息」按钮，两个标签）：
  - 页面信息：已创建、已更新、字数、所属文件夹、收藏、复制文档、导出 Markdown / JSON、删除文档；
  - 操作：重命名、复制为新文档、收藏、在页面中查找（提示浏览器自带的查找）；
  - 对照 Craft 未做：作者、文档审查（语法/结构/语气/清晰度）、备份、演示、评论、快速开启、助手、组合、移动块/移至每日笔记等，面板内有文字说明。
- **`@` 页面引用**：正文输入 `@` 弹出文档建议菜单（按输入过滤），选择后插入页内引用 chip；点击 chip 跳转目标文档；服务端反向链接同时扫描 `pageLink` 块与 `@` 引用链接（内部表示为 `https://craft.local/doc/<id>`）。已验证插入、跳转、反向链接。
- **块背景面板（Adding Images, Videos and Files）**：核对 Craft 原始 JSON 后确认 `On iOS` / `On Mac` 不是引用块（blockquote），而是连续的文本块带有 `decorations.block=1` 与颜色对（如 `#0064ff #0094ff`）。导入器现在取颜色对第二个 hex 作为背景色并区分淡紫/天蓝；编辑器用 MutationObserver 把连续同色块（跳过 BlockNote 的 ProseMirror-widget）标成一组，由外层统一铺底色、6px 圆角、组末尾 8px 内边距。实测 5 个块合并为一块 `#D0EDFF` 圆角面板，Getting Started 的淡紫文本块保持 `#EDECFF` 圆角。截图 `screenshots/75-images-panel.png`、`76-getting-started-panel.png`。
- **块背景映射（旧）**：Craft `styleAttributes.decorations.block` + `color` 映射为 BlockNote `backgroundColor`；`listStyle=toggle` 且 `textStyle=strong` 也映射为灰底（Reading List 的灰色分组块已验证还原）。

仍缺少的编辑器能力：`[[` 引用补全、块级字体/字号自定义、任意色值、图片裁剪与缩放手柄、表格单元格样式/合并/公式、代码块语言选择器增强、块评论、AI 续写、多块拖拽/分栏、快捷键命令面板、块链接样式（图标化）。

> 完整的 Craft 功能全景（实际点击 + 5761 条本地化字符串 + 84 个模板逆向）与 craft-web 差距/优先级见 [`docs/craft-feature-inventory.md`](docs/craft-feature-inventory.md)。上一版只做了技术层静态逆向，未整理产品功能，因此右侧检查器（实际为 插入/格式/样式/信息 四个 tab）、集合数据库、任务/日历、白板等能力此前被遗漏。

## 暂未包含（P1 / P2）

- P1：任务视图、每日笔记、版本历史、PWA 离线、导入时保留 ZIP 目录结构为文件夹、图片原图/封面资源更细的本地化。
- P2：对象数据库（多维表格/公式/视图）、白板、AI 助手、多人实时协作、发布分享、日历/提醒、移动端 App。
- Craft 客户端 API 协议（登录/同步 WebSocket）没有实现；这是「自研前端 + 自有后端」，不是兼容 Craft 服务端。

## 本地运行

要求：**Node 24+**（使用内置 `node:sqlite`）、**pnpm 12**。

```bash
cd craft-web
cp .env.example .env      # 至少改 APP_PASSWORD
pnpm install
pnpm build
pnpm start                # 打开 http://127.0.0.1:8788
```

首次启动会在 `data/` 创建 SQLite（`data/craftweb.db`）并写入 4 篇种子文档；`data/uploads/` 存上传与本地化素材。

开发模式：

```bash
pnpm dev
# web: Vite + HMR 监听 8788（打开 http://127.0.0.1:8788，改前端代码会热更新）
# server: tsx watch 监听 8789，/api 与 /uploads 由 Vite 代理到 8789（改服务端代码会自动重启）
```

## 环境变量（`.env`）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `APP_PASSWORD` | `craftweb`（会告警） | 登录密码，**公网部署务必改成强密码** |
| `PORT` | `8788` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址；Docker 里由 compose 设为 `0.0.0.0` |
| `COOKIE_SECURE` | `0` | HTTPS 下设为 `1` |
| `DATA_DIR` | `./data` | 数据目录（SQLite + uploads）；Docker 里为 `/data` |
| `WEB_DIST` | `./web/dist` | 前端构建产物目录（可选） |
| `SITE_ADDRESS` | — | 仅 compose + Caddy 使用，例如 `notes.example.com` |
| `TZ` | `Asia/Shanghai` | 时区 |

## 导入 Craft 数据

1. **模板中心 / 官方模板 JSON**：`server/templates/` 已收录 Craft 安装包 `Contents/Resources/DocumentTemplates` 的全部 84 个模板（与 `../craft-reverse/extracted/...` 共用来源）。界面「模板中心」直接使用；侧栏「导入」也接受单文件模板 JSON 或 `{ "document": ... }`。
2. **转换映射**（`server/src/craftImport.ts`）：
   - `text` + `listStyle` → `bulletListItem` / `numberedListItem` / `checkListItem` / `toggleListItem`；否则按 `textStyle`（title→H1、heading→H2、subtitle→H3）→ `heading` / `paragraph`；
   - 富文本 `_runAttributes`（`range:[start,len]` + `isBold/isItalic/isStrikethrough/isCode/linkURL`）→ BlockNote inline content；
   - `line`→`divider`；`url`→带链接段落；`image`/`video`→对应块（`properties.rawUrl`）；`code`→`codeBlock`（`properties.language`）；
   - `table`：用 `pluginData.cells` 的 `rowId/columnId` 和 `cell.blockId == child.tempId` 还原二维表；
   - `object`/`objectList`：占位段落 + 保留子块；
3. **资源本地化**（`server/src/assets.ts`）：导入 Craft JSON / 使用模板后，下载第三方白名单媒体域名的图片/视频/PDF 到 `data/uploads/` 并把块 URL 改成本地 `/uploads/...`；单文件最大 30MB，失败保留原链接。封面（pageStyleProps）不做本地化。
4. **Markdown / ZIP**：
   - 单 `.md/.txt` 导入；
   - `.zip` 内含多篇 `.md/.markdown/.txt` + 图片/视频/PDF：前端 `fflate` 解压，素材逐個走 `/api/uploads`，按路径/文件名/相对路径改写 Markdown 中的引用，再用 BlockNote 解析成块（每篇生成一个文档；不会自动创建子文件夹；只有第一篇按标题命名）。
5. **本应用导出 JSON**：可直接再导入。

## 部署到 VPS（Docker Compose）

VPS 只需要 Docker + Docker Compose 与解析到 VPS 的域名。

1. 上传 `craft-web/` 到 VPS，例如 `/opt/craft-web`。
2. 创建 `.env`：

```bash
APP_PASSWORD=换成一个强密码
COOKIE_SECURE=1
SITE_ADDRESS=notes.example.com
TZ=Asia/Shanghai
```

3. 启动（带 Caddy 自动 HTTPS）：

```bash
cd /opt/craft-web
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d --build
```

   - `craft-web` 只在 `127.0.0.1:8788` 暴露，Caddy 监听 80/443 并自动申请 Let's Encrypt 证书。
   - 已有 Nginx/Caddy/Tunnel：只运行 `docker compose up -d --build`，反代到 `127.0.0.1:8788`。
4. 防火墙只放行 80/443（保留 SSH）。
5. 数据在 Docker volume `craft-data`（容器内 `/data`）。备份：

```bash
docker run --rm -v craft-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/craft-data-$(date +%F).tgz -C /data .
```

6. 更新：替换代码后重新 `docker compose ... up -d --build`。

## 架构与目录

```text
craft-web/
├─ server/
│  ├─ src/index.ts         Fastify 路由：auth、spaces、folders、documents、search、templates、import、uploads、静态托管
│  ├─ src/craftImport.ts   Craft block 树 → BlockNote 块转换器
│  ├─ src/assets.ts        远程素材下载与 URL 改写（白名单域名）
│  ├─ src/seed.ts          欢迎文档 + 官方模板种子
│  ├─ seed/                3 个种子模板 JSON
│  └─ templates/           84 个官方模板（分类目录）
├─ web/
│  ├─ src/App.tsx          登录 + 空间/文件夹/标签/收藏/搜索 + 文档管理 + BlockNote 编辑器 + 模板中心 + ZIP 导入
│  ├─ src/api.ts           fetch 封装 / ApiError
│  └─ src/styles.css       Craft 风格 UI 样式
├─ deploy/Caddyfile
├─ Dockerfile / docker-compose*.yml
├─ screenshots/            实测截图（01/02/05/06/07/08/09/10/11/13）
└─ data/                   运行后生成：craftweb.db + uploads/
```

### HTTP API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| POST | `/api/login` `{password}` | 登录并设置会话 Cookie |
| POST | `/api/logout` | 退出 |
| GET | `/api/me` | `{authenticated}` |
| GET/POST | `/api/spaces` | 空间列表 / 新建 `{name, icon?}` |
| PUT | `/api/spaces/:id` | 改名/图标 |
| GET/POST | `/api/folders` | 文件夹列表 / 新建 `{name, spaceId, parentId?}` |
| PUT/DELETE | `/api/folders/:id` | 改名/移动/删除（文档移到上一级） |
| GET | `/api/documents` | 全部文档元数据（含 space/folder/starred/tags/cover/preview） |
| POST | `/api/documents` | 新建 `{title?, blocks?, spaceId?, folderId?, icon?, cover?, tags?, isStarred?}` |
| GET | `/api/documents/:id` | 取完整文档（含 blocks） |
| PUT | `/api/documents/:id` | 更新 title/icon/cover/isStarred/tags/spaceId/folderId/blocks |
| DELETE | `/api/documents/:id` | 删除 |
| GET | `/api/search?q=` | 标题 + 正文全文搜索，返回命中片段 |
| GET | `/api/templates` | 84 个模板索引（id/name/category/icon/blockCount） |
| POST | `/api/templates/use` `{id, spaceId?, folderId?}` | 由模板创建文档（含资源本地化） |
| POST | `/api/import/craft` `{document, title?, spaceId?, folderId?}` | 导入 Craft JSON 块树（含资源本地化） |
| POST | `/api/uploads`（multipart `file`） | 上传附件，返回 `{url}` |
| GET | `/uploads/:name` | 访问附件 |

## 已验证（ego-browser 真实浏览器 E2E + curl + Docker）

- 账号登录/错误密码 401；新建、改标题、正文输入、自动保存、刷新持久化；
- 官方模板打开、表格模板（Chore Chart）8×5 渲染；Markdown 导入/导出；上传接口；
- **P0**：模板中心加载 84 个模板并成功使用（Class Notes）、收藏 + 侧栏计数、emoji 图标、渐变封面、标签添加/侧栏标签筛选、新建文件夹、移动文档到文件夹、全文搜索「反思」命中、新建空间并切换到空空间、在空间内新建文档、ZIP 导入 2 篇 Markdown + 1 张图片自动本地化、带图片的官方模板（Architecture Proposal）图片被下载为 `/uploads/...` 正常显示；
- Docker 镜像构建并用容器实跑验证 health/首页/登录/种子文档（P0 镜像已加入 `templates/`，重验模板列表数量 84）。
- **视觉重做后回归**：卡片墙默认首页、返回文档列表、模板带封面的文档页（封面本地化 `/uploads/...`）、新建文档、输入自动保存、刷新后持久化均通过 ego-browser 验证。
- **编辑器升级回归**：Shiki 代码高亮（code block 内产生 `.shiki` 着色 span）、插入 Callout/KaTeX/Mermaid/Bookmark/PageLink、示例链接 example.com 抓取卡片、页面链接跳转、目标文档反向链接显示、刷新后自定义块仍正常渲染，均已通过 ego-browser 验证；测试文档已清理。
- **页面样式/面板/@ 引用回归**：Reading List 模板映射等宽字体与灰底分组、封面/书签正常；「格式」面板切换页面字体（等宽→衬线）后 `pageStyle` 持久化且实际字体变化；「信息」面板显示创建/更新时间、字数 4481、文件夹、收藏与动作；操作标签可切换；正文 `@` 弹出文档菜单、选择后插入引用 chip（href `https://craft.local/doc/...`）、点击跳转目标文档并在目标文档显示反向链接（Reading List）。

## 安全说明

- 单用户/自用：没有多用户隔离、注册、邀请、速率限制。
- 请设置强 `APP_PASSWORD`、通过 HTTPS 访问并设置 `COOKIE_SECURE=1`。
- `/uploads/:name` 用随机 UUID 文件名公开读取；上传限制 30MB/文件，未做 MIME 白名单。
- 导入资源下载仅请求白名单域名（防 SSRF）；会话 30 天，服务端只存 token 的 SHA-256。

## 后续路线

- P1：任务汇总视图、每日笔记、历史版本、PWA 离线、ZIP 目录 → 文件夹、导入时保留多级路径。
- P2：对象数据库、白板（Excalidraw）、AI 助手、Yjs 协作、发布分享、日历提醒。
