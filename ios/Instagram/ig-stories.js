// Stories (the Instagram app only, in the filter's content world, before the shared scripts).
//
// Instagram draws its row of stories only at its regular home ("/?variant=home"), never on the Following feed. So the
// Following feed gets one row of ours at its top, "Stories", which opens that regular home by an ordinary page load. There
// Instagram's own row is all that can be seen or touched: everything beside it is out of the page, and until the row is
// found nothing is shown at all. If it is not found in time the Following feed opens again, and ours is away for a day.
//   - The regular home is allowed only when it was opened that way, for the row and the stories opened from it. Anywhere else
//     it goes to the Following feed, as before (ig-tidy.js).
//   - Its posts are never drawn, and ig-app-page.js keeps every scroll there from its feed, so it asks for no more of them.
//   - A story opens, plays and closes as Instagram does it, and every picture and video in it is checked by ig-filter.js.
//   - Skipped, with one tap on Instagram's own "next" each and never more than a few in a row: a story marked as an ad, and,
//     among the stories opened from the row, one whose account the page offers to follow.
(() => {
  const g = globalThis;
  let root = document.documentElement; // not there yet on some loads: taken as soon as it is, before anything is drawn
  if (g.__igStories || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  g.__igStories = true;
  const FOLLOWING = '/?variant=following', OPEN = '/?variant=home#stories', FLAG = 'igapp.stories', PLAY = 'igapp.stories.playing', NONE = 'igapp.stories.none';
  const WAIT_MS = 12000, DAY = 864e5, SKIPS = 6;
  const note = (what) => { try { g.IGFilterBridge.stat('note-' + what); } catch {} };
  const get = (s, k) => { try { return s.getItem(k); } catch { return null; } }, put = (s, k, v) => { try { if (v === null) s.removeItem(k); else s.setItem(k, v); } catch {} };
  const variant = () => new URLSearchParams(location.search).get('variant');
  const regular = () => location.pathname === '/' && [null, 'home'].includes(variant());
  const inStory = () => /^\/stories\/(?!highlights\/)/.test(location.pathname);
  const fromRow = () => get(sessionStorage, PLAY) === '1'; // this story was opened from the row
  const here = () => regular() && get(sessionStorage, FLAG) === '1'; // set by a tap on our row, until the Following feed is back

  // ig-tidy.js sends the regular home to the Following feed; not here.
  let gate = g.FilterFeature;
  const allow = (name, href) => name === 'ig.followingFeed' && here() ? false : typeof gate === 'function' ? gate(name, href) : true;
  Object.defineProperty(g, 'FilterFeature', { configurable: true, get: () => allow, set: (f) => { gate = f; } });

  const style = document.createElement('style');
  style.textContent = `
    html[data-igapp-regular] article, html[data-igapp-regular] main video { display: none !important; }
    html[data-igapp-regular]:not([data-igapp-tray-in]) main { opacity: 0 !important; pointer-events: none !important; }
    html[data-igapp-regular] [data-igapp-path] > :not([data-igapp-path]):not([data-igapp-tray]) { display: none !important; }
    html[data-igapp-skip] section { opacity: 0 !important; }
    #igapp-stories { display: flex; align-items: center; gap: 12px; box-sizing: border-box; width: 100%; height: 48px; padding: 0 16px; border: 0;
      background: none; color: inherit; font: 600 15px -apple-system, system-ui, sans-serif; text-align: left; -webkit-tap-highlight-color: transparent; }
    #igapp-stories svg { width: 24px; height: 24px; flex: none; } #igapp-stories svg:last-child { width: 12px; margin-left: auto; opacity: .4; }`;

  // ---- the regular home: Instagram's row and nothing else ----
  let shownAt = 0, found = false, going = 0; // going: our row was tapped and this page is about to leave
  const TRAY = '[data-pagelet="story_tray"], [data-pagelet^="story_tray_"]';
  /** Instagram's row: by its own name for it, or the one strip above every post that scrolls sideways and holds pictures. */
  function findTray(main) {
    const ok = (el) => el && el.childElementCount && !el.querySelector('article, video') && el.querySelector('img, canvas');
    const named = [...main.querySelectorAll(TRAY)].find(ok);
    if (named) return named;
    return [...main.querySelectorAll('div, ul')].find((el) => {
      if (!/auto|scroll/.test(getComputedStyle(el).overflowX) || !ok(el)) return false;
      const r = el.getBoundingClientRect();
      return r.height >= 60 && r.height <= 180 && el.querySelectorAll('button, [role="button"]').length > 0;
    }) || null;
  }
  const clear = () => { for (const a of ['data-igapp-path', 'data-igapp-tray']) for (const el of document.querySelectorAll(`[${a}]`)) el.removeAttribute(a); root.removeAttribute('data-igapp-tray-in'); };
  function onlyTray() {
    const main = document.querySelector('main');
    const now = main && main.querySelector('[data-igapp-tray]');
    if (now && now.isConnected && !now.querySelector('article, video')) {
      let x = now.parentElement; while (x && x !== main && x.hasAttribute('data-igapp-path')) x = x.parentElement;
      if (x === main && main.hasAttribute('data-igapp-path')) return true;
    }
    clear();
    const tray = main && findTray(main);
    if (!tray) return false;
    tray.setAttribute('data-igapp-tray', '');
    for (let x = tray.parentElement; x; x = x.parentElement) { x.setAttribute('data-igapp-path', ''); if (x === main) break; }
    root.setAttribute('data-igapp-tray-in', '');
    return true;
  }
  function regularHome() {
    if (!shownAt) { shownAt = Date.now(); found = false; }
    if (!here()) { if (Date.now() - shownAt > 700) { shownAt = Date.now(); location.replace(FOLLOWING); } return; }
    if (onlyTray()) { if (!found) { found = true; note('stories-row'); } return; }
    if (Date.now() - shownAt < WAIT_MS || !navigator.onLine) return;
    note('stories-none'); put(localStorage, NONE, String(Date.now())); put(sessionStorage, FLAG, null);
    location.replace(FOLLOWING);
  }

  // ---- the Following feed: our row at its top ----
  function row() {
    const old = document.getElementById('igapp-stories');
    const post = location.pathname === '/' && variant() === 'following' && Date.now() - (+get(localStorage, NONE) || 0) > DAY && [...document.querySelectorAll('main article')].find((p) => !p.closest('[role="dialog"]'));
    if (!post) { if (old && (location.pathname !== '/' || variant() !== 'following')) old.remove(); return; }
    if (old && old.isConnected) return;
    let list = post; // the list's own box: the one that holds the posts' places
    while (list.parentElement && !list.style.paddingTop && !list.parentElement.matches('main, body')) list = list.parentElement;
    if (!list.parentElement) return;
    const b = document.createElement('button');
    b.id = 'igapp-stories'; b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke-dasharray="17 4"/><circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none"/></svg><span>Stories</span><svg viewBox="0 0 12 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6l6 6-6 6"/></svg>';
    b.addEventListener('click', (e) => { if (!e.isTrusted) return; e.stopPropagation(); note('stories-open'); going = Date.now(); put(sessionStorage, FLAG, '1'); location.assign(OPEN); });
    list.parentElement.insertBefore(b, list); // before the page is drawn again, so a place come back to is the place it was
  }
  // Home, tapped on the row's page: the Following feed (ig-tidy.js leaves this page alone).
  document.addEventListener('click', (e) => {
    const a = here() && e.target && e.target.closest && e.target.closest('a[href]');
    const raw = a && (a.getAttribute('href') || '').trim();
    if (!raw || raw[0] === '#') return;
    let u; try { u = new URL(raw, location.href); } catch { return; }
    if (u.origin !== location.origin || u.pathname !== '/') return;
    e.preventDefault(); e.stopImmediatePropagation();
    put(sessionStorage, FLAG, null); location.assign(FOLLOWING);
  }, true);

  // ---- a story on screen ----
  let skipped = 0, skippedAt = 0;
  const leaf = (el, re) => [...el.querySelectorAll('span, a, div, button, [role="button"]')].some((x) => !x.childElementCount && re.test((x.textContent || '').trim()));
  function story() {
    // On a phone "next" is a button without a name; named, a hidden story moves on by it instead of closing them all.
    for (const zone of document.querySelectorAll('section [role="button"]')) {
      const b = [...zone.children].filter((c) => c.tagName === 'BUTTON');
      if (b.length >= 4 && !zone.querySelector('[aria-label]')) b[2].setAttribute('aria-label', 'Next story');
    }
    const view = document.querySelector('section');
    const ad = !!view && leaf(view, /^(sponsored|ad)$/i);
    const stranger = !!view && !ad && fromRow() && leaf(view, /^follow$/i);
    if (!ad && !stranger) { root.removeAttribute('data-igapp-skip'); if (view && Date.now() - skippedAt > 1500) skipped = 0; return; }
    root.setAttribute('data-igapp-skip', '');
    if (Date.now() - skippedAt < 400) return; // the last tap is still at work
    skippedAt = Date.now();
    if (++skipped > SKIPS) { skipped = 0; note('stories-stop'); location.replace(FOLLOWING); return; }
    const next = document.querySelector('[aria-label="Next story"], button[aria-label="Next"], [role="button"][aria-label="Next"]');
    note(ad ? 'story-ad' : 'story-other');
    if (next) next.click(); else location.replace(FOLLOWING);
  }

  function look() {
    root = document.documentElement;
    if (!root) return;
    if (!style.isConnected) root.append(style);
    if (regular()) { root.setAttribute('data-igapp-regular', ''); regularHome(); }
    else if (root.hasAttribute('data-igapp-regular')) { root.removeAttribute('data-igapp-regular'); shownAt = 0; clear(); }
    if (inStory()) story(); else root.removeAttribute('data-igapp-skip');
    if (here()) put(sessionStorage, PLAY, '1'); else if (!inStory()) put(sessionStorage, PLAY, null);
    if (location.pathname === '/' && variant() === 'following' && Date.now() - going > 30000) put(sessionStorage, FLAG, null);
    row();
  }
  look();
  let due = 0;
  new MutationObserver(() => { if (regular() || inStory() || !style.isConnected || (location.pathname === '/' && !document.getElementById('igapp-stories'))) look(); else if (!due) due = setTimeout(() => { due = 0; look(); }, 60); }).observe(document, { childList: true, subtree: true });
  addEventListener('popstate', look, true);
  addEventListener('pageshow', (e) => { if (e.persisted) { going = 0; look(); } });
  document.addEventListener('igapp-address', look); // ig-app-page.js: Instagram changed the address itself
  setInterval(look, 250);
})();
