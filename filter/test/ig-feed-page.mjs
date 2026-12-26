// The home feed's page the Instagram app's own tests use: Instagram's list and post markup, ported from its page code (see
// ig-fold.test.mjs), and a stand-in for the app's judge. `reads` is not from its code: it is what the phone's log showed (2026-12-26).
export const CDN = 'https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15';

export const PATTERNS = {
  none: '() => false', half: '(i) => i % 2 === 1', most: '(i) => i % 10 !== 4', all: '() => true',
  run5: '(i) => i % 9 >= 4', run20: '(i) => i % 24 >= 4', run50: '(i) => i % 54 >= 4', top20: '(i) => i < 20',
};
export const feed = ({ pattern, total, wait, loads = 1e9, noList = false, reads = true }) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0}main{display:block}.root{display:flex;flex-direction:column;height:100%}.top{height:40px;box-sizing:border-box;padding:4px 16px;display:flex;align-items:center}.strip{display:flex;align-items:center;width:100%}.ava{margin-right:12px}.ava img{display:block;border-radius:50%}.who{flex-grow:1}.media{position:relative}.over{position:absolute;top:0;left:0;width:100%;z-index:1;padding:12px;box-sizing:border-box}.over a{color:#fff}.when{height:18px}</style></head><body>
<header style="position:sticky;top:0;height:44px;background:#fff;z-index:2">Following</header><div style="height:100px">stories</div><main role="main"><div id="vroot"><div id="vlist"></div></div><div id="spin" style="height:48px">Loading</div></main>
<div id="other" style="display:none;height:900px">a post</div>
<script>
  const TOTAL = ${total}, EST = 800, OVER = 3, bad = ${PATTERNS[pattern]};
  let items = 12, fetching = false; window.asked = 0;
  const sizes = new Map(), getSize = (i) => sizes.has(i) ? sizes.get(i) : EST;
  const dist = (a, b) => { let e = 0; for (let r = a; r < b; r++) e += getSize(r); return e; };
  const getIndex = (t, n) => { let e = 0; for (let r = 0; r < n; r++) if ((e += getSize(r)) > t) return r; return n; };
  const getLastIndex = (t, n) => { let e = 0; for (let r = 0; r < n; r++) if ((e += getSize(r)) > t) { if (r + 1 < n && getSize(r + 1) === 0) continue; return r; } return n; };
  const zeros = (a, b) => { let e = 0; for (let r = a; r < b; r++) if (getSize(r) === 0) e++; return e; };
  const root = document.getElementById('vroot'), list = document.getElementById('vlist'), kids = new Map();
  const list$ = { props: { get itemCount() { return items; }, renderer() {} }, state: { renderStart: 0, renderEnd: 2, visibleStart: 0, visibleEnd: 0 }, forceUpdate() { render(); },
    componentDidUpdate(was) { if (was.itemCount !== items) look().then((s) => { if (s <= 1) next(s); }); } };
  const feed$ = { props: { get hasNextPage() { return items < TOTAL; }, get isFetching() { return fetching; } } };
  const make = (i) => { const w = document.createElement('div'), a = document.createElement('article'); w.appendChild(a); a.dataset.i = i; const k = bad(i) ? 'flag' : 'plain'; a.className = k;
    ${noList ? '' : `a.__reactFiber$test = { stateNode: a, return: { stateNode: null, return: { stateNode: list$, return: { stateNode: feed$, return: null } } } };`}
    const strip = '<div class="strip"><div class="ava"><div role="button"><img alt="acct' + i + '&apos;s profile picture" src="${CDN}/plain-ava' + i + '.jpg" width="32" height="32"></div></div><div class="who"><div><a role="link" href="/acct' + i + '/">acct' + i + '</a></div></div><div><div class="more" role="button"><svg aria-label="More options" width="24" height="24"></svg></div></div></div>', over = i % 5 === 3;
    a.innerHTML = '<div class="root">' + (over ? '' : '<div class="top">' + strip + '</div>') + '<div class="media">' + (over ? '<div class="over">' + strip + '</div>' : '') + '<img class="pic" src="${CDN}/' + k + '-vf' + i + '.jpg" style="width:390px;height:' + (420 + (i % 4) * 40 + (over ? 40 : 0)) + 'px;display:block"></div><div class="details"><div style="height:30px"><a href="/acct' + i + '/">acct' + i + '</a> post ' + i + '</div><div class="when"><a href="/acct' + i + '/p/VFEED' + i + 'x/"><span><time datetime="' + new Date(Date.now() - 3 * 3600e3).toISOString() + '">3 hours ago</time></span></a></div></div></div>'; return w; };
  const measures = []; let framed = false;
  const flush = () => { framed = false; let f; while ((f = measures.shift())) f(); };
  const measure = (f) => { measures.push(f); if (!framed) { framed = true; requestAnimationFrame(flush); } };
  let away = false; // the feed is gone from the page (a post is open): its list is too, and draws nothing
  function render() {
    if (away) return;
    const s = list$.state, end = Math.min(s.renderEnd, items);
    for (const [i, el] of kids) if (i < s.renderStart || i >= end) { el.remove(); kids.delete(i); }
    for (let i = s.renderStart; i < end; i++) if (!kids.has(i)) { const next = [...kids.keys()].filter((k) => k > i).sort((a, b) => a - b)[0]; const el = make(i); list.insertBefore(el, next === undefined ? null : kids.get(next)); kids.set(i, el); }
    list.style.cssText = 'display:flex;flex-direction:column;position:relative;padding-top:' + dist(0, s.renderStart) + 'px;padding-bottom:' + dist(s.renderEnd, items) + 'px';
    ${reads ? 'list.getBoundingClientRect(); // a post reads its own size as it is put in, so the page is laid out before the filter has folded it' : ''}
    document.getElementById('spin').textContent = items < TOTAL || fetching ? 'Loading' : "You're all caught up";
    measure(() => { for (let l = 0; l < list.children.length; l++) { const c = list.children[l], e = c.getBoundingClientRect(), n = c.nextElementSibling;
      const u = e.height === 0 ? 0 : n ? n.getBoundingClientRect().top - e.top : list.getBoundingClientRect().bottom - parseFloat(list.style.paddingBottom) - e.top; if (getSize(s.renderStart + l) !== u) sizes.set(s.renderStart + l, u); } });
  }
  const look = () => new Promise((ok) => measure(() => { const start = Math.max(0, -root.getBoundingClientRect().top), size = innerHeight, all = root.scrollHeight;
    Promise.resolve().then(() => { if (away) return; const l = getIndex(start, items), s = getLastIndex(start + size, items) + 1, o = list$.state;
      const ns = { renderEnd: s + OVER + zeros(s, items), renderStart: Math.max(0, l - OVER - zeros(0, l)), visibleEnd: s, visibleStart: l };
      if (['renderEnd', 'renderStart', 'visibleEnd', 'visibleStart'].some((k) => ns[k] !== o[k])) { list$.state = ns; render(); }
      ok((all - start) / size - 1); }); }));
  let last = 0, late = 0;
  const next = (screens) => { const go = () => { late = 0; last = Date.now(); if (items < TOTAL && !fetching && next.at <= 10) { fetching = true; window.asked++; setTimeout(() => { fetching = false; const had = items; if (window.asked <= ${loads}) items = Math.min(TOTAL, items + 12); render(); look().then((s) => { if (items !== had && s <= 1) next(s); }); }, ${wait}); render(); } };
    next.at = screens; if (!late) late = setTimeout(go, Math.max(0, 250 - (Date.now() - last))); };
  addEventListener('scroll', () => { if (!away) look().then(next); }, { capture: true, passive: true });
  // a post opened over the feed's place and Back, as Instagram does it: the feed goes and is drawn again from the sizes kept
  let kept = 0;
  window.openPost = () => { kept = scrollY; away = true; for (const [i, el] of kids) { el.remove(); kids.delete(i); } root.style.display = 'none'; document.getElementById('other').style.display = 'block'; history.pushState({}, '', '/p/ABCDE1/'); scrollTo(0, 0); };
  addEventListener('popstate', () => { away = false; root.style.display = ''; document.getElementById('other').style.display = 'none'; render(); scrollTo(0, kept); });
  window.feedState = () => ({ items, fetching, asked: window.asked, start: list$.state.renderStart, end: list$.state.renderEnd });
  render(); requestAnimationFrame(look);
</script></body></html>`;

export const bridge = `globalThis.IGFilterBridge = { stat() {}, diag(k, n) { if (k === 'rows') globalThis.__told = n; }, report() {}, byHand: async () => [], seenOn: async () => localStorage.getItem('test-off') !== '1',
  classifyUrl: (u) => new Promise((r) => setTimeout(() => r(/flag/.test(u) ? { Sexy: 0.8, Neutral: 0.2, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.1 } : { Neutral: 0.97, Sexy: 0.01, Porn: 0, Hentai: 0, Drawing: 0.02, Revealing: 0.02 }), 40)),
  classifyData: async () => ({ Neutral: 0.99, Sexy: 0, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.01 }) };`;
