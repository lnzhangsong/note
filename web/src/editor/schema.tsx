import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createReactBlockSpec, createReactInlineContentSpec } from '@blocknote/react';
import { BlockNoteSchema, createPageBreakBlockSpec, defaultBlockSpecs, defaultInlineContentSpecs, plainContentToString } from '@blocknote/core';
import { SyntaxHighlightingExtension } from '@blocknote/core/extensions';
import katex from 'katex';
import { supportedCodeLanguage } from './codeLanguages';
import 'katex/dist/katex.min.css';
import { FileText } from 'lucide-react';
import { api } from '../api';

export const DocNavContext = createContext<{ openDoc: (id: string) => void }>({ openDoc: () => {} });

/* ---------------- Callout ---------------- */
const CALLOUT_ICONS = ['💡', '⚠️', '✅', '📌', 'ℹ️', '🔥', '❓', '🎯'];
export const CalloutBlock = createReactBlockSpec(
  { type: 'callout', propSchema: { icon: { default: '💡' }, tone: { default: 'yellow' } }, content: 'inline' },
  {
    render: (props) => {
      const current = props.block.props.icon || '💡';
      const next = CALLOUT_ICONS[(CALLOUT_ICONS.indexOf(current) + 1) % CALLOUT_ICONS.length];
      return (
        <div className={'cw-callout cw-callout-' + (props.block.props.tone || 'yellow')} data-callout>
          <button type='button' className='cw-callout-icon' contentEditable={false} title='点击切换图标' onClick={() => { (props.editor as any).updateBlock(props.block, { props: { ...props.block.props, icon: next } }); }}>{current}</button>
          <div className='cw-callout-content' ref={props.contentRef} />
        </div>
      );
    },
    toExternalHTML: (props) => (
      <blockquote className={'cw-callout cw-callout-' + (props.block.props.tone || 'yellow')}>
        <span>{props.block.props.icon || '💡'} </span><span ref={props.contentRef} />
      </blockquote>
    ),
  },
);

export const CaptionBlock = createReactBlockSpec(
  { type: 'caption', propSchema: {}, content: 'inline' },
  {
    render: (props) => <div className='cw-caption' data-placeholder='输入说明文字' ref={props.contentRef} />,
    toExternalHTML: (props) => <p className='cw-caption'><span ref={props.contentRef} /></p>,
  },
);

/* ---------------- Group ---------------- */
export const GroupBlock = createReactBlockSpec(
  { type: 'group', propSchema: { collapsed: { default: false } }, content: 'none' },
  {
    render: (props) => {
      const collapsed = Boolean((props.block.props as any).collapsed);
      return (
        <div className='cw-group-head' contentEditable={false}>
          <button type='button' className='cw-group-toggle' aria-label={collapsed ? '展开组合' : '收起组合'} aria-expanded={!collapsed} onClick={(e) => { e.preventDefault(); (props.editor as any).updateBlock(props.block, { props: { ...props.block.props, collapsed: !collapsed } }); }}>{collapsed ? '▸' : '▾'}</button>
          <span className='cw-group-badge'>组合</span>
          <span className='cw-group-count'>{(props.block as any).children?.length || 0} 个块</span>
        </div>
      );
    },
    toExternalHTML: () => <div className='group-label'>组合</div>,
  },
);

/* ---------------- Math (KaTeX) ---------------- */
function DiagramShell({ kind, source, placeholder, label, contentRef, children }: { kind: 'math' | 'mermaid'; source: string; placeholder: string; label: string; contentRef: any; children: ReactNode }) {
  const [editing, setEditing] = useState(() => !source.trim());
  return (
    <div className={`cw-${kind} ${editing ? 'cw-diagram-editing' : 'cw-diagram-preview'}`} data-cw-diagram-mode={editing ? 'edit' : 'preview'}>
      <div className='cw-diagram-bar' contentEditable={false}>
        <span className='cw-diagram-label'>{label}</span>
        <button type='button' className='cw-diagram-toggle' onClick={() => setEditing((value) => !value)}>{editing ? '预览' : '编辑源码'}</button>
      </div>
      <div className={`cw-${kind}-source${editing ? '' : ' cw-diagram-source-hidden'}`} ref={contentRef} data-placeholder={placeholder} />
      {editing ? null : children}
    </div>
  );
}
function MathPreview({ source }: { source: string }) {
  const result = useMemo(() => {
    if (!source.trim()) return { html: '', error: '' };
    try { return { html: katex.renderToString(source, { throwOnError: true, displayMode: true, strict: false }), error: '' }; }
    catch (e: any) { return { html: '', error: String(e?.message || e).split('\n')[0].slice(0, 200) }; }
  }, [source]);
  if (result.error) return <div className='cw-error cw-math-error' contentEditable={false}>公式错误：{result.error}</div>;
  if (!result.html) return null;
  return <div className='cw-math-preview' contentEditable={false} dangerouslySetInnerHTML={{ __html: result.html }} />;
}
export const MathBlock = createReactBlockSpec(
  { type: 'math', propSchema: {}, content: 'plain' },
  {
    render: (props) => {
      const source = plainContentToString(props.block.content as any) || '';
      return (
        <DiagramShell kind='math' source={source} label='公式' placeholder='输入 LaTeX，例如 E = mc^2' contentRef={props.contentRef}>
          <MathPreview source={source} />
        </DiagramShell>
      );
    },
    toExternalHTML: (props) => { const src = plainContentToString(props.block.content as any) || ''; return <pre>$$ {src} $$</pre>; },
  },
);

