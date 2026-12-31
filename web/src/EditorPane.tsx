import { useEffect, useMemo, useRef, useState } from 'react';
import type { DefaultReactSuggestionItem } from '@blocknote/react';
import { useCreateBlockNote, SuggestionMenuController } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import { defaultToggledState } from '@blocknote/core';
import { zh } from '@blocknote/core/locales';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { api } from './api';
import { editorSchema, editorExtensions, DocNavContext } from './editor/schema';
import { observeRichLayout } from './editor/richLayout';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export default function EditorPane({ docId, blocks, saveBlocks, onReady, onStatus, onOpenDoc, mentionDocs, skipUnmountSaveRef }: {
  docId: string; blocks: any[]; saveBlocks: (id: string, blocks: any[]) => Promise<void>; onReady: (editor: any) => void; onStatus: (s: SaveState) => void; onOpenDoc: (id: string) => void; mentionDocs: { id: string; title: string; icon: string }[]; skipUnmountSaveRef?: { current: boolean };
}) {
  const linkClickRef = useRef<(ev: MouseEvent, ed: any) => boolean>(() => true);
  const editor = useCreateBlockNote({
    schema: editorSchema as any,
    extensions: editorExtensions as any,
    initialContent: blocks as any,
    dictionary: zh as any,
    links: {
      // BlockNote's default handler calls window.open for every link; handle it ourselves so
      // external links only open the action menu and internal page links navigate in-app.
      onClick: (ev: MouseEvent, ed: any) => linkClickRef.current(ev, ed),
    },
    uploadFile: async (file: File) => {
      const fd = new FormData(); fd.append('file', file);
      const res = await api<{ url: string }>('/api/uploads', { form: fd });
      return res.url;
    },
  });
  const [linkMenu, setLinkMenu] = useState<{ url: string; text: string; pos: number; x: number; y: number } | null>(null);
  const [linkEditing, setLinkEditing] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string; caption: string } | null>(null);
 const hostRef = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setLightbox(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox]);
  useEffect(() => {
    if (!linkMenu) return;
    const onDown = (ev: MouseEvent) => { if (!(ev.target as HTMLElement)?.closest?.('.cw-link-menu')) setLinkMenu(null); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setLinkMenu(null); };
    const onScroll = () => setLinkMenu(null);
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [linkMenu]);
 useEffect(() => { onReady(editor); return () => onReady(null); }, [editor, onReady]);
  useEffect(() => {
    setRevealed(false);
    onReady(editor);
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setRevealed(true)); });
    return () => { cancelAnimationFrame(raf); onReady(null); };
  }, [editor, onReady]);
  useEffect(() => {
    // Craft's Reading List opens its first toggle only; other toggles stay collapsed by default.
    const first = ((editor.document as any[]) || []).find((b) => b?.type === 'toggleListItem' && (b?.children?.length));
    if (!first) return;
    const openFirst = () => {
      try { defaultToggledState.set(first, true); } catch { /* ignore */ }
      const btn = document.querySelector('.editor-host .bn-toggle-button');
      if (btn && btn.getAttribute('aria-expanded') === 'false') { try { (btn as HTMLElement).click(); } catch { /* ignore */ } }
    };
    openFirst();
    const timers = [150, 400, 800, 1400].map((ms) => window.setTimeout(openFirst, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [editor]);
  useEffect(() => {
    const rootEl = document.querySelector('.editor-host') as HTMLElement | null;
    if (!rootEl) return;
    return observeRichLayout(rootEl);
  }, [editor]);

  const timer = useRef<number | null>(null);
  const pending = useRef<any[] | null>(null);
  const saveRef = useRef(saveBlocks);
  saveRef.current = saveBlocks;
  const syncLayoutDom = () => {
    const host = hostRef.current;
    if (!host) return;
    const walk = (blocks: any[]) => {
      for (const b of blocks || []) {
        if (b?.id) {
          const el = host.querySelector(`.bn-block-outer[data-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(b.id) : b.id}"]`) as HTMLElement | null;
          if (el) {
            const layout = b?.props?.layout;
            if (layout === 'small' || layout === 'large') el.dataset.cwLayout = layout;
            else delete el.dataset.cwLayout;
          }
        }
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk((editor.document as any[]) || []);
  };
  useEffect(() => {
    const timers = [0, 200, 600].map((ms) => window.setTimeout(syncLayoutDom, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (skipUnmountSaveRef?.current) { skipUnmountSaveRef.current = false; return; }
      const b = pending.current;
      if (b) saveRef.current(docId, b).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);
  const handleChange = () => {
    pending.current = editor.document as any;
    window.requestAnimationFrame(syncLayoutDom);
    onStatus('saving');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const b = pending.current; pending.current = null; if (!b) return;
      try { await saveRef.current(docId, b); onStatus('saved'); } catch { onStatus('error'); }
    }, 700);
  };
  const navValue = useMemo(() => ({ openDoc: onOpenDoc }), [onOpenDoc]);
  const openLinkTarget = (url: string) => {
    if (!url) return;
    const prefixes = ['craftweb://doc/', 'https://craft.local/doc/'];
    const hit = prefixes.find((p) => url.startsWith(p));
    if (hit) { onOpenDoc(url.slice(hit.length)); return; }
    window.open(url, '_blank', 'noopener,noreferrer');
  };
  const applyLinkEdit = () => {
    if (!linkMenu) return;
    const url = linkDraft.trim(); if (!url) return;
    try { editor.editLink(url, linkMenu.text || url, linkMenu.pos >= 0 ? linkMenu.pos : undefined); } catch { /* ignore */ }
    setLinkMenu(null); setLinkEditing(false);
  };
  const removeLink = () => {
    if (!linkMenu) return;
    try { editor.deleteLink(linkMenu.pos >= 0 ? linkMenu.pos : undefined); } catch { /* ignore */ }
    setLinkMenu(null); setLinkEditing(false);
  };
  const copyLinkUrl = async () => {
    if (!linkMenu) return;
    try { await navigator.clipboard.writeText(linkMenu.url); }
    catch {
      const ta = document.createElement('textarea'); ta.value = linkMenu.url; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
    }
    setLinkCopied(true); window.setTimeout(() => setLinkCopied(false), 1200);
  };
  const openLinkFromEvent = (e: MouseEvent, ed: any, href: string, anchor: HTMLAnchorElement) => {
    const prefixes = ['craftweb://doc/', 'https://craft.local/doc/'];
    const docMatch = href.match(/^\/doc\/([^/?#]+)/);
    const hit = prefixes.find((p) => href.startsWith(p));
    if (hit || docMatch) { onOpenDoc(hit ? href.slice(hit.length) : decodeURIComponent(docMatch![1])); return; }
    let pos = -1; let text = (anchor.textContent || '').trim();
    try {
      const coords = ed?.proseMirrorView?.posAtCoords?.({ left: e.clientX, top: e.clientY });
      const info = coords ? ed.getLinkMarkAtPos(coords.pos) : undefined;
      if (info) { pos = coords.pos; text = info.text || text; }
    } catch { /* fall back to anchor-only edit */ }
    const r = anchor.getBoundingClientRect();
    setLinkMenu({ url: href, text, pos, x: Math.min(window.innerWidth - 130, Math.max(130, r.left + r.width / 2)), y: Math.min(window.innerHeight - 64, r.bottom + 10) });
    setLinkEditing(false); setLinkDraft(href); setLinkCopied(false);
  };
  useEffect(() => {
    linkClickRef.current = (ev: MouseEvent, ed: any) => {
      const a = (ev.target as HTMLElement)?.closest?.('a[data-inline-content-type="link"]') as HTMLAnchorElement | null;
      if (!a) return false;
      const href = a.getAttribute('href') || '';
      if (!href) return false;
      ev.preventDefault();
      openLinkFromEvent(ev, ed, href, a);
      return true;
    };
  }, [onOpenDoc, editor]);
  const getMentionItems = async (query: string): Promise<DefaultReactSuggestionItem[]> => {
    const q = (query || '').trim().toLowerCase();
    return (mentionDocs || []).filter((d) => d.id !== docId && (d.title || '').toLowerCase().includes(q)).slice(0, 20).map((d) => ({
      title: (d.icon ? d.icon + ' ' : '') + (d.title || '未命名文档'),
      subtext: '页面引用',
      group: '页面',
      onItemClick: () => {
        editor.insertInlineContent([{ type: 'link', href: 'https://craft.local/doc/' + d.id, content: [{ type: 'text', text: (d.icon ? d.icon + ' ' : '') + (d.title || '未命名文档'), styles: {} }] } as any]);
      },
    }));
  };
  return (
    <DocNavContext.Provider value={navValue}>
      <div className='editor-host' ref={hostRef} style={{ visibility: revealed ? 'visible' : 'hidden' }} onClick={(e) => {
        const img = (e.target as HTMLElement).closest?.('img.bn-visual-media') as HTMLImageElement | null;
        if (!img) return;
        let caption = '';
        try {
          const outer = img.closest('.bn-block-outer');
          const blockId = outer?.getAttribute('data-id') || '';
          caption = String((editor as any).getBlock?.(blockId)?.props?.caption || '');
        } catch { /* ignore */ }
        setLightbox({ src: img.currentSrc || img.src, alt: img.alt || '', caption });
      }}>
        <BlockNoteView editor={editor} theme='light' onChange={handleChange}>
          <SuggestionMenuController triggerCharacter='@' getItems={getMentionItems} />
        </BlockNoteView>
      </div>
      {linkMenu ? (
        <div className='cw-link-menu' style={{ left: linkMenu.x, top: linkMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {linkEditing ? (
            <div className='cw-link-edit'>
              <input autoFocus value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLinkEdit(); } if (e.key === 'Escape') setLinkMenu(null); }} />
              <button onClick={applyLinkEdit}>保存</button>
            </div>
          ) : (
            <>
              <button className='cw-link-edit-btn' onClick={() => setLinkEditing(true)}>编辑链接</button>
              <button className='cw-link-icon-btn' title='打开链接' onClick={() => { const u = linkMenu.url; setLinkMenu(null); openLinkTarget(u); }}><ExternalLink size={15} /></button>
              <button className='cw-link-icon-btn' title={linkCopied ? '已复制' : '复制链接'} onClick={() => void copyLinkUrl()}>{linkCopied ? <Check size={15} /> : <Copy size={15} />}</button>
              <button className='cw-link-edit-btn cw-link-remove' onClick={removeLink}>移除链接</button>
            </>
          )}
        </div>
      ) : null}
      {lightbox ? (
        <div className='cw-lightbox' role='dialog' aria-label='图片预览' onClick={() => setLightbox(null)}>
          <button className='cw-lightbox-close' title='关闭' onClick={(e) => { e.stopPropagation(); setLightbox(null); }}><X size={20} /></button>
          <img src={lightbox.src} alt={lightbox.alt} onClick={(e) => e.stopPropagation()} />
          {lightbox.caption ? <div className='cw-lightbox-caption'>{lightbox.caption}</div> : null}
        </div>
      ) : null}
    </DocNavContext.Provider>
  );
}
