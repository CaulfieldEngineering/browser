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
      let left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
      let top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
      let visible = true;
      for (let node = el; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        if (css.display === 'none' || css.visibility !== 'visible' || +css.opacity === 0) { visible = false; break; }
        if (node !== el) {
          const box = node.getBoundingClientRect();
          if (/^(hidden|clip|scroll|auto)$/.test(css.overflowX)) {
            left = Math.max(left, box.left + node.clientLeft);
            right = Math.min(right, box.left + node.clientLeft + node.clientWidth);
          }
          if (/^(hidden|clip|scroll|auto)$/.test(css.overflowY)) {
            top = Math.max(top, box.top + node.clientTop);
            bottom = Math.min(bottom, box.top + node.clientTop + node.clientHeight);
          }
        }
      }
      if (!visible || right <= left || bottom <= top || (el.tagName === 'IMG' && (!el.complete || !el.naturalWidth))) continue;
      const css = getComputedStyle(el);
      const url = el.tagName === 'IMG' ? el.currentSrc || el.src : /^url\(["']?(.+?)["']?\)$/.exec(css.backgroundImage)?.[1];
      if (!url || drawn.get(el) === url) continue;
      // A dialog or a carousel's clipped slide is not a picture drawn on screen.
      const x = (left + right) / 2, y = (top + bottom) / 2;
      const stack = document.elementsFromPoint(x, y);
      let index = stack.indexOf(el);
      // A painted image can deliberately ignore taps. Use its nearest hit-testable ancestor as the stack boundary.
      if (index < 0 && css.pointerEvents === 'none') {
        for (let parent = el.parentElement; parent && index < 0; parent = parent.parentElement) index = stack.indexOf(parent);
      }
      if (index < 0) continue;
      // Instagram can put a transparent tap target over a picture. An opaque sibling or dialog does cover it.
      if (stack.slice(0, index).some(node => {
        if (el.contains(node)) return false;
        if (node.closest('article') !== el.closest('article')) return true;
        const over = getComputedStyle(node);
        return /^(IMG|VIDEO|CANVAS|SVG)$/.test(node.tagName) || over.backgroundImage !== 'none'
          || !/^(transparent|rgba\([^)]*,\s*0\))$/.test(over.backgroundColor);
      })) continue;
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
