import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DocPreview from './DocPreview';

type GalleryDoc = { id: string; title: string; pageStyle?: Record<string, string>; previewBlocks?: any[] };

export default function DocGallery({ docs, onOpen, theme }: { docs: GalleryDoc[]; onOpen: (doc: any) => void; theme: 'dark' | 'light' }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(6);
  const [heights, setHeights] = useState<Record<string, number>>({});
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
  const reportHeight = useCallback((id: string, h: number) => {
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }));
  }, []);
  // True masonry: place each next document in the currently shortest column.
  const columns = useMemo(() => {
    const buckets = Array.from({ length: cols }, () => ({ total: 0, docs: [] as GalleryDoc[] }));
    for (const doc of docs) {
      let best = 0;
      for (let i = 1; i < buckets.length; i++) if (buckets[i].total < buckets[best].total - 0.5) best = i;
      buckets[best].docs.push(doc);
      buckets[best].total += (heights[doc.id] ?? 280) + 18;
    }
    return buckets.map((b) => b.docs);
  }, [docs, cols, heights]);
  return (
    <div className='gallery-grid' ref={wrapRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {columns.map((col, ci) => (
        <div className='gallery-col' key={ci}>
          {col.map((m) => (
            <button key={m.id} className='doc-card' onClick={() => onOpen(m)} title={m.title || '未命名文档'}>
              <DocPreview meta={{ title: m.title || '未命名文档', pageStyle: m.pageStyle, previewBlocks: m.previewBlocks }} theme={theme} onHeight={(h) => reportHeight(m.id, h)} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
