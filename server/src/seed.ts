import fs from 'node:fs';
import path from 'node:path';
import { craftToDocument, type ImportedDoc } from './craftImport.js';

type CraftBlock = Record<string, any>;

function textBlock(text: string, opts: { listStyle?: string; textStyle?: string; runs?: any[]; children?: CraftBlock[] } = {}): CraftBlock {
  return {
    type: 'text', text, content: text,
    styleAttributes: JSON.stringify({ _runAttributes: opts.runs || [], decorations: {}, indentationLevel: 0, listStyle: opts.listStyle || 'none', textStyle: opts.textStyle || 'body' }),
    properties: '{}', subBlocks: opts.children || [],
  };
}

function welcomeRoot(): CraftBlock {
  const rich = '支持 加粗、斜体、删除线、行内代码 以及 链接。';
  const runs = [
    { isBold: true, range: [3, 2] },
    { isItalic: true, range: [6, 2] },
    { isStrikethrough: true, range: [9, 3] },
    { isCode: true, range: [13, 4] },
    { linkURL: 'https://www.craft.do', range: [21, 2] },
  ];
  const code = '// 代码块示例\nconst notes = "数据在你自己的服务器上";\nconsole.log(notes);';
  return {
    text: '欢迎使用 Craft Web',
    subBlocks: [
      textBlock('这是一个自托管的 Craft 风格笔记应用：前端 React + BlockNote 块编辑器，后端 Fastify + SQLite，所有数据都在你自己的服务器上。'),
      textBlock('快速上手', { textStyle: 'heading' }),
      textBlock('在左侧点击「新建文档」开始写作，内容会自动保存。', { listStyle: 'bullet' }),
      textBlock('右上角「⋯」菜单可以导出 Markdown / JSON 或删除当前文档。', { listStyle: 'bullet' }),
      textBlock('点击「导入」把 Craft 模板 JSON 或 Markdown 文件导入成文档。', { listStyle: 'bullet' }),
      textBlock('部署到 VPS 前，请修改 .env 中的 APP_PASSWORD，并通过 HTTPS 访问。', { listStyle: 'bullet' }),
      textBlock('块类型演示', { textStyle: 'heading' }),
      textBlock(rich, { runs }),
      textBlock('试试勾选这个任务', { listStyle: 'todo' }),
      textBlock('第一项', { listStyle: 'numbered' }),
      textBlock('第二项', { listStyle: 'numbered' }),
      textBlock('折叠列表：点击展开', { listStyle: 'toggle', children: [textBlock('这里是被折叠的子块。')] }),
      { type: 'code', text: '', content: code, styleAttributes: '{}', properties: JSON.stringify({ language: 'javascript' }), subBlocks: [] },
      { type: 'line', text: '', content: '', styleAttributes: '{}', properties: '{}', subBlocks: [] },
      textBlock('原版 Craft 的数据格式（块树、样式、表格、对象数据库）是实现导入器的基础。对象数据库与白板等高级块在导入时会以占位文本显示。'),
    ],
  };
}

const OFFICIAL: Array<[string, string]> = [
  ['daily-reflection.json', '每日反思日记（Craft 模板）'],
  ['meeting-notes.json', '会议纪要（Craft 模板）'],
  ['cornell-notes.json', '康奈尔笔记（Craft 模板）'],
];

export function loadSeedDocs(seedDir: string): ImportedDoc[] {
  const docs: ImportedDoc[] = [];
  docs.push(craftToDocument(welcomeRoot()));
  for (const [file, title] of OFFICIAL) {
    const p = path.join(seedDir, file);
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      const doc = craftToDocument(parsed);
      doc.title = title;
      docs.push(doc);
    } catch (e) {
      console.warn('[seed] failed to load', file, e);
    }
  }
  return docs;
}
