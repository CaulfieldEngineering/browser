// What is typed anywhere, when it holds a matched word (laptop filter 1.7.10 and the iPhone apps; Joe, 2026-12-17: "are you able to list anytime these
// words are typed anywhere? without hard-coding websites? like amazon searches, youtube searches, any random image
// website"). No list of sites. Two ways in, on every page:
//   (a) the address: every page address and every in-page address change, its query values, path and fragment decoded;
//   (b) a text field or search box when it is submitted (Enter, a form sent, a button clicked beside it): its value.
// Only submitted text, never keystrokes; never a password, card or one-time-code field. Only what matches the shared
// rules (rules.js: the named words, the theme, the filter's sexual and adult text terms) is sent; the background adds
// it to Recent searches, where it sorts last like every matched row.
// After the filter's config is in (the same gate as rules.js), so the rules are there.
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  if (window.top !== window || window.__typedWatch) return;
  window.__typedWatch = true;
  const R = globalThis.IGFilterRules;
  const hit = (t) => { try { return !!(R && (R.namedWord(t) || R.firstAny('text', t))); } catch { return false; } };
  const clean = (t) => String(t || '').replace(/[+_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const dec = (t) => { try { return decodeURIComponent(t); } catch { return t; } };
  // The laptop's background page, or the iPhone app's bridge (InstagramFilter.Bridge, op "typed").
  const send = (text) => {
    try { if (globalThis.chrome && chrome.runtime && chrome.runtime.sendMessage) return chrome.runtime.sendMessage({ wf: 'typed', text }); } catch {}
    try { webkit.messageHandlers.igf.postMessage({ op: 'typed', text }).catch(() => {}); } catch {}
  };

  // (a) the address
  let lastHref = '';
  function fromAddress() {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    const u = new URL(href), parts = [];
    for (const [, v] of u.searchParams) parts.push(v);
    for (const seg of u.pathname.split('/')) if (seg) parts.push(dec(seg).replace(/-/g, ' '));
    if (u.hash.length > 1) for (const bit of u.hash.slice(1).split(/[&=/?]/)) parts.push(dec(bit).replace(/-/g, ' '));
    for (const p of parts) { const t = clean(p); if (t && t.length < 300 && hit(t)) { send(t); return; } }
  }
  fromAddress();
  setInterval(fromAddress, 1000);
  addEventListener('popstate', fromAddress);
  addEventListener('hashchange', fromAddress);

  // (b) a field when it is submitted
  const SECRET = /pass|pwd|card|cc-|cvc|cvv|otp|one-time|security.?code|pin\b|ssn/i;
  function textOf(el) {
    if (!el) return '';
    if (el.isContentEditable) return el.innerText || '';
    if (el.tagName === 'TEXTAREA') return el.value || '';
    if (el.tagName === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      if (!['text', 'search', 'url', 'email', ''].includes(type)) return '';
      if (SECRET.test([el.name, el.id, el.autocomplete, el.getAttribute('aria-label') || '', el.placeholder || ''].join(' '))) return '';
      return el.value || '';
    }
    return '';
  }
  const fieldsOf = (root) => [...(root ? root.querySelectorAll('input, textarea, [contenteditable=""], [contenteditable="true"], [role="searchbox"], [role="combobox"]') : [])];
  let lastSent = '', lastAt = 0;
  function check(els) {
    for (const el of els) {
      const t = clean(textOf(el));
      if (!t || !hit(t)) continue;
      if (t === lastSent && Date.now() - lastAt < 3000) return;
      lastSent = t; lastAt = Date.now();
      send(t);
      return;
    }
  }
  addEventListener('submit', (e) => check(fieldsOf(e.target)), true);
  addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) check([e.target]); }, true);
  addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button, [role="button"], input[type="submit"], input[type="image"]');
    if (!b) return;
    const form = b.closest('form');
    check(form ? fieldsOf(form) : [document.activeElement, ...fieldsOf(b.parentElement && b.parentElement.parentElement)]);
  }, true);
});
