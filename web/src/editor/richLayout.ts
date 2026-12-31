const PANEL_BG: Record<string, string> = { blue: '#ecf3fe', purple: '#e6e6ff', gray: '#eeedf0', brown: '#f2e9df', red: '#ffe3e5', orange: '#ffead4', yellow: '#fff5cc', green: '#ebf7f7', pink: '#fde5ef' };

/** Mark consecutive colored blocks and image blocks in an editor host (shared by the live editor and read-only previews). */
const IMAGE_RATIOS: Record<string, number> = { '1:1': 1, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16, '3:4': 3 / 4 };

export function observeRichLayout(rootEl: HTMLElement, getBlocks?: () => any[]): () => void {
  const liveEditor = !!rootEl.closest('.editor-host');
  let raf = 0;
  const mark = () => {
    rootEl.querySelectorAll<HTMLElement>('.bn-block-outer').forEach((o) => {
      const wasImageRow = o.dataset.cwImageRow !== undefined;
      delete o.dataset.cwPanel; delete o.dataset.cwPanelPad; delete o.dataset.cwImageRow; delete o.dataset.cwImageCols; delete o.dataset.cwImageLast; o.style.removeProperty('--cw-panel-bg'); o.style.removeProperty('width'); o.style.removeProperty('--cw-image-h');
      if (wasImageRow && liveEditor) {
        const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
        if (img) img.setAttribute('draggable', 'false');
      }
    });
    if (getBlocks) {
      const apply = (blocks: any[]) => {
        for (const b of blocks || []) {
          if (b?.type === 'group' && b?.id) {
            const el = rootEl.querySelector<HTMLElement>('.bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(b.id) : b.id) + '"]');
            if (el) el.dataset.cwGroupCollapsed = b?.props?.collapsed ? '1' : '0';
          }
          if (b?.type === 'image' && b?.id) {
            const el = rootEl.querySelector<HTMLElement>('.bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(b.id) : b.id) + '"]');
            if (el) {
              const ratio = String(b?.props?.cwRatio || 'original');
              el.dataset.cwImageRatio = ratio;
              el.dataset.cwImageCrop = String(b?.props?.cwCrop || 'center');
              const wrapper = el.querySelector<HTMLElement>('.bn-file-block-content-wrapper');
              if (wrapper && ratio !== 'original' && (!wrapper.style.width || wrapper.style.width === 'fit-content')) wrapper.style.width = '100%';
            }
          }
          if (Array.isArray(b?.children)) apply(b.children);
        }
      };
      apply(getBlocks() || []);
    }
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
      const markImageRow = (items: HTMLElement[], maxHeight: number) => {
        if (items.length < 2) return;
        const cols = Math.min(items.length, 4);
        items.forEach((o, i) => { o.dataset.cwImageRow = ''; o.dataset.cwImageCols = String(cols); if (i === items.length - 1) o.dataset.cwImageLast = ''; });
        if (!liveEditor) return;
        items.forEach((o) => {
          const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
          if (img) img.setAttribute('draggable', 'true');
        });
        items.forEach((o) => {
          const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
          if (img && !img.complete && img.dataset.cwAspectQueued !== '1') {
            img.dataset.cwAspectQueued = '1';
            img.addEventListener('load', () => { delete img.dataset.cwAspectQueued; schedule(); }, { once: true });
          }
        });
        if (window.innerWidth < 700) return;
        const groupWidth = groupEl.getBoundingClientRect().width;
        const available = groupWidth - 8 * (items.length - 1);
        if (available <= 80) return;
        const ars = items.map((o) => {
          const preset = IMAGE_RATIOS[o.dataset.cwImageRatio || ''];
          if (preset) return preset;
          const img = o.querySelector<HTMLImageElement>('img.bn-visual-media');
          return img && img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 4 / 3;
        });
        const sum = ars.reduce((a, b) => a + b, 0);
        const height = Math.min(maxHeight, available / sum);
        items.forEach((o, i) => {
          const width = Math.max(36, Math.floor(height * ars[i] * 100) / 100);
          o.style.width = width + 'px';
          o.style.setProperty('--cw-image-h', Math.round(height * 100) / 100 + 'px');
        });
      };
      const flushImages = () => {
        if (run.length >= 2) {
          if (liveEditor && window.innerWidth >= 700 && run.length > 4) {
            for (let i = 0; i < run.length; i += 4) markImageRow(run.slice(i, i + 4), Infinity);
          } else {
            markImageRow(run, 360);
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
  const schedule = () => {
    if (raf) return;
    raf = window.requestAnimationFrame(() => { raf = 0; mark(); });
  };
  mark();
  const ro = new MutationObserver(schedule);
  ro.observe(rootEl, { childList: true, subtree: true });
  const timers = [120, 350, 900].map((ms) => window.setTimeout(schedule, ms));
  const onResize = () => schedule();
  window.addEventListener('resize', onResize);
  return () => { ro.disconnect(); timers.forEach((t) => window.clearTimeout(t)); window.removeEventListener('resize', onResize); if (raf) window.cancelAnimationFrame(raf); };
}
