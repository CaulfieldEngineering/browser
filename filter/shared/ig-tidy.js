// Instagram's prompts to open or get its app, hidden. The "Open app" / "Open Instagram" buttons, "Get the app" and "See
// this in the app" banners and sheets, and links to the App Store or the instagram:// scheme. A sheet that offers "Not
// now" is answered "Not now". On instagram.com only, in the filter's own content world; the app's Policy also ignores
// any link that would open the native app. Started by the filter config gate where there is one (the laptop: FilterGate
// runs it once the signed config is read), at once everywhere else. FilterFeature(name) says whether a feature is on
// for this page; with no gate, always.
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  const F = (name, href) => { const f = globalThis.FilterFeature; return typeof f !== "function" || f(name, href); };
  'use strict';
  if (globalThis.__igTidy || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  globalThis.__igTidy = { hidden: 0 };
  const WORDS = /^(open|get|use|download|switch to|continue in|see (this|more|it) (in|on)) (the )?(instagram )?(app|instagram)( for (a )?better experience)?\.?$/i;
  // Text runs together across elements ("...in the appNot now"), so no word boundary after "app".
  const SHEET = /(open|see|continue|watch|get).{0,30}\b(in|on) the (instagram )?app|\bopen instagram|\buse the app|\bget the app/i;
  const APPLINK = /^(instagram|itms-apps?|itms-appss?):|apps\.apple\.com|itunes\.apple\.com|\/download\/?($|\?)|app\.link|onelink\.me/i;

  // Instagram's own tab bar (the bottom bar on the phone, the side bar on a wide screen): found by its links (home, the
  // search tab, messages), marked data-igt-nav, and never touched by anything below, so it is the same on every page.
  // The one change to it is deliberate: no Reels tab; the other tabs share its room. Reels in the feed, on profiles and
  // in shared links stay.
  const TAB = 'a[href], [role="link"], [role="button"], button, [role="tab"], [role="menuitem"]';
  const tabsIn = (el) => { let n = 0; for (const t of el.querySelectorAll(TAB)) if (!t.parentElement.closest(TAB)) n++; return n; };
  // Search, wherever Instagram puts it: its own tab (a panel on a wide screen) or the search-and-explore tab that goes
  // to /explore/. Marked data-igt-search and never hidden: the Explore rules below take only an Explore that is not
  // also the way to search. (2026-12-17: the laptop showed no way to search.)
  const SEARCH_LABEL = /\bsearch\b/i;
  const searchLabel = (el) => { const l = el.getAttribute('aria-label') || ''; if (SEARCH_LABEL.test(l)) return true; for (const x of el.querySelectorAll('svg[aria-label], [aria-label], title')) if (SEARCH_LABEL.test(x.getAttribute('aria-label') || x.textContent || '')) return true; return SEARCH_LABEL.test((el.textContent || '').trim().slice(0, 40)); };
  function markSearch() {
    for (const bar of document.querySelectorAll('[data-igt-nav]')) for (const t of bar.querySelectorAll(TAB)) {
      if (t.parentElement.closest(TAB) || t.hasAttribute('data-igt-search') || !searchLabel(t)) continue;
      t.setAttribute('data-igt-search', '');
    }
  }
  function markNav() {
    const msgs = [...document.querySelectorAll('a[href^="/direct"]')];
    for (const m of msgs) {
      let bar = m.closest('nav, [role="navigation"]');
      if (!bar) for (let up = m.parentElement, i = 0; up && up !== document.body && i < 8; up = up.parentElement, i++) {
        if (up.querySelector('a[href^="/explore"]') && up.querySelector('a[href="/"], a[href^="/?"]')) { bar = up; break; }
      }
      if (!bar || bar.hasAttribute('data-igt-nav')) continue;
      bar.setAttribute('data-igt-nav', '');
    }
    markSearch();
    if (F('ig.noReelsTab')) for (const bar of document.querySelectorAll('[data-igt-nav]')) {
      for (const reels of bar.querySelectorAll('a[href="/reels/"], a[href^="/reels/?"]')) {
        // The tab's own slot: the reels link's ancestor that sits in the same row as the other tabs' slots.
        // Every kind of tab counts, not only links: on a wide screen Search, Notifications and Create are buttons or
        // "#" links, and a climb that counted links alone could take the Search beside Reels with it (2026-12-17).
        let slot = reels;
        while (slot.parentElement && slot.parentElement !== bar && tabsIn(slot.parentElement) <= 1) slot = slot.parentElement;
        if (!slot.hasAttribute('data-igt-reels')) { slot.setAttribute('data-igt-reels', ''); slot.style.setProperty('display', 'none', 'important'); }
      }
    }
  }
  const inNav = (el) => !!(el && el.closest && el.closest('[data-igt-nav]')) || !!(el && el.querySelector && el.querySelector('[data-igt-nav]'));
  // A prompt's own floating banner (a fixed or sticky strip, not the tab bar), so no close button or chevron is left.
  function bannerOf(el) {
    for (let up = el.parentElement, i = 0; up && up !== document.body && i < 5; up = up.parentElement, i++) {
      if (inNav(up)) return el;
      const cs = getComputedStyle(up);
      if ((cs.position === 'fixed' || cs.position === 'sticky') && up.getBoundingClientRect().height <= 160) return up;
    }
    return el;
  }
  const hide = (el) => { if (!el || inNav(el)) return; el = bannerOf(el); if (el.hasAttribute('data-igt') || inNav(el)) return; el.setAttribute('data-igt', ''); el.style.setProperty('display', 'none', 'important'); globalThis.__igTidy.hidden++; };
  function tidy(root) {
    if (!root || !root.querySelectorAll || !F('ig.appPrompts')) return;
    for (const a of root.querySelectorAll('a[href]')) if (APPLINK.test(a.getAttribute('href') || '')) hide(a);
    for (const b of root.querySelectorAll('a, button, [role="button"]')) {
      const t = (b.textContent || '').trim();
      if (t.length < 40 && WORDS.test(t)) hide(b);
    }
    // A sheet or banner whose message is "see this in the app": "Not now" if it has one, else hidden.
    for (const d of root.querySelectorAll('[role="dialog"], [role="presentation"], [role="banner"]')) {
      const t = (d.textContent || '').slice(0, 300);
      if (!SHEET.test(t)) continue;
      const notNow = [...d.querySelectorAll('button, [role="button"], a')].find((x) => /^(not now|cancel|close|continue (on|in) (the )?(web|browser))$/i.test((x.textContent || '').trim()) || /close/i.test(x.getAttribute('aria-label') || ''));
      if (notNow) { try { notNow.click(); } catch {} } else if (d.querySelectorAll('article, video').length === 0) hide(d);
    }
  }
  let t = 0;
  const run = () => { t = 0; markNav(); tidy(document.body); };
  new MutationObserver(() => { if (!t) t = setTimeout(run, 150); }).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', run, { once: true });
  // No Explore. On /explore and everything under it (the search tab's grid, tag and place grids, search results'
  // recommended posts) every post and reel tile is gone, so only the search box and the accounts it finds are left. On
  // the phone the search tab itself is /explore/, so its link stays; on a wide screen (the laptop), where search has
  // its own panel, the Explore link goes too.
  const tile = (sel) => `html[data-igt-explore] a[href*="${sel}"]:not([data-igt-nav] a)`;
  const exploreCss = [tile('/p/'), tile('/reel/'), tile('/reels/'), tile('/tv/')].join(',') + '{display:none !important}' +
    // the search page while it waits: no endless spinner under the search box
    'html[data-igt-explore] [role="progressbar"]:not([data-igt-nav] *),html[data-igt-explore] svg[aria-label^="Loading"],html[data-igt-explore] [data-visualcompletion="loading-state"]{display:none !important}' +
    // (the Explore link on a wide screen, unless it is also the way to search: then it stays, and goes to the search page)
    '@media (min-width: 768px) and (hover: hover){a[href="/explore/"]:not([data-igt-search]):not([aria-label*="earch"]):not(:has([aria-label*="earch"])),a[href^="/explore/?"]:not([data-igt-search]):not([aria-label*="earch"]):not(:has([aria-label*="earch"])){display:none !important}}';
  const markExplore = () => {
    const root = document.documentElement;
    if (!root || !F('ig.noExplore')) return;
    if (!document.getElementById('igt-style')) { const st = document.createElement('style'); st.id = 'igt-style'; st.textContent = exploreCss; (document.head || root).appendChild(st); }
    if (/^\/explore(\/|$)/.test(location.pathname)) root.setAttribute('data-igt-explore', ''); else root.removeAttribute('data-igt-explore');
  };
  markExplore();
  document.addEventListener('DOMContentLoaded', markExplore, { once: true });
  setInterval(markExplore, 250);

  // The search page, plain: on /explore and below only the search field and a plain list of results (accounts and
  // hashtags) are left. Gone: every video, every picture shown larger than a small avatar, the suggested, trending and
  // discover sections, and the Top / Reels / Places tabs with their tiles. A result keeps its small avatar (44 pt or
  // less), which the filter still judges there (ig-filter.js judges every picture on these pages, however small).
  const AVATAR = (globalThis.IGFilterConfig && globalThis.IGFilterConfig.searchAvatarPx) || 44;
  const SECTION = /^(suggested( for you)?|suggested accounts|trending|trending now|discover( people)?|explore|recommended( for you)?|popular|see all|more like this)$/i;
  const TABS = /^(top|reels|places|videos|for you)$/i;
  const gone = (el) => { if (el && !inNav(el) && !el.hasAttribute('data-igt')) { el.setAttribute('data-igt', ''); el.style.setProperty('display', 'none', 'important'); } };
  // The box a section heading heads: the smallest one around it that also holds that section's links, and never one
  // with the search field or another section's heading in it (so the real results are never taken with it).
  function sectionOf(head) {
    let box = head, best = head;
    for (let i = 0; i < 5 && box.parentElement && box.parentElement !== document.body; i++) {
      const up = box.parentElement;
      if (up.querySelector('input, textarea, [role="search"]')) break;
      const heads = [...up.querySelectorAll('h1, h2, h3, h4, span, div')].filter((x) => x.children.length <= 1 && SECTION.test((x.textContent || '').trim()));
      if (heads.length > 1) break;
      box = up;
      if (up.querySelectorAll('a[href]').length >= 2) { best = up; break; } // the heading's row and its list
    }
    return best;
  }
  function plainSearch() {
    markNav();
    if (!/^\/explore(\/|$)/.test(location.pathname) || !document.body || !F('ig.plainSearch')) return;
    if (globalThis.IGCore && globalThis.IGCore.creationDialog()) return; // what the user is posting is never touched
    for (const v of document.querySelectorAll('video')) gone(v.closest('a') || v);
    for (const img of document.querySelectorAll('img, [style*="background-image"]')) {
      const r = img.getBoundingClientRect();
      if (r.width > AVATAR + 0.5 || r.height > AVATAR + 0.5) gone(img.closest('a[href*="/p/"], a[href*="/reel/"]') || img);
    }
    for (const el of document.querySelectorAll('h1, h2, h3, h4, span, div')) {
      if (el.children.length > 1) continue;
      const t = (el.textContent || '').trim();
      if (!t || t.length > 30) continue;
      if (SECTION.test(t)) gone(sectionOf(el));
    }
    if (F('ig.searchTabs')) for (const tab of document.querySelectorAll('[role="tab"], [role="tablist"] a, [role="tablist"] button')) {
      if (TABS.test((tab.textContent || '').trim())) gone(tab);
    }
  }
  let ps = 0;
  // Only on the search pages: elsewhere a style that changes every frame (a story's progress bar, a video's) would
  // run this many times a second for nothing (the 500 ms look below still keeps the tab bar marked).
  new MutationObserver(() => { if (!ps && /^\/explore(\/|$)/.test(location.pathname)) ps = setTimeout(() => { ps = 0; plainSearch(); }, 60); }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style'] });
  setInterval(plainSearch, 500);

  // No "Suggested for you", anywhere on Instagram. By structure, not by words and a climb
  // (docs/instagram-filter-design.md): IGCore finds the rows (one account and one Follow each, in a list, with a
  // suggestion line or under a suggestions heading) and each is blanked in place through the guard, so a profile's own
  // Follow and Message, a post, a dialog (Followers, Following, likes), the navigation and a field the user types in can
  // never be taken. Earlier, a panel was "the smallest box around the words that holds a Follow", and a
  // profile's own Follow and Message row, whose chevron carries the words "Similar accounts" as an SVG title, was taken
  // as one. The suggestions page itself (/explore/people/) goes to the Following feed, and links to it are blanked.
  const SUGG_PAGE = /^\/explore\/people(\/|$)/;
  const CORE = globalThis.IGCore;
  function noSuggestions() {
    const root = document.documentElement;
    if (!root || !CORE || !(F('ig.noSuggestions') || F('ig.suggestedRows'))) return; // ig.suggestedRows: the name 1.6.3 does not know (its own code took a profile's Follow row)
    if (SUGG_PAGE.test(location.pathname)) { note('sugg-page'); location.replace(FOLLOWING); return; }
    if (!document.body) return;
    let rows = 0;
    for (const { row, heading } of CORE.suggestionRows(document.body)) {
      if (!row.hasAttribute('data-igx') && CORE.blank(row, 'sugg-row', 'structure')) rows++;
      if (heading && !heading.hasAttribute('data-igx')) CORE.blank(heading, 'sugg-head', 'structure');
    }
    if (rows) note('sugg-row');
    // A page of nothing but suggestions (no post in sight, the blank rows over half the screen) says so in one plain
    // line, drawn over the page by the root element: nothing is put into Instagram's tree and nothing of it moves.
    let share = 0; for (const r of document.querySelectorAll('[data-igx="sugg-row"]')) share += CORE.shareOf(r);
    const only = share > 0.5 && ![...document.querySelectorAll('main article')].some((p) => CORE.isVisible(p) && !p.hasAttribute('data-igx'));
    if (only !== root.hasAttribute('data-igx-only-sugg')) { if (only) { root.setAttribute('data-igx-only-sugg', ''); note('sugg-note'); } else root.removeAttribute('data-igx-only-sugg'); }
    if (only && !document.getElementById('igt-sugg-style')) { const st = document.createElement('style'); st.id = 'igt-sugg-style'; st.textContent = 'html[data-igx-only-sugg]::after{content:"Suggestions are hidden";position:fixed;left:0;right:0;top:40%;text-align:center;font:14px/1.4 -apple-system,system-ui,sans-serif;color:#737373;pointer-events:none;z-index:1}'; (document.head || root).appendChild(st); }
    // links to the suggestions page ("See all"), wherever they are outside the navigation
    for (const a of document.querySelectorAll('a[href^="/explore/people"]')) if (!a.hasAttribute('data-igx') && !a.closest('[data-igt-nav]')) CORE.blank(a, 'sugg-head', 'structure');
    // the button by a profile's Follow that opens its similar accounts: that button itself, by its label, in the header
    const head = CORE.profileHeader();
    if (head) for (const b of head.querySelectorAll('button, [role="button"]')) {
      if (!b.hasAttribute('data-igx') && /^similar accounts$/i.test(CORE.labelOf(b)) && !b.querySelector('button, [role="button"]')) { if (CORE.blank(b, 'sugg-button', 'structure')) note('sugg-button'); }
    }
  }
  let sg = 0;
  new MutationObserver(() => { if (!sg) sg = setTimeout(() => { sg = 0; noSuggestions(); }, 120); }).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', noSuggestions, { once: true });
  setInterval(noSuggestions, 1000);

  // A newly opened page starts at the top, as in the native app (a post's comments opened at the last comments).
  // Instagram changes pages without loading (pushState), so the old scroll position, the filter's collapsing of hidden
  // posts, or a comment box focused by the page can leave a new page part way down. For 1.5 s after a new address (not
  // Back or Forward, which keep Instagram's own restored position), the page is put back at the top as it builds, until
  // the user touches or scrolls it; a text box the page focused without a tap is let go so the keyboard does
  // not pull the page down. Back or Forward is told apart by the popstate event, which every Back and Forward fires.
  // (Not by history's length: WebKit does not grow it for an entry pushed without a fresh tap, so a new page can look
  // like Back by that measure.) How long a new page is kept at the top unless the user touches it: 4 s (run 67: on a
  // slow device WebKit scrolled a focused box into view after a 1.5 s window had closed).
  const SETTLE_MS = 4000;
  // What makes it a new page: another path, or another feed (the variant). Anything else in the address is the same
  // page saying something about itself: swiping a post's pictures sets ?img_index=2 (Instagram's
  // usePolarisPostSetURLSidecarIndex), and earlier that counted as a new page, so the post was thrown back to
  // its top and held there for four seconds.
  const pageOf = (href) => { try { const u = new URL(href, location.href); return u.origin + u.pathname + '?' + (u.searchParams.get('variant') || ''); } catch { return String(href).split('#')[0]; } };
  // Something the user would see as a glitch is noted for the mini PC (one line each; the app sends it as "js:<what>").
  const note = (what) => { try { const b = globalThis.IGFilterBridge; b && b.stat && b.stat('note-' + what); } catch {} };
  let toppedFor = 0;
  let lastHref = location.href, lastLen = history.length, popAt = 0, userAt = 0, settleUntil = 0;
  addEventListener('popstate', () => { popAt = Date.now(); settleUntil = 0; }, true); // Back ends any settling at once
  for (const ev of ['touchstart', 'wheel', 'keydown', 'mousedown']) addEventListener(ev, () => { userAt = Date.now(); }, { capture: true, passive: true });
  const atTop = () => {
    if (Date.now() > settleUntil || userAt > settleUntil - SETTLE_MS) return;
    const root = document.documentElement;
    if (scrollY > 0) {
      scrollTo(0, 0); root && root.setAttribute('data-igt-top', String(Date.now()));
      if (toppedFor !== settleUntil) { toppedFor = settleUntil; note('top'); } // once for each new page
    }
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA)$/.test(a.tagName) || a.isContentEditable)) {
      try { a.blur(); } catch {}
      if (document.activeElement === a) { try { a.setAttribute('readonly', ''); a.blur(); a.removeAttribute('readonly'); } catch {} }
      root && root.setAttribute('data-igt-blur', document.activeElement === a ? 'failed' : 'done');
    }
  };
  // "Navigation settled": data-igt-settled names the page (path and query) once the scroll logic is done with it: at
  // once for the first page, Back, Forward and a hash change; for a new page when its hold ends. The app tests wait on it.
  const here = () => location.pathname + location.search;
  const markSettled = () => { const r = document.documentElement; if (r) r.setAttribute('data-igt-settled', here()); };
  let firstMarked = false;
  setInterval(() => {
    if (!firstMarked && document.documentElement) { firstMarked = true; if (location.href === lastHref) markSettled(); }
    if (location.href === lastHref) return;
    const was = lastHref, grew = history.length > lastLen;
    lastHref = location.href; lastLen = history.length;
    const samePage = pageOf(was) === pageOf(location.href);
    const root = document.documentElement;
    // What the last change of page was, for the tests (data-igt-route). Earlier, this was written as
    // data-igt-nav, the very attribute that marks Instagram's tab bar: once Instagram had changed pages a single time
    // without loading, the whole page counted as "inside the tab bar". From then on Hide a picture said "No picture
    // there" wherever the user tapped, and everything else here and in ig-filter.js that leaves the tab bar alone (the
    // prompts, the search page, the account rows, the Reels tab's slot) was looking at the wrong thing.
    if (root) root.setAttribute('data-igt-route', [location.pathname, grew ? 'new' : 'same', Date.now() - popAt < 400 ? 'pop' : '-', userAt > Date.now() - 2000 ? 'touched' : '-'].join(' '));
    if (samePage || Date.now() - popAt < 400) { markSettled(); return; } // a hash change, or Back / Forward
    if (root) root.removeAttribute('data-igt-settled');
    const opened = location.href;
    setTimeout(() => { if (location.href === opened) markSettled(); }, SETTLE_MS + 20);
    if (!F('ig.pageTop')) return; // a new page put back at its top, where the config's ig.pageTop is on
    settleUntil = Date.now() + SETTLE_MS;
    if (root) root.setAttribute('data-igt-settle', String(settleUntil)); // when the putting-back ends (the app tests wait on it)
    for (const ms of [0, 60, 200, 450, 800, 1200, 1500, 2500, SETTLE_MS]) setTimeout(atTop, ms);
  }, 50);
  new MutationObserver(() => { if (Date.now() < settleUntil) atTop(); }).observe(document, { childList: true, subtree: true });
  // and a scroll the user did not make (no touch, wheel or key since the page opened) while it settles
  addEventListener('scroll', () => { if (Date.now() < settleUntil) atTop(); }, { capture: true, passive: true });
  // The home feed is the Following feed: only the accounts the user follows, newest first. "/" without a variant goes
  // to "/?variant=following": on arriving, on a tap of the home tab or the logo, and when Instagram changes the address
  // to "/" itself. An address that already names a variant (favorites, following) is left as it is, and so is Back. Its
  // posts, and any suggested posts after them, go through the filter like every other post.
  const FOLLOWING = '/?variant=following';
  // "variant=home" is Instagram's own suggested feed (where it goes after a story closes; seen live): as if none.
  const wantsFeed = (href) => { if (!F('ig.followingFeed')) return false; try { const u = new URL(href, location.href); const v = u.searchParams.get('variant'); return /(^|\.)instagram\.com$/i.test(u.hostname) && u.pathname === '/' && (v === null || v === 'home'); } catch { return false; } };
  const onFollowing = (href = location.href) => { try { const u = new URL(href, location.href); return /(^|\.)instagram\.com$/i.test(u.hostname) && u.pathname === '/' && u.searchParams.get('variant') === 'following'; } catch { return false; } };
  let feedPopAt = 0;
  addEventListener('popstate', () => { feedPopAt = Date.now(); }, true);
  if (wantsFeed(location.href)) { note('feed'); location.replace(FOLLOWING); }
  // Only a link that names a page is a way to the feed. On a wide screen Notifications, Search and Create are
  // <a href="#"> that open a panel or dialog; resolved against the Following feed, "#" read as the feed itself, so on the
  // home page this handler swallowed their clicks (Joe, 2026-12-16: "clicking on the Notifications button doesn't even
  // work. on desktop", "at least, from the home page").
  const namesPage = (a) => { const raw = (a.getAttribute('href') || '').trim(); return !!raw && raw[0] !== '#' && !/^javascript:/i.test(raw); };
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || !namesPage(a)) return;
    if (wantsFeed(a.href) || (F('ig.followingFeed') && onFollowing(a.href))) {
      e.preventDefault(); e.stopImmediatePropagation();
      // Home on the current feed keeps the document and its place. Pull to refresh asks for new posts.
      if (onFollowing()) { note('feed-stay'); return; }
      note('feed-tap'); location.assign(FOLLOWING);
    }
  }, true);
  let feedHref = location.href;
  setInterval(() => {
    if (location.href === feedHref) return;
    feedHref = location.href;
    if (wantsFeed(feedHref) && Date.now() - feedPopAt > 400) { note('feed-addr'); location.replace(FOLLOWING); }
  }, 100);

  // No Explore, the page itself (2026-12-17: the phone's live review saw /explore/ and /explore/search/ opened; Joe,
  // 2026-11-05: "let's get rid of the explore page"). Under /explore/ only the search field page stays, because on the
  // phone it is the one way to find an account by name (Instagram lists accounts there as he types). Everything else
  // goes, on arriving, on a tap and when Instagram changes the address by itself, Back included:
  //   /explore/                 the Explore page: on a phone to the search field (/explore/search/), on a wide screen
  //                             (where search is a panel) to the Following feed;
  //   /explore/tags/, /explore/locations/, /explore/search/keyword/ (the results of a typed word), /explore/grid and
  //   any other page under /explore/, and the keyword pages /popular/... : to the Following feed.
  // /explore/people/ (the suggestions page) has its own rule above. Links to these pages in the search results (a
  // hashtag, a place, "see all results") are taken off the search page, so the list is accounts only.
  const isIG = (u) => /(^|\.)instagram\.com$/i.test(u.hostname);
  const wide = () => { try { return matchMedia('(min-width: 768px) and (hover: hover)').matches; } catch { return false; } };
  const SEARCH = '/explore/search/';
  const exploreTo = (href) => {
    if (!F('ig.noExplore')) return null;
    let u; try { u = new URL(href, location.href); } catch { return null; }
    if (!isIG(u)) return null;
    const p = u.pathname.replace(/\/{2,}/g, '/');
    if (/^\/popular(\/|$)/i.test(p)) return FOLLOWING;
    if (!/^\/explore(\/|$)/i.test(p)) return null;
    if (/^\/explore\/people(\/|$)/i.test(p)) return null;
    if (/^\/explore\/search\/?$/i.test(p)) return null;
    // /explore/ itself is the search page on every screen (2026-12-17: on the laptop the search tab is gone or goes
    // here; sending it to the feed left no way to search). If Instagram will not open the search field page and sends
    // it back to /explore/, /explore/ stays as the search page itself, its grid hidden (the rules above), for ten minutes.
    if (/^\/explore\/?$/i.test(p)) return bounced() ? null : SEARCH;
    return FOLLOWING;
  };
  const BOUNCE = 'igt-search-bounce';
  const bounced = () => { try { return Date.now() - (+sessionStorage.getItem(BOUNCE) || 0) < 600000; } catch { return false; } };
  const sentToSearch = () => { try { sessionStorage.setItem('igt-search-sent', String(Date.now())); } catch {} };
  // the search field page that opened and stayed (1.2 seconds): the send worked, so nothing is a bounce
  let stayT = 0;
  const searchStayed = () => {
    if (stayT || !/^\/explore\/search\/?$/i.test(location.pathname)) return;
    stayT = setTimeout(() => { stayT = 0; if (/^\/explore\/search\/?$/i.test(location.pathname)) { try { sessionStorage.removeItem('igt-search-sent'); } catch {} } }, 1200);
  };
  globalThis.__igTidy.exploreTo = exploreTo; // for the tests
  const leaveExplore = (why) => {
    try { // sent to the search field page a moment ago and back on /explore/: Instagram will not open it here
      if (/^\/explore\/?$/i.test(location.pathname) && Date.now() - (+sessionStorage.getItem('igt-search-sent') || 0) < 2500 && !bounced()) { sessionStorage.setItem(BOUNCE, String(Date.now())); note('search-bounce'); }
    } catch {}
    const to = exploreTo(location.href);
    if (!to) return false;
    note('explore-' + why);
    if (to === SEARCH) sentToSearch();
    location.replace(to);
    return true;
  };
  leaveExplore('load');
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || !namesPage(a)) return;
    const to = exploreTo(a.href);
    if (!to) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // not in a new tab either
    note('explore-tap');
    if (to === FOLLOWING && onFollowing()) return;
    if (to === SEARCH && /^\/explore\/search\/?$/i.test(location.pathname)) return; // already on the search field
    if (to === SEARCH) sentToSearch();
    location.assign(to);
  }, true);
  let exploreHref = '';
  const watchExplore = () => { if (location.href === exploreHref) return; exploreHref = location.href; leaveExplore('addr'); searchStayed(); };
  setInterval(watchExplore, 100);
  addEventListener('popstate', () => setTimeout(watchExplore, 0), true);
  // On the search page: no hashtag, place or keyword results, only accounts.
  const offSearch = () => {
    if (!F('ig.noExplore') || !/^\/explore\/search\/?$/i.test(location.pathname) || !document.body) return;
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.hasAttribute('data-igt') || inNav(a)) continue;
      if (exploreTo(a.href) && a.getAttribute('href') !== SEARCH) gone(a);
    }
  };
  let os = 0;
  new MutationObserver(() => { if (!os && /^\/explore\/search\/?$/i.test(location.pathname)) os = setTimeout(() => { os = 0; offSearch(); }, 60); }).observe(document, { childList: true, subtree: true });
  setInterval(offSearch, 500);

  // Instagram's own Recent searches cannot be cleared (Joe, 2026-12-17: "oh locking instagram's clear all."): its
  // "Clear all" and each recent row's X are made invisible and inert in place, so the page keeps its look, on the search
  // page and panel, a "See all" view and Your activity's recent searches. A click or key on one does nothing.
  const CLEAR = /^(clear all|clear all searches|clear search history|clear searches|clear)$/i;
  const ROW_X = /^(close|remove|delete|dismiss|clear|hide|remove from recent|remove search)$/i;
  const RECENT = /^(recent|recent searches|recents)$/i;
  const labelOf = (el) => (el.getAttribute('aria-label') || (el.querySelector('svg[aria-label]') || { getAttribute: () => '' }).getAttribute('aria-label') || (el.querySelector('svg title') || {}).textContent || '').trim();
  function inRecent(el) {
    if (/recent_searches|recent-searches/i.test(location.pathname)) return true;
    for (let up = el.parentElement, i = 0; up && up !== document.body && i < 10; up = up.parentElement, i++) {
      for (const h of up.querySelectorAll('h1, h2, h3, h4, span, div')) if (h.children.length <= 1 && RECENT.test((h.textContent || '').trim())) return true;
    }
    return false;
  }
  function lockOne(b) {
    b.setAttribute('data-igt-lock', '');
    b.style.setProperty('visibility', 'hidden', 'important');
    b.style.setProperty('pointer-events', 'none', 'important');
    b.setAttribute('aria-hidden', 'true');
    b.setAttribute('tabindex', '-1');
  }
  function lockRecent() {
    if (!document.body) return;
    const lock = F('ig.lockRecent');
    if (!lock && !F('ig.pinRecent')) return;
    for (const b of document.querySelectorAll('button, [role="button"], a[role="link"]:not([href]), div[tabindex]')) {
      if (b.hasAttribute('data-igt-lock') || b.hasAttribute('data-igt-rowx') || inNav(b)) continue;
      // the words shown (an icon's SVG title is not shown, so innerText, not textContent)
      const t = (b.innerText || '').trim();
      if (t && t.length < 40 && CLEAR.test(t)) { if (lock && inRecent(b)) lockOne(b); continue; }
      if (!t && ROW_X.test(labelOf(b)) && !b.closest('input, [role="search"] > *:first-child') && b.closest('li, [role="listitem"], [role="row"], a[href], div') && inRecent(b)) {
        // a row's X: the row (up to four levels up) holds a link or a name beside it, not a search box
        let row = b.parentElement, ok = false;
        for (let i = 0; row && i < 4; row = row.parentElement, i++) if (row.querySelector('a[href], img') && !row.querySelector('input')) { ok = true; break; }
        // marked as a row's X (the pin below finds the rows by it); locked when the lock is on
        if (ok) { b.setAttribute('data-igt-rowx', ''); if (lock) lockOne(b); }
      }
    }
  }
  // `rolling`: the filter's own removal of a row 24 hours after it was searched (pinRecent, below), the one click the
  // lock lets by.
  let rolling = false;
  const lockedHit = (e) => !rolling && e.target && e.target.closest && e.target.closest('[data-igt-lock]');
  for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart', 'keydown']) {
    document.addEventListener(ev, (e) => { if (lockedHit(e) && (ev !== 'keydown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  let lr = 0;
  new MutationObserver(() => { if (!lr) lr = setTimeout(() => { lr = 0; lockRecent(); }, 30); }).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', lockRecent, { once: true });
  setInterval(lockRecent, 500);

  // Instagram's own Recent searches on a 24-hour clock (2026-12-18), the design of the Recent searches display: (1) a row the shared rules flag
  // (rules.js, the same terms as the display; or the mini PC's mark; or a flagged search that opened it) is pinned to the
  // bottom of the visible list for 24 hours from when it was searched, newest first, so newer
  // searches can never push it down or off; (2) 24 hours after it was searched, any row, flagged or not, leaves the list:
  // the filter presses the row's own X (Instagram's remove), and a row still there after three presses is hidden from
  // the list. Never before 24 hours and never on demand: the user's own Clear all and X stay locked (lockRecent above).
  // The time is our own capture, never the page's: a result opened from the search box or Enter in it (kept in this
  // page's storage), and the History and mini PC feed (the newest of them); a row with neither counts from when it was
  // first seen in the list. Pinned rows have text-only links above the navigation; the original rows are kept in place.
  // Nothing about the rows is printed or logged.
  const DAY = 24 * 3600e3;
  const PIN_STORE = 'igx-recent-24h';
  const pinStore = {
    get() { try { return JSON.parse(localStorage.getItem(PIN_STORE) || '{}') || {}; } catch { return {}; } },
    put(o) {
      const now = Date.now(), keys = Object.keys(o);
      for (const k of keys) if (Math.max(o[k].at || 0, o[k].seen || 0, o[k].open || 0, o[k].contentAt || 0) < now - 3 * DAY) delete o[k];
      const left = Object.keys(o); if (left.length > 600) left.sort((a, b) => Math.max(o[a].at || 0, o[a].seen || 0, o[a].open || 0, o[a].contentAt || 0) - Math.max(o[b].at || 0, o[b].seen || 0, o[b].open || 0, o[b].contentAt || 0)).slice(0, left.length - 600).forEach((k) => delete o[k]);
      try { localStorage.setItem(PIN_STORE, JSON.stringify(o)); } catch {}
    },
  };
  const fold = (t) => String(t || '').normalize('NFKC').toLowerCase().replace(/^[@#]+/, '').replace(/[\s_.]+/g, ' ').trim();
  const accountOf = (href) => {
    try {
      const u = new URL(href, location.href); if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] === 'stories' && parts[1]) return globalThis.IGCore?.accountOf('/' + parts[1] + '/') || null;
      if (parts.length === 2 && /^(tagged|reels|featured)$/.test(parts[1])) return globalThis.IGCore?.accountOf('/' + parts[0] + '/') || null;
      return globalThis.IGCore?.accountOf(u.href) || null;
    } catch { return null; }
  };
  const accountKey = (handle) => 'u:' + handle.toLowerCase();
  // A profile is classified by its handle's content rules and the account verdict, never its display name.
  const accountContent = (handle) => {
    const R = globalThis.IGFilterRules;
    try { return !!(R && (R.namedWord('@' + handle) || R.firstAny('text', '@' + handle))); } catch { return false; }
  };
  const flagged = (t) => {
    const R = globalThis.IGFilterRules; if (!R || !t) return false;
    const s = String(t);
    try { return !!(R.namedWord(s.replace(/[._]+/g, ' ')) || R.account(s) || R.firstAny('text', s)); } catch { return false; }
  };
  /** A link's key in the store and the words the feed would list it under. */
  function keyOf(href) {
    let u; try { u = new URL(href, location.href); } catch { return null; }
    if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
    let p; try { p = decodeURIComponent(u.pathname); } catch { p = u.pathname; }
    p = p.toLowerCase().replace(/\/+$/, '');
    const q = u.searchParams.get('q') || u.searchParams.get('query');
    if (q) return { key: 'q:' + fold(q), words: [q] };
    let m;
    if ((m = p.match(/^\/explore\/tags\/([^/]+)/))) return { key: 'tag:' + fold(m[1]), words: [m[1]] };
    if ((m = p.match(/^\/explore\/locations\/\d+\/?([^/]*)/))) return { key: 'p:' + p, words: m[1] ? [m[1].replace(/-/g, ' ')] : [] };
    const account = accountOf(u.href);
    if (account) return { key: accountKey(account), words: [account] };
    return { key: 'p:' + p, words: [] };
  }
  const searchBox = () => [...document.querySelectorAll('input[type="search"], input[placeholder="Search"], input[aria-label="Search input"], input[aria-label="Search"]')].find((i) => (i.value || '').trim());
  function captured(key, text) {
    if (!key) return;
    const st = pinStore.get(), e = st[key] || {}, now = Date.now();
    e.m = key.startsWith('u:') ? accountContent(key.slice(2)) : flagged(text) || (!!e.m && now - (e.at || 0) < DAY);
    e.at = now; if (!e.seen) e.seen = now;
    st[key] = e; pinStore.put(st);
  }
  // The capture: a result opened while the search box holds words, or Enter in the box.
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !F('ig.pinRecent')) return;
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || inNav(a) || a.querySelector('[data-igt-rowx]')) return;
    const box = searchBox(); if (!box) return;
    const k = keyOf(a.href); if (!k) return;
    captured(k.key, box.value + '\n' + (a.innerText || ''));
  }, true);
  // Only a real activation starts observation. DOM discovery, a route change, scroll and synthetic clicks do not.
  // A sitting survives same-site navigation. Time advances only in a visible, focused page, at most five minutes
  // after the last interaction. A suspended timer never credits its missing interval.
  const OBS_STORE = 'igx-account-observation';
  const observation = {
    get() { try { return JSON.parse(sessionStorage.getItem(OBS_STORE) || 'null'); } catch { return null; } },
    put(o) { try { sessionStorage.setItem(OBS_STORE, JSON.stringify(o)); } catch {} },
  };
  const sendAccount = (account, action, metrics = {}) => {
    const payload = { account, action, ...metrics };
    try { if (globalThis.chrome?.runtime?.sendMessage) { chrome.runtime.sendMessage({ wf: 'account', ...payload }); return; } } catch {}
    try { webkit.messageHandlers.igf.postMessage({ op: 'account', ...payload }).catch(() => {}); } catch {}
  };
  let lastSample = Date.now(), activeHref = location.href;
  const currentAccount = () => accountOf(location.href);
  const postID = (href) => { try { const u = new URL(href, location.href); return /(^|\.)instagram\.com$/i.test(u.hostname) ? u.pathname.match(/^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|tv)\/([^/]+)/)?.[1] || '' : ''; } catch { return ''; } };
  function reviewObservation(o) {
    if (o.reviewed || !(o.sec >= 30 || o.posts.length >= 3 || Object.values(o.postSec).some((n) => n >= 15))) return;
    o.reviewed = true;
    sendAccount(o.account, 'review', { seconds: Math.floor(o.sec), posts: o.posts.length, postSeconds: Math.floor(Math.max(0, ...Object.values(o.postSec))) });
  }
  function observeAccountClick(e) {
    if (!e.isTrusted || e.button > 0 || !F('ig.pinRecent')) return;
    const a = e.target?.closest?.('a[href]'); if (!a || a.hasAttribute('download')) return;
    const now = Date.now(), account = accountOf(a.href);
    let o = observation.get();
    if (account) {
      const st = pinStore.get(), old = st[accountKey(account)] || {};
      if (now - (old.open || 0) >= 1000) {
        st[accountKey(account)] = { ...old, at: now, open: now, seen: old.seen || now };
        pinStore.put(st); sendAccount(account, 'open');
      }
      if (!o || o.account !== account || now - o.last > 300000) o = { account, sec: 0, posts: [], postSec: {}, reviewed: false };
      Object.assign(o, { last: now, interaction: now, expected: a.href, post: '' });
    } else {
      const post = postID(a.href);
      // Only posts opened from this observed account's grid count, not feed impressions or automatic carousel moves.
      if (!o || !post || currentAccount() !== o.account || now - o.last > 300000) return;
      if (!o.posts.includes(post)) o.posts.push(post);
      Object.assign(o, { last: now, interaction: now, expected: a.href, post });
      reviewObservation(o);
    }
    observation.put(o); lastSample = now;
  }
  document.addEventListener('click', observeAccountClick, true);
  for (const event of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(event, (e) => {
    if (!e.isTrusted) return;
    const o = observation.get(); if (o && Date.now() - o.last <= 300000) { o.interaction = Date.now(); observation.put(o); }
  }, { capture: true, passive: true });
  function sampleObservation() {
    const now = Date.now(), gap = now - lastSample; lastSample = now;
    const o = observation.get(); if (!o) return;
    const routeAccount = currentAccount(), post = postID(location.href);
    const atTarget = routeAccount === o.account || (!!o.post && post === o.post);
    if (location.href !== activeHref) { activeHref = location.href; return; }
    if (!atTarget || document.visibilityState !== 'visible' || !document.hasFocus() || gap < 0 || gap > 2000 || now - o.interaction > 300000 || now - o.last > 300000) return;
    o.sec = Math.min(300, o.sec + gap / 1000); o.last = now;
    if (post && post === o.post) o.postSec[post] = Math.min(300, (o.postSec[post] || 0) + gap / 1000);
    reviewObservation(o); observation.put(o);
  }
  setInterval(sampleObservation, 1000);
  document.addEventListener('visibilitychange', () => { lastSample = Date.now(); });
  addEventListener('blur', () => { lastSample = Date.now(); });
  addEventListener('focus', () => { lastSample = Date.now(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !F('ig.pinRecent') || !e.target || !e.target.matches || !e.target.matches('input')) return;
    const box = searchBox(); if (box && box === e.target) captured('q:' + fold(box.value), box.value);
  }, true);
  // The feed: the day's searches on both devices (the laptop's background page, or the iPhone app's bridge), asked at
  // most every 30 seconds while a recent list is on the page. { folded words: { at, m } }, the newest time of each.
  let feed = new Map(), feedAsked = 0;
  function askFeed() {
    if (Date.now() - feedAsked < 30e3) return;
    feedAsked = Date.now();
    const take = (list) => {
      if (!Array.isArray(list)) return;
      const m = new Map(), st = pinStore.get(); let dirty = false;
      for (const x of list) {
        const at = x && Date.parse(x.at); if (!x || !x.query || !Number.isFinite(at)) continue;
        const account = typeof x.account === 'string' ? accountOf('/' + x.account + '/') : null;
        const k = account ? accountKey(account) : 'q:' + fold(x.query), o = m.get(k);
        if (account && x.matched && at <= Date.now() + 60000 && Date.now() - at < DAY) {
          const e = st[k] || {};
          if (at > (e.contentAt || 0)) { st[k] = { ...e, contentAt: at }; dirty = true; }
        }
        if (!o) m.set(k, { at, m: !!x.matched, account }); else { o.at = Math.max(o.at, at); o.m = o.m || !!x.matched; }
      }
      feed = m;
      if (dirty) pinStore.put(st);
    };
    try { if (globalThis.chrome && chrome.runtime && chrome.runtime.sendMessage) { chrome.runtime.sendMessage({ wf: 'recentFeed' }, (r) => { void (chrome.runtime && chrome.runtime.lastError); if (r && r.ok) take(r.searches); }); return; } } catch {}
    try { webkit.messageHandlers.igf.postMessage({ op: 'recentFeed' }).then((r) => take(r && r.searches)).catch(() => {}); } catch {}
  }
  const headingIn = (el) => { for (const h of el.querySelectorAll('h1, h2, h3, h4, span, div')) if (h.children.length <= 1 && RECENT.test((h.textContent || '').trim())) return true; return false; };
  /** Each recent row: its X and the row, the X's highest ancestor that holds no other row's X, no search box, no
   *  Clear all and no "Recent" heading (so the row is a child of the list). */
  function recentRows() {
    const out = [];
    for (const x of document.querySelectorAll('[data-igt-rowx]')) {
      if (!inRecent(x)) continue;
      let row = x;
      while (row.parentElement && row.parentElement !== document.body) {
        const up = row.parentElement;
        if (up.querySelectorAll('[data-igt-rowx]').length > 1 || up.querySelector('input, [data-igt-lock]:not([data-igt-rowx])') || headingIn(up) || (up.parentElement && headingIn(up.parentElement))) break;
        row = up;
      }
      out.push({ x, row });
    }
    return out;
  }
  const rollTries = new Map();
  function roll(r) {
    if (r.row.hasAttribute('data-igx-rolled')) return;
    const t = rollTries.get(r.key) || { n: 0, last: 0 };
    if (t.n >= 3) { r.row.setAttribute('data-igx-rolled', ''); r.row.style.setProperty('display', 'none', 'important'); return; }
    if (Date.now() - t.last < 4000) return;
    t.n++; t.last = Date.now(); rollTries.set(r.key, t);
    rolling = true;
    try { r.x.click(); } catch {} finally { rolling = false; }
  }
  // Remove the earlier CSS ordering too when a page already has it. Converting block rows to flex items activates
  // their z-index and can paint them over fixed navigation. The ordinary list now keeps its original display mode.
  function unorder(list) {
    const bare = (el) => { if (el.getAttribute('style') === '') el.removeAttribute('style'); }; // exactly as it was drawn
    for (const k of list.querySelectorAll(':scope > [data-igx-order]')) { k.style.removeProperty('order'); k.removeAttribute('data-igx-order'); bare(k); }
    if (list.hasAttribute('data-igx-pinflex')) { list.style.removeProperty('display'); list.style.removeProperty('flex-direction'); list.removeAttribute('data-igx-pinflex'); bare(list); }
    list.removeAttribute('data-igx-pinlist');
  }
  let recentPanel = null, panelList = null, panelRows = [], panelSignature = '';
  const listPadding = new WeakMap();
  const visibleBox = (el) => {
    if (!el?.isConnected) return false;
    for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden') return false; }
    return el.getBoundingClientRect().width > 0;
  };
  function restorePanelList() {
    if (!panelList) return;
    for (const r of panelRows) r.row?.removeAttribute('data-igx-docked');
    for (const row of panelList.querySelectorAll('[data-igx-docked]')) row.removeAttribute('data-igx-docked');
    const old = listPadding.get(panelList);
    if (old) { if (old.value) panelList.style.setProperty('padding-bottom', old.value, old.priority); else panelList.style.removeProperty('padding-bottom'); if (!old.hadStyle && !panelList.getAttribute('style')) panelList.removeAttribute('style'); listPadding.delete(panelList); }
    panelList.removeAttribute('data-igx-pinlist');
    panelList = null;
  }
  function closeRecentPanel() {
    restorePanelList();
    recentPanel?.remove(); recentPanel = null; panelRows = []; panelSignature = '';
  }
  function placeRecentPanel() {
    if (!recentPanel || !visibleBox(panelList) || (globalThis.IGCore && globalThis.IGCore.creationDialog())) { if (recentPanel) recentPanel.hidden = true; return; }
    const vv = globalThis.visualViewport, top = vv?.offsetTop || 0, bottom = top + (vv?.height || innerHeight);
    const box = panelList.getBoundingClientRect();
    let edge = bottom;
    for (const nav of document.querySelectorAll('[data-igt-nav]')) {
      const r = nav.getBoundingClientRect();
      if (visibleBox(nav) && r.width > innerWidth / 2 && r.height < (bottom - top) / 3 && r.top > top + (bottom - top) / 2 && r.top < edge) edge = r.top;
    }
    // Keep the search field and ordinary rows usable with the keyboard up. Two rows normally, one on a short viewport;
    // additional pins scroll inside this bounded section rather than squeezing links or pushing the controls away.
    const room = Math.max(0, edge - top);
    const height = Math.min(panelRows.length * 48, 96, Math.max(44, Math.floor(room / 3)));
    recentPanel.hidden = room < 88;
    for (const r of panelRows) if (r.row) r.row.toggleAttribute('data-igx-docked', !recentPanel.hidden);
    const s = getComputedStyle(document.body), first = panelRows[0]?.row, text = first ? getComputedStyle(first).color : s.color;
    let bg = s.backgroundColor;
    for (let p = panelList; p; p = p.parentElement) { const c = getComputedStyle(p).backgroundColor; if (c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') { bg = c; break; } }
    Object.assign(recentPanel.style, { left: Math.max(0, box.left) + 'px', width: Math.min(innerWidth, box.width) + 'px', top: (edge - height) + 'px', height: height + 'px', backgroundColor: bg, color: text });
    const old = listPadding.get(panelList);
    if (old) { const value = (old.pixels + (recentPanel.hidden ? 0 : height)) + 'px'; if (panelList.style.getPropertyValue('padding-bottom') !== value) panelList.style.setProperty('padding-bottom', value, 'important'); }
  }
  function order(list, rs) {
    const pinned = rs.filter((r) => r.pin).sort((a, b) => b.at - a.at);
    for (const r of rs) if (!r.pin) r.row?.removeAttribute('data-igx-docked');
    if (list.hasAttribute('data-igx-pinflex') || list.querySelector('[data-igx-order]')) unorder(list);
    if (!pinned.length || !visibleBox(list)) { if (panelList === list) closeRecentPanel(); return; }
    if (panelList && panelList !== list) closeRecentPanel();
    if (!document.getElementById('igt-recent-style')) {
      const st = document.createElement('style'); st.id = 'igt-recent-style';
      st.textContent = '[data-igx-docked]{display:none !important}' +
        '#igx-recent-pins{position:fixed;z-index:2;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;border-top:1px solid color-mix(in srgb,currentColor 20%,transparent);font:16px/1.3 -apple-system,system-ui,sans-serif}' +
        '#igx-recent-pins[hidden]{display:none !important}' +
        '#igx-recent-pins a{display:flex;align-items:center;box-sizing:border-box;min-height:48px;padding:8px 24px;color:inherit;text-decoration:none;overflow-wrap:anywhere}' +
        '#igx-recent-pins a:focus-visible{outline:2px solid currentColor;outline-offset:-3px}';
      (document.head || document.documentElement).appendChild(st);
    }
    if (!recentPanel) {
      recentPanel = document.createElement('section'); recentPanel.id = 'igx-recent-pins';
      recentPanel.setAttribute('aria-label', 'Recent searches');
      recentPanel.addEventListener('click', (e) => {
        const a = e.target.closest('a'); if (!a) return;
        const original = panelRows.find((r) => r.key === a.dataset.key)?.row?.querySelector('a[href]');
        if (original?.isConnected) { e.preventDefault(); original.click(); }
      });
      document.body.appendChild(recentPanel);
    }
    panelList = list; panelRows = pinned;
    if (!listPadding.has(list)) listPadding.set(list, { hadStyle: list.hasAttribute('style'), value: list.style.getPropertyValue('padding-bottom'), priority: list.style.getPropertyPriority('padding-bottom'), pixels: parseFloat(getComputedStyle(list).paddingBottom) || 0 });
    list.setAttribute('data-igx-pinlist', '');
    const signature = pinned.map((r) => [r.key, r.label, r.href].join('\t')).join('\n');
    if (signature !== panelSignature) {
      panelSignature = signature; const scroll = recentPanel.scrollTop;
      recentPanel.replaceChildren(...pinned.map((r) => { const a = document.createElement('a'); a.href = r.href; a.textContent = r.label; a.dataset.key = r.key; return a; }));
      recentPanel.scrollTop = scroll;
    }
    const set = new Set(pinned.map((r) => r.row));
    for (const row of list.querySelectorAll('[data-igx-docked]')) if (!set.has(row)) row.removeAttribute('data-igx-docked');
    for (const r of pinned) if (r.row && !r.row.hasAttribute('data-igx-docked')) r.row.setAttribute('data-igx-docked', '');
    placeRecentPanel();
  }
  addEventListener('scroll', placeRecentPanel, { capture: true, passive: true });
  addEventListener('resize', placeRecentPanel, { passive: true });
  globalThis.visualViewport?.addEventListener('resize', placeRecentPanel, { passive: true });
  globalThis.visualViewport?.addEventListener('scroll', placeRecentPanel, { passive: true });
  let addedRecent = null, addedSignature = '';
  function sourceRows(rows, st, now) {
    const headings = [...document.querySelectorAll('h1,h2,h3,h4,span,div')].filter((h) => h.children.length <= 1 && RECENT.test((h.textContent || '').trim()) && visibleBox(h));
    const heading = headings[0];
    const originalList = rows.find((r) => visibleBox(r.row.parentElement))?.row.parentElement;
    if (!heading || (globalThis.IGCore?.creationDialog())) { addedRecent?.remove(); addedRecent = null; addedSignature = ''; return []; }
    let list = originalList;
    if (!list) {
      // An empty Recent view still has its heading. Keep our rows separate from the site's React-owned list.
      list = heading.parentElement?.nextElementSibling;
      if (list?.id === 'igx-recent-added') list = list.nextElementSibling;
      if (!list || list.querySelector('input') || list.closest('header,nav')) list = heading.parentElement;
    }
    if (!list || !visibleBox(list)) return [];
    askFeed();
    const native = new Set(rows.map((r) => keyOf(r.row.querySelector('a[href]')?.href)?.key));
    const accounts = new Map();
    for (const [key, e] of Object.entries(st)) if (key.startsWith('u:') && (e.open || e.contentAt) && now - Math.max(e.open || 0, e.contentAt || 0) < DAY) accounts.set(key, { at: Math.max(e.open || 0, e.contentAt || 0), m: !!e.contentAt && now - e.contentAt < DAY });
    for (const [key, e] of feed) if (e.account && now - e.at < DAY && e.at <= now + 60000) accounts.set(key, { at: Math.max(e.at, accounts.get(key)?.at || 0), m: e.m || !!accounts.get(key)?.m });
    const extra = [...accounts].filter(([key]) => !native.has(key)).sort((a, b) => b[1].at - a[1].at);
    if (!extra.length) { addedRecent?.remove(); addedRecent = null; addedSignature = ''; return []; }
    if (!addedRecent || addedRecent.parentElement !== list.parentElement) {
      addedRecent?.remove(); addedRecent = document.createElement('div'); addedRecent.id = 'igx-recent-added';
      list.before(addedRecent); addedSignature = '';
    }
    const signature = extra.map(([key]) => key).join('\n');
    if (signature !== addedSignature) {
      addedSignature = signature;
      addedRecent.replaceChildren(...extra.map(([key]) => { const a = document.createElement('a'); a.href = '/' + key.slice(2) + '/'; a.dataset.key = key; a.textContent = key.slice(2); a.style.cssText = 'display:flex;align-items:center;box-sizing:border-box;min-height:48px;padding:8px 24px;color:inherit;text-decoration:none;overflow-wrap:anywhere'; return a; }));
    }
    return extra.map(([key, e]) => ({ key, at: e.at, pin: e.m || accountContent(key.slice(2)), row: [...addedRecent.children].find((r) => r.dataset.key === key), list, href: '/' + key.slice(2) + '/', label: key.slice(2) }));
  }
  function pinRecent() {
    if (!document.body || !F('ig.pinRecent')) return;
    const rows = recentRows();
    const lists = new Map();
    const now = Date.now(), st = pinStore.get();
    if (rows.length) {
      askFeed();
      let dirty = false;
      for (const r of rows) {
        const link = r.row.querySelector('a[href]') || r.x.closest('a[href]');
        const text = (r.row.innerText || r.row.textContent || '').trim();
        const k = (link && keyOf(link.href)) || { key: 't:' + fold(text).slice(0, 80), words: [text] };
        let e = st[k.key];
        if (!e) { e = st[k.key] = {}; dirty = true; }
        if (!e.seen) { e.seen = now; dirty = true; }
        const account = k.key.startsWith('u:');
        let at = Math.max(e.at || 0, e.contentAt || 0), m = account ? !!e.contentAt && now - e.contentAt < DAY : !!e.m && (!e.at || now - e.at < DAY);
        const words = k.words.concat(text.split('\n')[0] || []);
        for (const key of account ? [k.key] : words.map((w) => 'q:' + fold(w))) { const f = feed.get(key); if (f && f.at <= now + 60e3 && now - f.at < DAY) { if (f.at > at) at = f.at; if (f.m) m = true; } }
        if (!at) at = e.seen;
        if (!m) m = account ? accountContent(k.key.slice(2)) : flagged(text) || k.words.some(flagged);
        Object.assign(r, { key: k.key, at, pin: m && now - at < DAY, href: link?.href || location.href, label: k.key.startsWith('u:') ? k.key.slice(2) : (text.split('\n')[0] || k.words[0] || 'Search') });
        if (now - at >= DAY) roll(r);
        else if (r.row.hasAttribute('data-igx-rolled')) { r.row.removeAttribute('data-igx-rolled'); r.row.style.removeProperty('display'); rollTries.delete(k.key); }
        // gone by its own X in this pass, or hidden: not in the order
        const list = r.row.parentElement;
        if (!list || !r.row.isConnected || r.row.hasAttribute('data-igx-rolled')) continue;
        if (!lists.has(list)) lists.set(list, []);
        lists.get(list).push(r);
      }
      if (dirty) pinStore.put(st);
    }
    for (const r of sourceRows(rows, st, now)) { if (!lists.has(r.list)) lists.set(r.list, []); lists.get(r.list).push(r); }
    for (const [list, rs] of lists) if (list.isConnected) order(list, rs.filter((r) => r.list === list || r.row.parentElement === list));
    if (panelList && !lists.has(panelList)) closeRecentPanel();
  }
  let pr = 0;
  new MutationObserver(() => { if (!pr) pr = setTimeout(() => { pr = 0; pinRecent(); }, 60); }).observe(document, { childList: true, subtree: true });
  setInterval(pinRecent, 1000);

  // Links to the app that are clicked anyway go nowhere.
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (a && F('ig.appPrompts') && APPLINK.test(a.getAttribute('href') || '')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
});
