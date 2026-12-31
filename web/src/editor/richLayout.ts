const PANEL_BG: Record<string, string> = { blue: '#ecf3fe', purple: '#edecff', gray: '#eeedf0', brown: '#f2e9df', red: '#ffe3e5', orange: '#ffead4', yellow: '#fff5cc', green: '#ebf7f7', pink: '#fde5ef' };

/** Mark consecutive colored blocks and image blocks in an editor host (shared by the live editor and read-only previews). */
export function observeRichLayout(rootEl: HTMLElement): () => void {
  const liveEditor = !!rootEl.closest('.editor-host');
  const mark = () => {
    rootEl.querySelectorAll<HTMLElement>('.bn-block-outer').forEach((o) => {
      const wasImageRow = o.dataset.cwImageRow !== undefined;
      delete o.dataset.cwPanel; delete o.dataset.cwPanelPad; delete o.dataset.cwImageRow; delete o.dataset.cwImageCols; delete o.dataset.cwImageLast; o.style.removeProperty('--cw-panel-bg');
      if (wasImageRow && liveEditor) {
        const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
        if (img) img.setAttribute('draggable', 'false');
      }
    });
    rootEl.querySelectorAll<HTMLElement>('.bn-block-group').forEach((groupEl) => {
      let run: { outer: HTMLElement; color: string }[] = [];
      const flush = () => {
        if (!run.length) return;
        run.forEach((item, i) => {
          const pos = run.length === 1 ? 'single' : i === 0 ? 'first' : i === run.length - 1 ? 'last' : 'middle';
          item.outer.dataset.cwPanel = pos; item.outer.dataset.cwPanelPad = '';
          item.outer.style.setProperty('--cw-panel-bg', PANEL_BG[item.color] || '');
        });
        run = [];
      };
      for (const ch of Array.from(groupEl.children)) {
        if (!(ch instanceof HTMLElement)) continue;
        if (ch.classList.contains('ProseMirror-widget')) continue;
        if (!ch.classList.contains('bn-block-outer')) { flush(); continue; }
        const content = ch.querySelector(':scope > .bn-block > .bn-block-content[data-background-color]');
        const color = content?.getAttribute('data-background-color') || '';
        if (!color || color === 'default' || !PANEL_BG[color]) { flush(); continue; }
        if (run.length && run[run.length - 1].color !== color) flush();
        run.push({ outer: ch as HTMLElement, color });
      }
      flush();
    });
    rootEl.querySelectorAll<HTMLElement>('.bn-block-group').forEach((groupEl) => {
      let run: HTMLElement[] = [];
      const flushImages = () => {
        if (run.length >= 2) {
          const cols = Math.min(run.length, 4);
          run.forEach((o, i) => { o.dataset.cwImageRow = ''; o.dataset.cwImageCols = String(cols); if (i === run.length - 1) o.dataset.cwImageLast = ''; });
          if (liveEditor) {
            run.forEach((o) => {
              const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
              if (img) img.setAttribute('draggable', 'true');
            });
          }
        }
        run = [];
      };
      for (const ch of Array.from(groupEl.children)) {
        if (!(ch instanceof HTMLElement)) continue;
        if (ch.classList.contains('ProseMirror-widget')) continue;
        const content = ch.classList.contains('bn-block-outer') ? ch.querySelector(':scope > .bn-block > .bn-block-content[data-content-type="image"]') : null;
        if (content) { run.push(ch as HTMLElement); } else { flushImages(); }
      }
      flushImages();
    });
  };
  mark();
  const ro = new MutationObserver(mark);
  ro.observe(rootEl, { childList: true, subtree: true });
  const timers = [120, 350, 900].map((ms) => window.setTimeout(mark, ms));
  return () => { ro.disconnect(); timers.forEach((t) => window.clearTimeout(t)); };
}
