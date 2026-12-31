import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { codeLabel } from './codeLanguages';

type OverlayItem = { id: string; top: number; left: number; width: number; height: number; label: string; numbers: string; bg: string };

/** Renders Craft-style line numbers and language labels above the editor without touching BlockNote's DOM.
 *  Overlays are absolutely positioned inside the scrolling editor host so they move with the scroll like native content. */
export function CodeBlockOverlay({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const [items, setItems] = useState<OverlayItem[]>([]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const hostRect = host.getBoundingClientRect();
      const next: OverlayItem[] = [];
      host.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type="codeBlock"]').forEach((content, index) => {
        const rect = content.getBoundingClientRect();
        if (rect.width <= 0) return;
        const code = content.querySelector<HTMLElement>('pre > code');
        const lines = Math.max(1, (code?.textContent || '').split('\n').length);
        const outer = content.closest<HTMLElement>('.bn-block-outer');
        next.push({
          id: outer?.getAttribute('data-id') || 'code-' + index,
          top: rect.top - hostRect.top, left: rect.left - hostRect.left, width: rect.width, height: rect.height,
          label: codeLabel(content.getAttribute('data-language') || 'text'),
          numbers: Array.from({ length: lines }, (_, i) => String(i + 1)).join('\n'),
          bg: getComputedStyle(content).backgroundColor,
        });
      });
      setItems((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    const schedule = () => { if (raf) return; raf = window.requestAnimationFrame(measure); };
    measure();
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    const editorEl = host.querySelector('.bn-editor');
    if (editorEl) ro.observe(editorEl);
    const mo = new MutationObserver(schedule);
    mo.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-language', 'data-cw-code-theme'] });
    window.addEventListener('resize', schedule);
    const timers = [120, 350, 900].map((ms) => window.setTimeout(measure, ms));
    return () => {
      ro.disconnect(); mo.disconnect();
      window.removeEventListener('resize', schedule);
      timers.forEach((timer) => window.clearTimeout(timer));
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [hostRef]);
  if (!items.length) return null;
  return (
    <div className='cw-code-overlays' aria-hidden='true'>
      {items.map((item) => (
        <div key={item.id}>
          <div className='cw-code-linenos' style={{ top: item.top, left: item.left, backgroundColor: item.bg }}>{item.numbers}</div>
          <div className='cw-code-caption' style={{ top: item.top + item.height + 6, left: item.left, width: item.width }}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}
