// The Instagram app's own page script. Only the Instagram app carries it (the filter scripts in filter/shared are in
// every app), so a change here offers an update in that app alone. It runs in the filter's content world, before
// the shared scripts, so its Home handler hears a tap first; IGCore is looked up when it is needed.
(() => {
  const g = globalThis;
  if (g.IGApp || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  const note = (what) => { try { g.IGFilterBridge.stat('note-' + what); } catch {} };

  // ---- Home, tapped on the Following feed ----
  // As Instagram does it: part way down goes to the top; at the top asks for new posts. From any other page the tap is
  // ig-tidy.js's, which opens the feed.
  const variantOf = (u) => u.searchParams.get('variant');
  const isFeedAddress = (href) => {
    try { const u = new URL(href, location.href); return u.origin === location.origin && u.pathname === '/' && [null, 'home', 'following'].includes(variantOf(u)); } catch { return false; }
  };
  const onFollowing = () => location.pathname === '/' && variantOf(new URL(location.href)) === 'following';
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || !onFollowing()) return;
    const raw = (a.getAttribute('href') || '').trim();
    if (!raw || raw[0] === '#' || !isFeedAddress(raw)) return; // "#" is a button that opens a panel
    e.preventDefault(); e.stopImmediatePropagation();
    if (scrollY > 10) { note('feed-up'); scrollTo({ top: 0, left: 0, behavior: 'instant' }); return; }
    note('feed-new'); location.reload(); // a reload always asks the server for the page
  }, true);

  // ---- before the app loads the feed again after time away ----
  /** Something open or unfinished that a fresh load would lose: a dialog or sheet in sight, the creation dialog, a chosen
   *  file, a video filling the screen, words typed in a field. Instagram's own questions (with Not Now) hold nothing. */
  function holdsWork() {
    const C = g.IGCore;
    if (!C || C.creationDialog() || document.fullscreenElement) return true;
    for (const d of document.querySelectorAll('[role="dialog"], dialog[open]')) {
      if (C.isVisible(d) && ![...d.querySelectorAll('button, [role="button"]')].some((b) => /^not now$/i.test((b.textContent || '').trim()))) return true;
    }
    for (const f of document.querySelectorAll('input, textarea, [contenteditable]:not([contenteditable="false"])')) {
      if (f.tagName === 'INPUT' && f.type === 'file') { if (f.files && f.files.length) return true; continue; }
      if (f.tagName === 'INPUT' && !/^(text|search|email|url|tel|number|password)$/.test(f.type)) continue;
      if (String(f.value === undefined ? f.textContent : f.value).trim() && C.isVisible(f)) return true;
    }
    return false;
  }
  g.IGApp = { holdsWork };
  // The app's question (BrowserViewController.backOnFeed), answered on the page: "none" or "work".
  document.addEventListener('igapp-work', () => document.documentElement.setAttribute('data-igapp-work', holdsWork() ? 'work' : 'none'));
})();
