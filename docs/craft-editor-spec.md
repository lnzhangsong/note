# Craft 编辑器逆向笔记（样式与交互）

来源（均为本轮之前已解包/截图的证据）：
- `craft-reverse/extracted/Craft.app/Contents/Resources/PageStyles/default.css`：默认页面样式、字号、间距、字体映射。
- `craft-reverse/extracted/Craft.app/Contents/Resources/Localization/translations-en.json`（5761 键）、`translations-zh-Hans.json`；抽取见 `craft-reverse/analysis/feature_strings.tsv`。
- 实际点击 Craft 3.7.4 的截图：`craft-web/screenshots/craft-ref/`（右侧 4 个 tab、左侧 4 个侧栏、原版 Reading List、选中文档截图等）。
- 主二进制（arm64，314MB）符号：`CraftBlockEditor` 模块的 `CBE_*` 类型（编辑器视图/渲染器/命令）、`CraftPageStyle`、`CraftThemeUI`。本轮未继续深挖反汇编，因为用户要求“怎么快怎么来”。

## 1. 默认排版（PageStyles/default.css，Mac 按 ×0.882 缩放）

| 样式 | iOS/原始 px | Mac 实际 | 说明 |
| --- | --- | --- | --- |
| 页面正文 | 17 | 15 | line-height 1.25（实际屏幕观感约 1.7，约等于段落间距+行距） |
| 页面标题 pageTitle | 24/700 | 21.2/700 | 100 字以内；100-300 字 20/600；更多 18/500 |
| Title 文本块 | 24/700 | 21.2 | padding-top 48→42.3，padding-bottom 16→14.1 |
| SubTitle | 22/700 | 19.4 | top 36→31.8，bottom 16→14.1 |
| Heading | 20/600 | 17.6 | top 28→24.7，bottom 12→10.6 |
| Strong | 18/600 | 15.9 | top/bottom 16→14.1 |
| Caption | 14/300 | 12.3 | — |
| 段落间距 | 12 | 10.6 | `.paragraph { padding-bottom }` |
| 行内 code | — | — | `font-family: system-mono` |
| 字体族 | system / system-mono / system-serif / system-rounded | 同名 | 页面样式与主题覆盖 |
| 粗体/斜体 | color-blend 到背景 (-0.2) / (-0.15) | — | 颜色与背景做混合，不是纯黑 |
| 删除线 | 0.35 透明度 + strikethrough | — | — |
| 链接 | accent 色 + 下划线 | — | — |
| Block Link | 宽下划线 + accent 混合 | — | — |

我们已应用：正文 15px/1.7；标题 22px/700；H1 21 / H2 18 / H3 16 / H4 15；heading top 24 / bottom 8；段落 4px 0 8px；字体从 .doc-page 继承（不再使用 BlockNote 默认 Inter）；caret 与选区用蓝色。

## 2. 编辑区结构与外观（对照截图）

- 页面是「背景 + 居中圆角页卡」；有封面时封面铺满并作为页卡两侧/顶部背景，页卡浅灰/白底圆角。Reading List 实测：#EFEDF1 纸面、#E9E8EC 灰色 toggle 分组、#2C2D30 文本、点线分隔符、等宽字体、22px 标题、18px 二级标题。
- 页卡固定宽 800（宽页 1120），正文内容最大宽 800、左右 padding 38；超宽窗口两侧露出背景。
- 标题区：标题下方 1px 细线；无图标时不显示大 emoji；文件夹/标签 meta 行默认隐藏（hover 出现）；标题 22px/700，placeholder 灰色。
- 灰色 toggle 分组：背景包住标题+子块；导入的 toggle 默认展开；标题用 800 字重风格（来源模板 strong）。
- 书签/智能链接卡：系统无衬线字体、112×76 缩略图、单行标题/描述省略、footer 横跨整卡（favicon+域名）、边框 #D8D7DB、圆角 10。
- 代码块：BlockNote 暗色底，我们加圆角 10 与 padding 18×20、字号 13；行内 code 加浅灰底 4px 圆角。
- 复选框：15px、accent #2F6FED；引用：左侧 3px 灰线；链接：accent #2F6FED + 下划线。
- 行内页面引用（@）：链接 chip 浅灰底；点击跳转；后端反向链接扫描。
- 选中文字：Craft 在**底部居中**显示白色胶囊（图标：添加回应、添加评论、箭头、更多「…」），没有顶部浮动格式条。
  - 我们目前：隐藏 BlockNote 自带工具条，自绘与 Craft 同结构的底部胶囊（smile+ 回应 / comment+ 评论 / 分隔 / 深色圆形箭头 / 分隔 / … 更多）；白色半透明、圆角 999、高 44、离底 20、宽约 194。回应/评论/助手按钮目前提示“尚未实现”；“更多”菜单真实可用：加粗/斜体/删除线/代码/复制选中文字。后续把回应/评论/助手做成真实功能后，图标与行为即可 100% 对齐。
- 悬停/选中链接块：Craft 底部出现白色胶囊工具条（打开链接、转为文本链接、转为富预览链接、打开、添加回应、加评论、更多）。我们尚未实现，只在书签卡右上角 hover 显示“编辑”。
- 块悬停左侧：Craft 显示加号 + 拖拽手柄；BlockNote 默认有侧栏手柄（样式尚未精调）。
- `/` 斜杠菜单：我们改为 244px 白色圆角、隐藏副标题和快捷键徽章、组标签 11px 浅灰、item 34px 高、hover 浅灰；Craft 的更紧凑（具体截图本轮未取得）。