/* ---------------- Inline math (KaTeX) ---------------- */
function InlineMathView({ inlineContent, updateInlineContent }: any) {
  const latex = String(inlineContent?.props?.latex || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);
  useEffect(() => { if (!editing) setDraft(latex); }, [latex, editing]);
  const result = useMemo(() => {
    if (!latex.trim()) return { html: '', error: '' };
    try { return { html: katex.renderToString(latex, { throwOnError: true, displayMode: false, strict: false }), error: '' }; }
    catch (e: any) { return { html: '', error: String(e?.message || e).split('\n')[0].slice(0, 120) }; }
  }, [latex]);
  if (editing) {
    const save = () => {
      const next = draft.trim() || latex;
      if (next !== latex) updateInlineContent?.({ type: 'mathInline', props: { latex: next } });
      setEditing(false);
    };
    return (
      <span className='cw-inline-math cw-inline-math-editing' contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
        <input className='cw-inline-math-input' autoFocus value={draft} placeholder='输入 LaTeX，如 E = mc^2' onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          else if (e.key === 'Escape') { e.preventDefault(); setDraft(latex); setEditing(false); }
        }} />
        <button type='button' className='cw-inline-math-save' onClick={save}>确定</button>
      </span>
    );
  }
  return (
    <span className='cw-inline-math' contentEditable={false} title='点击编辑行内公式' onClick={(e) => { e.preventDefault(); e.stopPropagation(); setDraft(latex); setEditing(true); }}>
      {result.error ? <span className='cw-inline-math-error'>公式错误：{result.error}</span> : <span dangerouslySetInnerHTML={{ __html: result.html }} />}
    </span>
  );
}
export const MathInline = createReactInlineContentSpec(
  { type: 'mathInline', propSchema: { latex: { default: 'E = mc^2' } }, content: 'none' },
  {
    render: (props: any) => <InlineMathView {...props} />,
    toExternalHTML: (props: any) => <span className='cw-inline-math' data-latex={String(props.inlineContent?.props?.latex || '')}>{String(props.inlineContent?.props?.latex || '')}</span>,
  },
);

/* ---------------- Mermaid ---------------- */
let mermaidReady = false;
function MermaidPreview({ code }: { code: string }) {
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let cancelled = false;
    const source = code.trim();
    if (!source) { setSvg(''); setErr(''); return; }
    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        if (!mermaidReady) { mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' }); mermaidReady = true; }
        const id = 'cw-mmd-' + Math.random().toString(36).slice(2);
        const out = await mermaid.render(id, source);
        if (!cancelled) { setSvg(out.svg); setErr(''); }
      } catch (e: any) { if (!cancelled) { setSvg(''); setErr(String(e?.message || e).slice(0, 240)); } }
    })();
    return () => { cancelled = true; };
  }, [code]);
  return (
    <div className='cw-mermaid-preview' contentEditable={false}>
      {err ? <div className='cw-error'>Mermaid 语法错误：{err}</div> : svg ? <div className='cw-mermaid-svg' dangerouslySetInnerHTML={{ __html: svg }} /> : <div className='cw-muted'>输入 Mermaid 代码后在这里显示图表</div>}
    </div>
  );
}
export const MermaidBlock = createReactBlockSpec(
  { type: 'mermaid', propSchema: {}, content: 'plain' },
  {
    render: (props) => {
      const code = plainContentToString(props.block.content as any) || '';
      return (
        <DiagramShell kind='mermaid' source={code} label='Mermaid' placeholder='输入 Mermaid，例如 graph TD; A-->B' contentRef={props.contentRef}>
          <MermaidPreview code={code} />
        </DiagramShell>
      );
    },
    toExternalHTML: (props) => { const src = plainContentToString(props.block.content as any) || ''; return <pre>{'```mermaid\n' + src + '\n```'}</pre>; },
  },
);

