import { useEffect, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

type ColumnHandle = { key: string; blockId: string; columnIndex: number; left: number; top: number; height: number; startWidth: number };

/** Renders draggable column-boundary handles over tables and calls BlockNote's table-behavior command. */
export function TableColumnResizeOverlay({ hostRef, editor }: { hostRef: RefObject<HTMLDivElement | null>; editor: any }) {
  const [handles, setHandles] = useState<ColumnHandle[]>([]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const vh = window.innerHeight;
      const next: ColumnHandle[] = [];
      host.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type="table"]').forEach((content) => {
        const table = content.querySelector<HTMLTableElement>('table');
        const blockId = content.closest<HTMLElement>('.bn-block-outer')?.getAttribute('data-id') || '';
        if (!table || !blockId) return;
        const tableRect = table.getBoundingClientRect();
        if (tableRect.width <= 0 || tableRect.bottom < -40 || tableRect.top > vh + 40) return;
        const firstRow = table.rows[0];
        if (!firstRow) return;
        const cells = Array.from(firstRow.cells);
        let col = 0;
        cells.forEach((cell, cellIndex) => {
          const span = Math.max(1, cell.colSpan || 1);
          const rect = cell.getBoundingClientRect();
          const isLast = cellIndex === cells.length - 1;
          if (span === 1 && !isLast) {
            next.push({ key: blockId + ':' + col, blockId, columnIndex: col, left: rect.right, top: tableRect.top, height: tableRect.height, startWidth: rect.width });
          }
          col += span;
        });
      });
      setHandles((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    const schedule = () => { if (raf) return; raf = window.requestAnimationFrame(measure); };
    measure();
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    const editorEl = host.querySelector('.bn-editor');
    if (editorEl) ro.observe(editorEl);
    const mo = new MutationObserver(schedule);
    mo.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['colwidth', 'style'] });
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const timers = [120, 350, 900].map((ms) => window.setTimeout(measure, ms));
    return () => {
      ro.disconnect(); mo.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      timers.forEach((timer) => window.clearTimeout(timer));
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [hostRef]);
  const beginResize = (ev: ReactPointerEvent<HTMLDivElement>, handle: ColumnHandle) => {
    ev.preventDefault();
    ev.stopPropagation();
    const startX = ev.clientX;
    document.body.classList.add('cw-resizing-col');
    const onMove = (move: PointerEvent) => {
      const width = Math.max(60, Math.min(1600, Math.round(handle.startWidth + move.clientX - startX)));
      try {
        const ext = editor?.getExtension?.('table-behavior');
        ext?.setColumnWidth?.({ id: handle.blockId, columnIndex: handle.columnIndex, width });
      } catch { /* ignore */ }
    };
    const onUp = () => {
      document.body.classList.remove('cw-resizing-col');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  if (!handles.length) return null;
  return (
    <div className='cw-table-resize-overlays'>
      {handles.map((handle) => (
        <div key={handle.key} className='cw-table-col-handle' role='separator' aria-orientation='vertical' aria-label={'调整第 ' + (handle.columnIndex + 1) + ' 列宽度'} style={{ left: handle.left, top: handle.top, height: handle.height }} title='拖动调整列宽' onPointerDown={(e) => beginResize(e, handle)} />
      ))}
    </div>
  );
}
