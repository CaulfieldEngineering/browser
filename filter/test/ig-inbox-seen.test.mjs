// The heart's dot clears once the Notifications page has been looked at, and comes back for a new notification
// (ig-tidy.js inboxSeen, ig-inbox-page.js). At phone width Instagram's web code opens the Notifications page from the
// heart and never tells the server the notifications were seen, so the dot stayed on an old one for weeks.
//   node filter/test/ig-inbox-seen.test.mjs          (ENGINE=webkit for the phone's engine)
// A stand-in Instagram at phone size: the server keeps an unseen count; each page load draws the dot from it; a fake
// module system in the page (window.require) offers Instagram's own seen request and badge record, as the real site
// does. A second shape has no reachable modules, so the filter sends the request itself with the page's token.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const engine = pw[process.env.ENGINE || 'chromium'];
const EXT = process.env.EXT; // a built laptop extension: its copies of the shared files are tested instead
const source = (f) => fs.readFileSync(path.join(EXT || shared, f), 'utf8');
let failed = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : x}`); if (!ok) failed++; };

const server = { unseen: 0, posts: [] };
const APP_ID = '1217981644879628';
// The page: Instagram's top bar heart with its dot, drawn from the badge record; the Notifications page lists items.
const page = (modules) => `<!doctype html><html><head><meta name="viewport" content="width=device-width">
<script type="application/json">{"require":[["PolarisConfig",[],{"X-IG-App-ID":"${APP_ID}"}]]}</script></head><body>
<div id="top"><a id="heart" href="/notifications/"><svg aria-label="Notifications" width="24" height="24"></svg><span id="dot" style="display:none;width:8px;height:8px;background:red;border-radius:4px"></span></a></div>
<main role="main" id="main"></main>
<nav role="navigation"><a href="/">Home</a><a href="/explore/">Search</a><a href="/direct/inbox/">Messages</a><a href="/someone/">Profile</a></nav>
<script>
  window.__badge = ${server.unseen};
  const draw = () => {
    document.getElementById('dot').style.display = window.__badge > 0 ? 'inline-block' : 'none';
    const onInbox = /^\\/notifications\\/?$/.test(location.pathname);
    document.getElementById('main').innerHTML = onInbox ? '<h1>Notifications</h1><div class="row">made_up_friend liked your photo. 3w</div>' : '<article><div>a post</div></article>';
  };
  window.__draw = draw; draw();
  addEventListener('popstate', draw);
  ${modules ? `
  const root = { getLinkedRecord(name, args) {
    if (name !== 'xdt_notification_badge' || !args || args.device_id !== 'DEVICE-1') return null;
    return { getLinkedRecord: (n) => n === 'badge_count' ? { setValue(v, f) { if (f === 'total_count') { window.__badge = v; draw(); } } } : null };
  } };
  const mods = {
    PolarisAPIPostInboxSeenData: { postInboxSeenData: () => fetch('/api/v1/news/inbox_seen/', { method: 'POST', headers: { 'X-Own-Module': '1' } }).then((r) => r.json()) },
    CometRelay: { commitLocalUpdate: (env, fn) => { if (env && env.id === 'env') fn({ getRoot: () => root }); } },
    PolarisRelayEnvironment: { default: { id: 'env' } },
    PolarisConfig: { getDeviceId: () => 'DEVICE-1' },
  };
  window.require = (n) => { if (!mods[n]) throw new Error('Requiring unknown module "' + n + '"'); return mods[n]; };` : ''}
