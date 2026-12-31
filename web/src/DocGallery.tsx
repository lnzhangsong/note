import DocPreview from './DocPreview';

type GalleryDoc = { id: string; title: string; pageStyle?: Record<string, string>; previewBlocks?: any[] };

export default function DocGallery({ docs, onOpen, theme }: { docs: GalleryDoc[]; onOpen: (doc: any) => void; theme: 'dark' | 'light' }) {
  return (
    <div className='gallery-grid'>
      {docs.map((m) => (
        <button key={m.id} className='doc-card' onClick={() => onOpen(m)} title={m.title || '未命名文档'}>
          <DocPreview meta={{ title: m.title || '未命名文档', pageStyle: m.pageStyle, previewBlocks: m.previewBlocks }} theme={theme} />
        </button>
      ))}
    </div>
  );
}
