// Counts visible feed pictures without changing the page. Identity stays on the device; only totals leave it.
(() => {
  const bridge = globalThis.IGFilterBridge;
  if (!/(^|\.)instagram\.com$/i.test(location.hostname) || !bridge?.drawn) return;
  const drawn = new WeakMap();
  let scheduled = false;
  function sample() {
    scheduled = false;
    if (location.pathname !== '/' || document.visibilityState === 'hidden') return;
    const pictures = [];
    for (const el of document.querySelectorAll('article img, article [style*="background-image"]')) {
      if (el.closest('[data-igx], [data-igf-hold], [data-igf-gone], [data-igt], [data-fhr]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 120 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) continue;
      let visible = true;
      for (let node = el; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        if (css.display === 'none' || css.visibility !== 'visible' || +css.opacity === 0) { visible = false; break; }
      }
      if (!visible || (el.tagName === 'IMG' && (!el.complete || !el.naturalWidth))) continue;
      const css = getComputedStyle(el);
      const url = el.tagName === 'IMG' ? el.currentSrc || el.src : /^url\(["']?(.+?)["']?\)$/.exec(css.backgroundImage)?.[1];
      if (!url || drawn.get(el) === url) continue;
      // A dialog or a carousel's clipped slide is not a picture drawn on screen.
      const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
      const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit) || hit.closest('article') === el.closest('article'))) continue;
      drawn.set(el, url);
      pictures.push(url);
    }
    if (pictures.length) bridge.drawn(pictures);
  }
  const queue = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(sample); } };
  new MutationObserver(queue).observe(document, { subtree: true, childList: true, attributes: true });
  addEventListener('scroll', queue, { capture: true, passive: true });
  addEventListener('load', queue, true);
  addEventListener('visibilitychange', queue);
  setInterval(queue, 1000); // catches in-place route and stylesheet changes
  queue();
})();