/* ---------------- Bookmark / link card ---------------- */
function hostOf(url: string): string { try { return new URL(url).hostname; } catch { return url; } }
function prettyUrl(u: string): string { const i = u.indexOf('://'); let s = i >= 0 ? u.slice(i + 3) : u; if (s.startsWith('www.')) s = s.slice(4); if (s.endsWith('/')) s = s.slice(0, -1); return s; }
function BookmarkRenderer({ block, editor }: any) {
  const p = block.props as Record<string, string>;
  const [editing, setEditing] = useState(!p.url);
  const [url, setUrl] = useState(p.url || '');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const load = async (raw: string) => {
    let u = raw.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    setLoading(true); setErr('');
    try {
      const meta = await api<any>('/api/link-preview?url=' + encodeURIComponent(u));
      editor.updateBlock(block, { props: { url: meta.url || u, title: meta.title || u, description: meta.description || '', image: meta.image || '', favicon: meta.favicon || '', siteName: meta.siteName || '', author: meta.author || '' } });
      setEditing(false);
    } catch (e: any) { setErr(e?.message || '抓取失败'); } finally { setLoading(false); }
  };
  if (editing) {
    return (
      <div className='cw-bookmark cw-bookmark-edit' contentEditable={false}>
        <div className='cw-bookmark-form'>
          <input className='cw-bookmark-url' value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void load(url); } }} placeholder='粘贴链接，回车生成卡片' />
          <button type='button' className='cw-small-btn' disabled={loading} onClick={() => void load(url)}>{loading ? '抓取中…' : '获取预览'}</button>
        </div>
        {err ? <div className='cw-error'>{err}</div> : null}
      </div>
    );
  }
  return (
    <div className='cw-bookmark' contentEditable={false}>
      <a className='cw-bookmark-card' href={p.url} target='_blank' rel='noreferrer' onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(p.url, '_blank', 'noopener'); }}>
        <div className='cw-bookmark-main'>
          {p.image ? <div className='cw-bookmark-image' style={{ backgroundImage: `url(${p.image})` }} /> : null}
          <div className='cw-bookmark-body'>
            <div className='cw-bookmark-title'>{p.title || p.url}</div>
            {p.description ? <div className='cw-bookmark-desc'>{p.description}</div> : null}
            {p.author ? <div className='cw-bookmark-author'><span className='cw-bookmark-author-avatar'>{String(p.author).slice(0, 1).toUpperCase()}</span><span>{p.author}</span></div> : null}
          </div>
        </div>
        <div className='cw-bookmark-foot'>{p.favicon ? <img src={p.favicon} alt='' /> : null}<span>{prettyUrl(String(p.url || ''))}</span></div>
      </a>
      <button type='button' className='cw-bookmark-editbtn' onClick={() => { setUrl(p.url); setEditing(true); }}>编辑</button>
    </div>
  );
}
export const BookmarkBlock = createReactBlockSpec(
  { type: 'bookmark', propSchema: { url: { default: '' }, title: { default: '' }, description: { default: '' }, image: { default: '' }, favicon: { default: '' }, siteName: { default: '' }, author: { default: '' } }, content: 'none' },
  { render: (props) => <BookmarkRenderer block={props.block} editor={props.editor} />, toExternalHTML: (props: any) => <p><a href={props.block.props.url}>{props.block.props.title || props.block.props.url}</a></p> },
);

/* ---------------- Page link ---------------- */
const PAGE_CARD_ICONS: Record<string, string> = {
  'Adding Text': '/pagecard-icons/adding-text.png',
  'Adding Images, Videos and Files': '/pagecard-icons/adding-images.png',
  'Adding Code, Math Formula (TeX), and Inline Equation': '/pagecard-icons/adding-code.png',
};
function PageLinkRenderer({ block }: any) {
  const nav = useContext(DocNavContext);
  const p = block.props as Record<string, string>;
  if (p.tone) {
    const title = (p.title || '').trim();
    const iconUrl = PAGE_CARD_ICONS[title];
    return (
      <div className='cw-pagelink' contentEditable={false}>
        <button type='button' className={'cw-pagecard cw-pagecard-' + p.tone} onClick={() => { if (p.docId) nav.openDoc(p.docId); }}>
          {iconUrl
            ? <img className='cw-pagecard-avatar' src={iconUrl} alt='' />
            : <span className={'cw-pagecard-avatar cw-pagecard-avatar-' + (p.tone || 'gray')}><FileText size={17} /></span>}
          <span className='cw-pagecard-title'>{p.title || '未命名页面'}</span>
          {p.description ? <span className='cw-pagecard-desc'>{p.description}</span> : null}
        </button>
      </div>
    );
  }
  return (
    <div className='cw-pagelink' contentEditable={false}>
      <button type='button' className='cw-pagelink-card' onClick={() => { if (p.docId) nav.openDoc(p.docId); }}>
        <span className='cw-pagelink-icon'>{p.icon || '📄'}</span>
        <span className='cw-pagelink-title'>{p.title || '未命名文档'}</span>
        <span className='cw-pagelink-arrow'>↗</span>
      </button>
    </div>
  );
}
export const PageLinkBlock = createReactBlockSpec(
  { type: 'pageLink', propSchema: { docId: { default: '' }, title: { default: '' }, icon: { default: '📄' }, description: { default: '' }, tone: { default: '' } }, content: 'none' },
  { render: (props) => <PageLinkRenderer block={props.block} />, toExternalHTML: (props: any) => <p><a href={'craftweb://doc/' + props.block.props.docId}>{props.block.props.icon} {props.block.props.title}</a></p> },
);

