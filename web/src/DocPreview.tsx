import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import { editorSchema, editorExtensions } from './editor/schema';
import { observeRichLayout } from './editor/richLayout';

const BASE_WIDTH = 600;
const FONT_STACK: Record<string, string> = {
  system: 'inherit', 'system-mono': 'ui-monospace, SFMono-Regular, Menlo, monospace',
  'system-serif': 'ui-serif, Georgia, serif', 'system-rounded': 'ui-rounded, system-ui, sans-serif',
};

function ReadOnlyBlockEditor({ blocks, dark }: { blocks: any[]; dark: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editor = useCreateBlockNote({
    schema: editorSchema as any,
    extensions: editorExtensions as any,
    initialContent: (blocks.length ? blocks : undefined) as any,
  });
  useEffect(() => {
    const el = hostRef.current; if (!el) return;
    return observeRichLayout(el);
  }, [editor]);
  return (
    <div className='editor-host preview-editor-host' ref={hostRef}>
      <BlockNoteView editor={editor} editable={false} theme={dark ? 'dark' : 'light'} />
    </div>
  );
}

export type PreviewMeta = { title: string; pageStyle?: Record<string, string>; previewBlocks?: any[] };

export default function DocPreview({ meta, theme, onHeight }: { meta: PreviewMeta; theme?: 'dark' | 'light'; onHeight?: (h: number) => void }) {
  const clipRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const onHeightRef = useRef(onHeight); onHeightRef.current = onHeight;
  const [zoom, setZoom] = useState(0.3);
  const [cardW, setCardW] = useState(184);
  const [visible, setVisible] = useState(false);
  const [contentH, setContentH] = useState(620);

  useEffect(() => {
    const el = clipRef.current; if (!el) return;
    const update = () => { const w = el.clientWidth; setCardW(w); setZoom(Math.max(0.15, w / BASE_WIDTH)); };
    update();
    const ro = new ResizeObserver(update); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = clipRef.current; if (!el || visible) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible(true);
    }, { rootMargin: '260px' });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    const el = pageRef.current; if (!el || !visible) return;
    const update = () => setContentH(Math.max(620, el.scrollHeight));
    update();
    const ro = new ResizeObserver(update); ro.observe(el);
    const timer = window.setTimeout(update, 350);
    return () => { ro.disconnect(); window.clearTimeout(timer); };
  }, [visible, meta]);

  const blocks = Array.isArray(meta.previewBlocks) ? meta.previewBlocks : [];
  // Short preview thumbnail: at most 1.5x its width, no matter how long the document is.
  const height = Math.max(Math.round(cardW * 1.05), Math.min(Math.round(cardW * 1.5), Math.ceil(contentH * zoom)));
  useEffect(() => { onHeightRef.current?.(height); }, [height]);

  const ps = meta.pageStyle || {};
  const font = FONT_STACK[ps['font-family'] || 'system'] || 'inherit';
  const firstHex = (v?: string) => String(v || '').trim().split(/[; ]/)[0] || '';
  const presetColors: Record<string, { sheet: string; pageBg: string; text: string }> = {
    original: { sheet: '#ffffff', pageBg: '#f3f1ed', text: '#1f2225' },
    geometric: { sheet: '#efedf1', pageBg: '#e7e6ea', text: '#2c2d30' },
    morning: { sheet: '#f3ede9', pageBg: '#d9e0e3', text: '#5f5b4e' },
    paper: { sheet: '#faf6ec', pageBg: '#ece5d8', text: '#3b3a36' },
    mint: { sheet: '#f2f7f4', pageBg: '#dfeae4', text: '#26362f' },
  };
  const presetColorsForPage = presetColors[ps['style-preset'] || ''] || null;
  const hasExplicitColors = Boolean(presetColorsForPage || ps['doc-color'] || ps['page-bg'] || ps['text-color'] || ps['background-color'] || ps['page-bg-image']);
  const darkDefault = theme === 'dark' && !hasExplicitColors;
  const sheetBg = ps['doc-color'] || presetColorsForPage?.sheet || firstHex(ps['background-color']) || (darkDefault ? '#1f1f1f' : '#ffffff');
  const outerBg = ps['page-bg'] || presetColorsForPage?.pageBg || (hasExplicitColors ? '#f3f1ed' : (darkDefault ? '#161616' : '#ffffff'));
  const textColor = ps['text-color'] || presetColorsForPage?.text || (darkDefault ? '#e8e8e8' : '#1d1d1f');
  const pageStyle: CSSProperties = {
    width: BASE_WIDTH, transform: `scale(${zoom})`,
    background: outerBg,
    backgroundImage: ps['page-bg-image'] ? `url(${ps['page-bg-image']})` : undefined,
    backgroundSize: 'cover', backgroundPosition: 'center',
    color: textColor, fontFamily: font,
  };
  const sheetStyle: CSSProperties = { background: sheetBg, color: textColor, fontFamily: font };
  const clipStyle = {
    height,
    '--cw-frame-bg': outerBg,
    '--cw-frame-img': ps['page-bg-image'] ? `url(${ps['page-bg-image']})` : 'none',
    '--cw-frame-h': `${Math.max(4, Math.round(24 * zoom))}px`,
  } as CSSProperties;
  return (
    <div ref={clipRef} className='doc-preview-clip' style={clipStyle}>
      {visible ? (
        <div ref={pageRef} className='doc-preview-page' style={pageStyle}>
          <div className={'doc-page preview-page' + (darkDefault ? ' theme-page' : ' page-custom')} style={sheetStyle}>
            <div className='doc-title-block'><div className='doc-title-input'>{meta.title || '未命名文档'}</div></div>
            <ReadOnlyBlockEditor blocks={blocks} dark={darkDefault} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