</script></body></html>`;

const browser = await engine.launch();
async function run(modules) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: (process.env.ENGINE || 'chromium') !== 'firefox', hasTouch: true });
  await ctx.addCookies([{ name: 'csrftoken', value: 'TOKEN123', domain: 'www.instagram.com', path: '/' }]);
  await ctx.route('https://www.instagram.com/**', async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === '/api/v1/news/inbox_seen/') {
      if (r.request().method() !== 'POST') return r.fulfill({ status: 405, body: '' });
      server.posts.push({ headers: r.request().headers(), at: Date.now() });
      server.unseen = 0;
      return r.fulfill({ contentType: 'application/json', body: '{"status":"ok"}' });
    }
    return r.fulfill({ contentType: 'text/html', body: page(modules) });
  });
  await ctx.addInitScript({ content: `globalThis.__igInboxWaitMs = 300; globalThis.__notes = []; globalThis.IGFilterBridge = { stat(n) { globalThis.__notes.push(n); }, diag() {} };` });
  await ctx.addInitScript({ content: source('ig-inbox-page.js') });
  for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-tidy.js']) await ctx.addInitScript({ content: source(f) });
  return { ctx, p: await ctx.newPage() };
}
const dot = (p) => p.evaluate(() => getComputedStyle(document.getElementById('dot')).display !== 'none');
const spaTo = (p, to) => p.evaluate((to) => { history.pushState({}, '', to); window.__draw(); }, to);

// ---- with Instagram's own modules in the page (the real site's shape) ----
server.unseen = 2; server.posts = [];
let { ctx, p } = await run(true);
await p.goto('https://www.instagram.com/?variant=following');
await p.waitForTimeout(900);
check('the feed shows the dot for two unseen notifications', await dot(p));
check('the feed alone marks nothing as seen', server.posts.length === 0, JSON.stringify(server.posts.length));
await spaTo(p, '/notifications/');
await p.waitForTimeout(900);
check('opening Notifications sends one "seen", through Instagram\'s own module', server.posts.length === 1 && server.posts[0].headers['x-own-module'] === '1', JSON.stringify(server.posts.map((x) => x.headers)));
check('the server\'s unseen count is 0', server.unseen === 0);
check('the dot is cleared on the page at once', !(await dot(p)));
check('the filter notes it for the mini PC', (await p.evaluate(() => globalThis.__notes)).includes('note-inbox-seen'), JSON.stringify(await p.evaluate(() => globalThis.__notes)));
await p.waitForTimeout(1500);
check('staying on the page sends nothing more', server.posts.length === 1, String(server.posts.length));
await p.goBack(); await p.waitForTimeout(300);
check('Back on the feed: no dot', !(await dot(p)));
await p.reload(); await p.waitForTimeout(600);
check('a fresh load of the feed: still no dot', !(await dot(p)));
// a genuinely new notification
server.unseen = 1;
await p.reload(); await p.waitForTimeout(900);
check('a new notification shows the dot again', await dot(p));
check('and the feed does not clear it by itself', server.posts.length === 1 && server.unseen === 1, JSON.stringify({ n: server.posts.length, unseen: server.unseen }));
// passing through Notifications for less than a moment does not count
await spaTo(p, '/notifications/'); await p.waitForTimeout(120); await spaTo(p, '/?variant=following'); await p.waitForTimeout(700);
check('a pass through Notifications under the wait sends nothing', server.posts.length === 1 && server.unseen === 1, String(server.posts.length));
// a full load of the Notifications page (from a link or the app's own start)
await p.goto('https://www.instagram.com/notifications/'); await p.waitForTimeout(900);
check('a fresh load of Notifications sends "seen" once', server.posts.length === 2 && server.unseen === 0, String(server.posts.length));
// back and forth within a few seconds: once is enough; a later visit says so again
await spaTo(p, '/?variant=following'); await p.waitForTimeout(400);
check('then the feed has no dot', !(await dot(p)));
await spaTo(p, '/notifications/'); await p.waitForTimeout(700);
check('a second visit within five seconds sends nothing more', server.posts.length === 2, String(server.posts.length));
await spaTo(p, '/?variant=following'); await p.waitForTimeout(4600);
server.unseen = 3;
await spaTo(p, '/notifications/'); await p.waitForTimeout(800);
check('a later visit sends "seen" again', server.posts.length === 3 && server.unseen === 0, String(server.posts.length));
// /accounts/activity/ is the older address of the same page
await spaTo(p, '/?variant=following'); await p.waitForTimeout(5200); server.unseen = 1;
await spaTo(p, '/accounts/activity/'); await p.waitForTimeout(800);
check('the older address /accounts/activity/ counts too', server.posts.length === 4 && server.unseen === 0, String(server.posts.length));
check('no other page sent anything (a profile, a post, messages)', await (async () => {
  const before = server.posts.length;
  for (const to of ['/someone/', '/p/ABC123/', '/direct/inbox/']) { await spaTo(p, to); await p.waitForTimeout(500); }
  return server.posts.length === before;
})());
await ctx.close();

// ---- with no reachable modules: the filter sends the request itself, with the page's token ----
server.unseen = 2; server.posts = [];
({ ctx, p } = await run(false));
await p.goto('https://www.instagram.com/?variant=following'); await p.waitForTimeout(700);
check('(no modules) the feed shows the dot', await dot(p));
await spaTo(p, '/notifications/'); await p.waitForTimeout(1000);
const h = server.posts[0] && server.posts[0].headers;
check('(no modules) one "seen" is sent from the filter itself', server.posts.length === 1 && server.unseen === 0, String(server.posts.length));
check('(no modules) with the page\'s CSRF token, its app id and Instagram\'s request headers', !!h && h['x-csrftoken'] === 'TOKEN123' && h['x-ig-app-id'] === APP_ID && h['x-requested-with'] === 'XMLHttpRequest', JSON.stringify(h));
check('(no modules) noted as sent directly', (await p.evaluate(() => globalThis.__notes)).some((n) => n.startsWith('note-inbox-seen-direct')), JSON.stringify(await p.evaluate(() => globalThis.__notes)));
await p.reload(); await p.waitForTimeout(300);
await p.goto('https://www.instagram.com/?variant=following'); await p.waitForTimeout(600);
check('(no modules) the next load of the feed has no dot', !(await dot(p)));
await ctx.close();

await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