/* ---------------- Schema + extension ---------------- */
// Give every block a persisted layout prop so small / regular / large layouts survive refreshes.
function withLayoutProps<T extends Record<string, any>>(specs: T): T {
  const out: Record<string, any> = {};
  for (const [key, spec] of Object.entries(specs)) {
    out[key] = {
      ...spec,
      config: {
        ...spec.config,
        propSchema: {
          ...spec.config.propSchema,
          layout: { default: 'mid', values: ['small', 'mid', 'large'] },
        },
      },
    };
  }
  return out as T;
}
const imageBlockWithCrop = (() => {
  const base = defaultBlockSpecs.image as any;
  return {
    ...base,
    config: {
      ...base.config,
      propSchema: {
        ...base.config.propSchema,
        cwRatio: { default: 'original', values: ['original', '1:1', '4:3', '3:2', '16:9', '9:16', '3:4'] },
        cwCrop: { default: 'center', values: ['center', 'top', 'bottom', 'left', 'right'] },
      },
    },
  };
})();
const codeBlockWithTheme = (() => {
  const base = defaultBlockSpecs.codeBlock as any;
  return {
    ...base,
    config: {
      ...base.config,
      propSchema: { ...base.config.propSchema, theme: { default: 'auto' }, reminder: { default: '' } },
    },
    implementation: {
      ...base.implementation,
      meta: {
        ...base.implementation?.meta,
        highlight: (block: any) => {
          const language = supportedCodeLanguage(String(block?.props?.language || 'text'));
          return language === 'text' ? undefined : language;
        },
      },
    },
  };
})();
const dividerBlockWithLine = (() => {
  const base = defaultBlockSpecs.divider as any;
  return {
    ...base,
    config: {
      ...base.config,
      propSchema: {
        ...base.config.propSchema,
        cwLine: { default: 'regular', values: ['xl', 'l', 'regular', 'heading'] },
      },
    },
  };
})();

export const editorSchema = BlockNoteSchema.create({
  blockSpecs: withLayoutProps({
    ...defaultBlockSpecs, image: imageBlockWithCrop, codeBlock: codeBlockWithTheme, divider: dividerBlockWithLine, pageBreak: createPageBreakBlockSpec(), callout: CalloutBlock(), caption: CaptionBlock(), math: MathBlock(), mermaid: MermaidBlock(), bookmark: BookmarkBlock(), pageLink: PageLinkBlock(), group: GroupBlock(),
  }),
  inlineContentSpecs: { ...defaultInlineContentSpecs, mathInline: MathInline },
});

let highlighterPromise: Promise<any> | null = null;
async function createHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const { createHighlighter } = await import('shiki');
      const highlighter = await createHighlighter({
        themes: ['github-light', 'github-dark'],
        langs: ['javascript', 'typescript', 'jsx', 'tsx', 'json', 'bash', 'python', 'css', 'html', 'markdown', 'sql', 'go', 'rust', 'yaml', 'java', 'c', 'cpp', 'php', 'ruby', 'swift', 'diff', 'xml', 'toml'],
      });
      // Craft docs use `math_formula` as the language for TeX code blocks; Shiki has no such grammar.
      try {
        await highlighter.loadLanguage({
          name: 'math_formula',
          scopeName: 'source.math_formula',
          patterns: [
            { match: '%[^\n]*', name: 'comment.line.percentage' },
            { match: '\\[a-zA-Z]+', name: 'keyword.control' },
            { match: '\b\d+(\.\d+)?\b', name: 'constant.numeric' },
            { match: '[$&^_{}]', name: 'keyword.operator' },
          ],
        } as any);
      } catch { /* keep it as plain text if the custom grammar is rejected */ }
      return highlighter;
    })();
  }
  return highlighterPromise;
}
export const editorExtensions = [SyntaxHighlightingExtension({ createHighlighter }) as any];
