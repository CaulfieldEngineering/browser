// The YouTube app only (ios/YouTube/YouTubePage.swift): a back arrow in YouTube's top bar and the search box's list of
// recent searches. Runs in the filter's world, in the main frame, after the shared scripts.
//   1. YouTube's suggested searches are never shown, from before the page draws anything. In their place, while its
//      search is open: the searches made in this app in the last 24 hours (the app's own record, RecentSearches.swift),
//      those the filter's words match first, then the others, newest first, as in the Instagram app's list; narrowed to
//      the ones that hold what is typed. A tap runs the search as if it were typed (the same form, so the same checks);
//      the small arrow puts it in the box. Nothing clears, hides or removes a row. No searches: nothing is shown.
//   2. A back arrow at the left of the top bar, before the logo, on every page but the home page (YouTube has one only
//      while searching, and ours is away then): YouTube's own arrow, its size and the bar's colour, 44 x 48. The app does
//      the going back: the page before, or YouTube's home when there is none.
//   3. In the bottom bar, You sits level with Home (YouTube draws it a little lower). A page shorter than the screen is as
//      tall as the screen: WebKit places a fixed bar by the page's height, so on a short one it stood above the bottom.
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  'use strict';
  const g = globalThis;
  if (g.__ytList || typeof location === 'undefined' || !/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  const api = (g.__ytList = {});

  const css = `
    html { min-height: 100vh }
    yt-searchbox [role="listbox"], .ytSuggestionComponentSuggestion, ytm-search-suggestion, ytm-searchbox [role="listbox"], .searchbox-dropdown { display: none !important }
    #ytl-recent { position: absolute; left: 0; right: 0; top: 100%; z-index: 2; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; font: 400 16px/22px Roboto, -apple-system, Arial, sans-serif }
    #ytl-recent > div { position: relative; display: flex; align-items: stretch; min-height: 48px }
    #ytl-recent > div:not(:last-child)::after { content: ""; position: absolute; left: 16px; right: 0; bottom: 0; height: 1px; background: currentColor; opacity: .1; pointer-events: none }
    #ytl-recent button { margin: 0; border: 0; background: transparent; color: inherit; font: inherit; -webkit-tap-highlight-color: transparent; cursor: pointer }
    #ytl-recent button:active { opacity: .6 }
    #ytl-recent .q { flex: 1 1 auto; min-width: 0; padding: 8px 8px 8px 16px; text-align: left; overflow-wrap: anywhere }
    #ytl-recent .to { flex: none; width: 48px; min-height: 48px; padding: 0 12px 0 0; display: flex; align-items: center; justify-content: flex-end }
    #ytl-recent .to svg { display: block; width: 18px; height: 18px; fill: currentColor; opacity: .6; pointer-events: none }
    ytm-pivot-bar-item-renderer .pivot-bar-item-title.pivot-you { margin-top: -2px }
    [data-ytl-back] { position: relative }
    [data-ytl-back] > ytm-home-logo { margin-left: 36px !important }
    html[data-ytl-none] body > *:not(ytm-app):not(#ytl-none), html[data-ytl-none] ytm-app > *:not(ytm-mobile-topbar-renderer):not(:has(.mobile-topbar-header)) { display: none !important }
    #ytl-none { position: fixed; left: 0; right: 0; top: 48px; bottom: 0; z-index: 3; padding: 96px 16px 0; box-sizing: border-box; text-align: center; font: 400 16px/22px Roboto, -apple-system, Arial, sans-serif }
    #ytl-back { position: absolute; left: 0; top: 0; width: 44px; height: 48px; margin: 0; padding: 0 0 0 8px; box-sizing: border-box; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; cursor: pointer }
    #ytl-back:active { opacity: .6 }
    #ytl-back svg { display: block; width: 24px; height: 24px; fill: currentColor; pointer-events: none }`;
  const addStyle = () => {
    const p = document.head || document.documentElement;
    if (!p || document.getElementById('ytl-style')) return;
    const s = document.createElement('style'); s.id = 'ytl-style'; s.textContent = css; p.appendChild(s);
  };

  // ---- a stopped search (NoResults.swift): YouTube's bar stays, everything under it is out of the page's view ----
  let stopped = false, none = null, bar = false;
  const colour = (els, k, or) => { for (const e of els) { const c = e && getComputedStyle(e)[k]; if (c && !/^transparent$|, 0\)$/.test(c)) return c; } return or; };
  /** On: "No results" under the bar, true once it is there; false when this page has no bar. Off: the page again. */
  api.none = (on) => {
    const root = document.documentElement;
    stopped = !!on && !!document.querySelector('.mobile-topbar-header');
    if (!stopped) { root.removeAttribute('data-ytl-none'); if (none) none.remove(); back(); return false; }
    for (const v of document.querySelectorAll('video, audio')) { try { v.pause(); } catch (e) {} }
    addStyle();
    if (!none) { none = document.createElement('div'); none.id = 'ytl-none'; const t = document.createElement('div'); t.style.opacity = '.6'; t.textContent = 'No results'; none.append(t); }
    const dark = matchMedia('(prefers-color-scheme: dark)').matches, app = document.querySelector('ytm-app');
    none.style.backgroundColor = colour([app, document.body, root], 'backgroundColor', dark ? '#0f0f0f' : '#fff');
    none.style.color = colour([app, document.body], 'color', dark ? '#f1f1f1' : '#0f0f0f');
    root.setAttribute('data-ytl-none', '');
    document.body.appendChild(none);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    scrollTo(0, 0);
    back();
    return true;
  };
  function keepNone() {
    if (stopped && none && !none.isConnected && document.body) document.body.appendChild(none);
    // Once: the bar is there, for a search stopped before any page was.
    if (!bar && document.querySelector('.mobile-topbar-header')) { bar = true; try { Promise.resolve(webkit.messageHandlers.ytl.postMessage('bar')).catch(() => {}); } catch (e) {} }
  }

  // ---- the back arrow ----
  const NS = 'http://www.w3.org/2000/svg', ARROW = 'M10.293 4.293 2.586 12l7.707 7.706a1 1 0 101.414-1.413L6.414 13H20a1 1 0 000-2H6.414l5.293-5.292a1 1 0 00-1.414-1.415Z';
  let arrow = null;
  const makeArrow = () => {
    const b = document.createElement('button'); b.id = 'ytl-back'; b.type = 'button'; b.setAttribute('aria-label', 'Back');
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ARROW); s.appendChild(p); b.appendChild(s);
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { Promise.resolve(webkit.messageHandlers.ytl.postMessage('back')).catch(() => {}); } catch (x) { history.back(); } });
    return b;
  };
  function back() {
    const head = document.querySelector('.mobile-topbar-header');
    const logo = head && head.querySelector(':scope > ytm-home-logo');
    const want = !!logo && (stopped || location.pathname !== '/') && !head.querySelector('.mobile-topbar-back-arrow') && getComputedStyle(logo).display !== 'none';
    for (const h of document.querySelectorAll('[data-ytl-back]')) if (h !== head || !want) h.removeAttribute('data-ytl-back');
    if (!want) { if (arrow && arrow.isConnected) arrow.remove(); return; }
    if (!arrow) arrow = makeArrow();
    if (!head.hasAttribute('data-ytl-back')) head.setAttribute('data-ytl-back', '');
    // Last in the bar and placed over its left end, so YouTube's own elements keep their order.
    if (arrow.parentElement !== head) head.appendChild(arrow);
    const c = getComputedStyle(head.querySelector('.mobile-topbar-header-content') || head).color;
    if (arrow.style.color !== c) arrow.style.color = c;
  }

  // ---- the recent searches ----
  const DAY = 24 * 3600e3, UP = 'M5 15h2V8.41L18.59 20 20 18.59 8.41 7H15V5H5z';
  const fold = (t) => String(t || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const box = () => document.querySelector('yt-searchbox input[name="search_query"], input.yt-searchbox-input');
  let rows = [], asked = 0, list = null, drawn = '';
  /** The app's answer: [{ q, at }], in the order they are shown. */
  function ask(now) {
    if (!now && Date.now() - asked < 5000) return;
    asked = Date.now();
    let p; try { p = Promise.resolve(webkit.messageHandlers.ytl.postMessage('recent')); } catch (e) { return; }
    p.then((a) => { if (Array.isArray(a)) { rows = a.filter((r) => r && typeof r.q === 'string' && r.q && Number.isFinite(r.at)); recent(); } }).catch(() => {});
  }
  function put(i, words) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, words);
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function run(words) {
    const i = box(), to = '/results?search_query=' + encodeURIComponent(words), from = location.href;
    if (!i || !i.form) { location.assign(to); return; }
    put(i, words);
    try { i.form.requestSubmit(); } catch (e) { location.assign(to); return; }
    i.blur();
    // YouTube's own handling of the form changes the address at once.
    setTimeout(() => { if (location.href === from) location.assign(to); }, 1500);
  }
  function makeRow(words) {
    const d = document.createElement('div'), q = document.createElement('button'), to = document.createElement('button');
    q.type = to.type = 'button'; q.className = 'q'; to.className = 'to'; q.textContent = words;
    to.setAttribute('aria-label', 'Put ' + words + ' in the search box');
    const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', UP); s.appendChild(p); to.appendChild(s);
    const on = (b, f) => b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); f(); });
    on(q, () => run(words));
    on(to, () => { const i = box(); if (i) { put(i, words); i.focus(); recent(); } });
    d.append(q, to);
    return d;
  }
  /** Our list under the open search box; away otherwise. */
  function recent() {
    const head = document.querySelector('.mobile-topbar-header'), i = head && box();
    const open = !!i && head.contains(i) && (head.getAttribute('data-mode') === 'searching' || document.activeElement === i);
    if (!open) { if (list && list.isConnected) list.remove(); drawn = ''; return; }
    ask();
    const typed = fold(i.value), since = Date.now() - DAY, seen = new Set();
    const show = rows.filter((r) => { const k = fold(r.q); if (r.at < since || seen.has(k) || !k.includes(typed)) return false; seen.add(k); return true; });
    if (!show.length) { if (list && list.isConnected) list.remove(); drawn = ''; return; }
    if (!list) { list = document.createElement('div'); list.id = 'ytl-recent'; list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Recent searches'); list.addEventListener('mousedown', (e) => e.preventDefault()); }
    const key = show.map((r) => r.q).join('\n');
    if (key !== drawn) { drawn = key; list.replaceChildren(...show.map((r) => makeRow(r.q))); }
    if (list.parentElement !== head) head.appendChild(list);
    // YouTube's own list's colours, dark or light; as high as what the keyboard leaves.
    const theirs = getComputedStyle(head.querySelector('[role="listbox"]') || head), v = g.visualViewport;
    const bg = /rgba\(.*, 0\)|transparent/.test(theirs.backgroundColor) ? getComputedStyle(head).backgroundColor : theirs.backgroundColor;
    if (list.style.backgroundColor !== bg) list.style.backgroundColor = bg;
    if (list.style.color !== theirs.color) list.style.color = theirs.color;
    const max = Math.max(96, Math.floor((v ? v.height : innerHeight) - (head.getBoundingClientRect().bottom - (v ? v.offsetTop : 0)))) + 'px';
    if (list.style.maxHeight !== max) list.style.maxHeight = max;
  }

  function apply() { addStyle(); keepNone(); back(); recent(); }
  new MutationObserver(apply).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mode'] });
  for (const type of ['focusin', 'focusout', 'input']) document.addEventListener(type, () => { if (type === 'focusin') ask(true); recent(); }, true);
  if (g.visualViewport) for (const type of ['resize', 'scroll']) visualViewport.addEventListener(type, recent);
  document.addEventListener('DOMContentLoaded', apply, { once: true });
  setInterval(apply, 1000);
  ask(true); // before the box is opened, so the list is there with it
  apply();
});
