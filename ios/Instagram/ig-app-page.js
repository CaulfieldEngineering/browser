// The Instagram app's part in the page's own world. Two things, both about the home feed's own list (Instagram's
// PolarisIGVirtualList in its PolarisGenericVirtualFeed, found from a post in the page by what they are given):
//
// 1. A limit on asking Instagram for more posts. Its feed asks whenever the window scrolls with a few screens or less left.
//    Scrolling by a person goes through as it is. Every other scroll event on the feed (a post folded, the place put
//    right, ig-app.js asking) can cause a request too, so each one that could is counted here, in one place, before
//    Instagram hears it, and stopped when the limit says so:
//      - EACH_REST ms at least between two, three times as long after one that brought nothing;
//      - ALONE at most until the person scrolls again, VISIT at most for the life of the page (the person's own scrolls are outside it);
//      - after FRUITLESS that brought nothing, none until the person scrolls again.
//    What is counted is the asking, whether or not posts came, so a failing network is under the same limit.
// 2. What ig-app.js asks with the event "igapp-list": "measure" has the list draw again (it then measures its posts) and
//    look at what is on screen, without asking for more; "more" asks for more, within the limit. The answer is on the root
//    element, data-igapp-list: "posts, rendered to, more to come, loading, limit reached". No list: no attribute.
(() => {
  const w = window;
  if (w.__igAppPage || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  w.__igAppPage = true;
  const EACH_REST = 1500, ALONE = 8, VISIT = 40, FRUITLESS = 3, FLICK_MS = 5000;
  const root = () => document.documentElement;
  let alone = 0, visit = 0, none = 0, askedAt = 0, had = -1, handAt = 0, rollAt = 0, touching = false, startY = 0, asking = false;

  function find() {
    const post = document.querySelector('main article') || document.querySelector('article');
    const key = post && Object.keys(post).find((k) => k.startsWith('__reactFiber$'));
    let list = null;
    for (let f = key && post[key], n = 0; f && n < 200; f = f.return, n++) {
      const c = f.stateNode;
      if (!c || c.nodeType || !c.props) continue;
      if (!list) { if (typeof c.props.itemCount === 'number' && typeof c.props.renderer === 'function' && typeof c.forceUpdate === 'function' && typeof c.componentDidUpdate === 'function' && c.state) list = c; }
      else if (typeof c.props.hasNextPage === 'boolean') return { list, feed: c };
    }
    return null;
  }
  const home = () => location.pathname === '/';
  const screensLeft = () => (root().scrollHeight - scrollY - innerHeight) / innerHeight;
  const over = () => alone >= ALONE || visit >= VISIT || none >= FRUITLESS;
  /** May something that can make the feed ask for posts happen now? A yes is counted. */
  function may(x) {
    if (x.feed.props.isFetching || over()) return false;
    const now = Date.now(), count = x.list.props.itemCount;
    const brought = count > had;
    if (askedAt && now - askedAt < EACH_REST * (brought ? 1 : 3 ** (none + 1))) return false;
    if (askedAt) none = brought ? 0 : none + 1;
    if (over()) return false;
    askedAt = now; had = count; alone++; visit++;
    return true;
  }
  /** Would Instagram's feed ask for more on a scroll here? Its own distances, with half a screen to spare. */
  const canLoad = (x) => { const p = x.feed.props; return p.hasNextPage && screensLeft() <= Math.max(+p.nextPageThreshold || 0, p.prefetchNextPageThreshold === undefined ? 10 : +p.prefetchNextPageThreshold) + 0.5; };
  /** The list looks at what is on screen, as it does when its posts change: more of those it has are drawn. With a screen
   *  or less left that can ask for more, so then it is counted. */
  function range(x) {
    if (x.list.state.renderEnd >= x.list.props.itemCount && x.feed.props.hasNextPage) return; // all it has is drawn already
    if (x.feed.props.hasNextPage && screensLeft() <= 1.3 && !may(x)) return;
    x.list.componentDidUpdate(Object.assign({}, x.list.props, { itemCount: -1 }));
  }

  // Instagram changes the address itself: ig-stories.js hears it at once, before the new page is drawn.
  const said = () => document.dispatchEvent(new Event('igapp-address'));
  for (const name of ['pushState', 'replaceState']) { const was = history[name]; history[name] = function () { const r = was.apply(this, arguments); try { said(); } catch {} return r; }; }

  // The person's own scrolling: a wheel, or a finger moved, and the rolling on after it.
  const hand = () => { handAt = rollAt = Date.now(); alone = 0; none = 0; };
  addEventListener('wheel', (e) => { if (e.isTrusted) hand(); }, { capture: true, passive: true });
  addEventListener('touchstart', (e) => { if (e.isTrusted) { touching = true; startY = e.touches[0].clientY; } }, { capture: true, passive: true });
  addEventListener('touchmove', (e) => { if (e.isTrusted && (handAt > rollAt || Math.abs(e.touches[0].clientY - startY) > 10)) hand(); }, { capture: true, passive: true });
  for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, (e) => { if (e.isTrusted) touching = e.touches.length > 0; }, { capture: true, passive: true });
  // First of the window's scroll listeners: this script runs before Instagram's.
  addEventListener('scroll', (e) => {
    if (!home() || (e.target !== document && e.target !== w)) return;
    if (root().hasAttribute('data-igapp-regular')) { e.stopImmediatePropagation(); return; } // only the row of stories is there: its feed asks for nothing
    const now = Date.now();
    if (e.isTrusted && now - handAt < FLICK_MS && (now - rollAt < 200 || now - handAt < 400)) { rollAt = now; return; }
    if (asking) return; // counted already
    try {
      const x = find();
      if (!x || !canLoad(x) || may(x)) return;
      e.stopImmediatePropagation();
      range(x);
    } catch {}
  }, { capture: true, passive: true });

  document.addEventListener('igapp-list', (e) => {
    try {
      const x = root().hasAttribute('data-igapp-regular') ? null : find();
      if (!x) { root().removeAttribute('data-igapp-list'); return; }
      if (e.detail === 'measure') { x.list.forceUpdate(); requestAnimationFrame(() => requestAnimationFrame(() => { try { if (home()) range(x); } catch {} })); }
      if (e.detail === 'more' && x.feed.props.hasNextPage && may(x)) { asking = true; try { dispatchEvent(new Event('scroll')); } finally { asking = false; } }
      root().setAttribute('data-igapp-list', [x.list.props.itemCount, Math.min(x.list.state.renderEnd, x.list.props.itemCount), +x.feed.props.hasNextPage, +!!x.feed.props.isFetching, +over()].join());
    } catch { root().removeAttribute('data-igapp-list'); }
  });
})();