## 3. 右侧检查器（已对齐）

四个文字 tab：插入 / 格式 / 样式 / 信息（激活为黑色加粗，无胶囊底）；面板 300px、16px padding、浅灰渐变背景。

### 插入（8 组 37 项，与 Craft 截图一致）

- 建议：卡片、页面、任务列表、表格、白板、图片、文件、分页符
- 富区块：表格、智能链接、白板、代码块、公式、Mermaid
- 合集：表格、图库、Kanban
- 嵌套内容：页面、卡片
- 分隔符：超薄、薄型、常规、小标题、分页符
- 媒体：图片、Unsplash、文件
- 列表：无序列表、任务列表、折叠列表、编号
- 文本样式：H1 标题、H2 副标题、H3 中标题、St 小标题、Aa 正文、Ca 说明

### 格式（对照 Craft）
- 分段组：B / I / S / 代码；任务 / 折叠 / 无序 / 编号；减少/增加缩进 + 左/中/右/两端对齐。
- 布局：小 / 常规 / 大 三张卡片（我们仅视觉，未实现实际块宽）。
- 装饰：焦点（映射为引用）/ 块（映射为灰底）。
- 颜色：11 个纯色圆点 + 自定义彩色按钮（通过 BlockNote 命名色实现；自定义色未实现）。

### 样式
- 大预览卡（Geometric 等）、“所有样式 / 定制风格”胶囊、背景 / 文档颜色 / 文本颜色行（点击色块展开色板）、封面 +、分隔符样式、字体 Aa/Ss/Mono/Rr 分段、宽页开关。
- 预设：Original / Geometric / Morning / Paper / Mint；Reading List 的 theme-id D38B5BA8 → Geometric（纸面 #EFEDF1、背景 #E7E6EA、文本 #2C2D30、mono、doodle）。

### 信息
- 页面信息 / 操作 两个 tab：已创建/更新/字数/文件夹/收藏、动作（复制/导出/删除）；操作（重命名/复制/收藏/查找提示）。Craft 有的作者、文档审查、备份、评论、组合/移动块等未实现。

## 4. 块模型与格式键（模板导入已覆盖）

- 文本属性：`textStyle`（pageTitle/title/subtitle/heading/strong/body/caption）、`listStyle`（none/bullet/numbered/todo/toggle）、`indentationLevel`、`alignmentStyle`、`decorations.block`、`color`（6 位 hex，亮/暗两套）、`_runAttributes`（bold/italic/strikethrough/code/link/highlightColor/textColor）。
- 块类型：text、line、url（smart link）、image、video、table、code、object、objectList；UI 插入还支持 page、card、whiteboard、formula、mermaid、file、audio、collection（table/gallery/kanban）、embed、drawing、pagebreak 等。
- 导入映射（`server/src/craftImport.ts`）：text→BlockNote 文本/标题/列表；line→divider（样式由 pageStyle.separator-style 控制）；url→bookmark；table→table；image/video/code→对应块；object/objectList→占位段落；indentationLevel 现在按层级建 children 树。
- 未还原：对象数据库/多维表、白板、画板、图片裁剪/缩放/对齐、表格公式/单元格样式/合并、代码块语言 UI、行内评论、AI、协作、版本历史、发布分享等。

## 5. 我们已实现的编辑器样式清单（截至本轮）

- 字体：页面字体随 pageStyle；编辑器继承页面字体；字号体系（22/21/18/16/15）；行高 1.7。
- 页面：宽页 800/1120；纸面/背景/文本色；分隔符四种；样式预设 5 个；封面；预置背景。
- 块：标题、列表、引用、代码高亮、分隔线、表格、图片/视频/文件（BlockNote）、@ 页面引用、Callout、KaTeX、Mermaid、Bookmark、PageLink、反向链接。
- 菜单：4 tab 检查器、插入面板（8 组 37 项）、格式面板（分段图标）、样式面板（Craft 式行/开关）、信息面板。
- 交互：隐藏 BlockNote 顶部浮动格式条；斜杠菜单紧凑样式；选中浅蓝；caret 蓝；灰色 toggle 组；书签卡样式；代码块圆角；复选框 accent。

## 6. 差距（编辑区域，优先级）

1. 选中文字的底部胶囊（回应/评论/箭头/更多）与链接块的底部胶囊（打开/转链接/回应/评论/更多）。
2. 块布局 3 档与装饰（焦点/块）真正生效；自定义文字颜色；高亮；行内公式；行内评论。
3. 图片：缩放/裁剪/对齐/尺寸/图库/Unsplash；表格：单元格样式/对齐/公式/合并；代码块：语言选择器/复制/拆分预览。
4. 任务/提醒、对象数据库、白板、AI 助手、多人协作、版本历史、发布分享。
5. 左侧窗口栏仍是旧版导航（不是 Craft 的“目录/任务/附件/搜索”文档侧栏）。

## 7. 相关文件

- 前端：`craft-web/web/src/App.tsx`（检查器、面板、页面样式）、`styles.css`（版式/菜单/预览块）、`editor/schema.tsx`（自定义块）。
- 服务端：`server/src/index.ts`（pageStyle 校验/模板映射）、`craftImport.ts`（Craft 块树转换、缩进建树）。
- 参考截图：`craft-web/screenshots/craft-ref/`、`screenshots/40-57-*.png`（本轮与上一轮的界面/菜单/编辑器状态）。