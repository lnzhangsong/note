import { useEffect, useRef, useState } from 'react';
import DocPreview from './DocPreview';

type GalleryDoc = { id: string; title: string; pageStyle?: Record<string, string>; previewBlocks?: any[] };

export default function DocGallery({ docs, onOpen, theme }: { docs: GalleryDoc[]; onOpen: (doc: any) => void; theme: 'dark' | 'light' }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(6);
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const update = () => {
      const w = el.clientWidth; const gap = 18; const min = 190;
      setCols(Math.max(1, Math.min(10, Math.floor((w + gap) / (min + gap)))));
    };
    update();
    const ro = new ResizeObserver(update); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className='gallery-grid' ref={wrapRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {docs.map((m) => (
        <button key={m.id} className='doc-card' onClick={() => onOpen(m)} title={m.title || '未命名文档'}>
          <DocPreview meta={{ title: m.title || '未命名文档', pageStyle: m.pageStyle, previewBlocks: m.previewBlocks }} theme={theme} />
        </button>
      ))}
    </div>
  );
}
