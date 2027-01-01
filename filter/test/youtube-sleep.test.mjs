// The YouTube app's sleep timer, the page's side (ios/YouTube/yt-sleep.js and yt-leave.js), with a playing video and a
// clock the test moves (ENGINE=webkit for WebKit). The app's side is stood in for by `webkit.messageHandlers`.
//   node filter/test/youtube-sleep.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright'), ENGINE = process.env.ENGINE || 'chromium', kind = ENGINE === 'chromium' ? 'webm' : 'mp4';
const here = path.dirname(fileURLToPath(import.meta.url)), app = (f) => fs.readFileSync(path.join(here, '..', '..', 'ios', 'YouTube', f), 'utf8');
const scripts = app('yt-leave.js') + '\n' + app('yt-sleep.js');
const clip = fs.readFileSync(path.join(here, '..', '..', 'ios', 'YouTubeUITests', 'Fixtures', 'clip.' + kind));
let bad = 0;
const check = (name, ok, got) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(got)}`); if (!ok) bad++; };

const browser = await pw[ENGINE].launch(ENGINE === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : {});
const HOUR = 3600e3;
// (WebKit asks for parts of a video.)
const send = (r) => {
  const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || '');
  if (!m) return r.fulfill({ contentType: 'video/' + kind, headers: { 'Accept-Ranges': 'bytes' }, body: clip });
  const from = +m[1], to = m[2] ? Math.min(+m[2], clip.length - 1) : clip.length - 1;
  return r.fulfill({ status: 206, contentType: 'video/' + kind, headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${clip.length}` }, body: clip.subarray(from, to + 1) });
};
async function page(state = null, app = 'answers') {
  const p = await browser.newPage();
  await p.route('**/*', (r) => (r.request().url().includes('/clip') ? send(r) : r.fulfill({ contentType: 'text/html', body: `<meta charset=utf-8>
    <div class="player-controls-top" style="display:flex;justify-content:flex-end;background:#222"><div><button class="icon-button player-settings-icon">gear</button></div></div>
    <video class="html5-main-video" src="/clip" loop width=300 height=150></video><p id=p>text</p>
    <script>window.pauses = 0; const v = document.querySelector('video'); v.addEventListener('pause', () => pauses++);</script>` })));
  await p.addInitScript({ content: `window.sent = []; window.webkit = { messageHandlers: { ytp: { postMessage() {} }, yts: { postMessage(m) { sent.push(m.sleep);
    if (m.sleep === 'due' && ${app === 'answers'}) setTimeout(() => window.__ytSleep.stop(), 600); return Promise.resolve(m.sleep === 'state' ? ${JSON.stringify(state)} : true); } } } };` });
  await p.addInitScript({ content: scripts });
  await p.goto('https://m.youtube.com/watch?v=x');
  await p.evaluate(() => document.querySelector('video').play().catch(() => {}));
  await p.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
  return p;
}
const paused = (p) => p.evaluate(() => document.querySelector('video').paused);
const set = (p, ms, video = false) => p.evaluate(([ms, video]) => window.__ytSleep.set(video ? { video } : ms ? { end: Date.now() + (window.__ytSleepShift || 0) + ms } : {}), [ms, video]);
const shift = (p, ms) => p.evaluate((ms) => { window.__ytSleepShift = ms; }, ms);

{ // three hours, by the clock
  const p = await page();
  await set(p, 3 * HOUR);
  const moon = () => p.evaluate(() => document.getElementById('yts-moon')?.textContent);
  await p.waitForTimeout(300);
  check('the moon stands beside the gear, with the time left', await moon() === '3h' && await p.evaluate(() => document.getElementById('yts-moon').nextElementSibling.querySelector('.player-settings-icon') !== null), await moon());
  await shift(p, HOUR + 60e3); await p.waitForTimeout(1300);
  check('after an hour and a minute', await moon() === '1h 59m', await moon());
  await shift(p, 3 * HOUR - 20e3); await p.waitForTimeout(1500);
  check('it plays until the three hours are up', !(await paused(p)) && await moon() === '1m', await moon());
  // The phone slept through the end and wakes ten minutes late, with the page's timers held: the playing video is the clock.
  await shift(p, 3 * HOUR + 600e3); await p.waitForTimeout(2200);
  const sent = await p.evaluate(() => sent);
  check('woken late it stops at once', await paused(p) && sent.filter((s) => s === 'due').length === 1 && sent.includes('stopped'), sent);
  // Nothing starts it again: the page's own play, our play after a pause, the app in front again.
  await p.evaluate(() => { window.pauses = 0; document.querySelector('video').play().catch(() => {}); });
  await p.waitForTimeout(600);
  check('the page\'s own play is paused', await paused(p));
  const ours = await p.evaluate(() => [window.__ytLeave.resume(false), window.__ytLeave.resume(true)]);
  await p.evaluate(() => window.__ytLeave.back()); await p.waitForTimeout(600);
  check('what plays a video again as the app is left does not', ours.join() === 'asleep,asleep' && await paused(p), ours);
  // A new video YouTube puts in by itself.
  await p.evaluate(() => { const v = document.querySelector('video'); v.src = '/clip?2'; v.play().catch(() => {}); }); await p.waitForTimeout(900);
  check('the next video does not start', await paused(p));
  await p.evaluate(() => document.getElementById('p').addEventListener('click', () => document.querySelector('video').play()));
  await p.click('#p'); await p.waitForTimeout(600);
  check('a tap plays it', !(await paused(p)) && await p.evaluate(() => sent.includes('awake')));
  await p.evaluate(() => window.__ytSleep.stop()); await p.waitForTimeout(6500);
  await p.evaluate(() => document.querySelector('video').play().catch(() => {})); await p.waitForTimeout(600); // (run as a user's act)
  check('so does the lock screen\'s play, some seconds later', !(await paused(p)));
  await p.close();
}
{ // the small window's own play button: no user's act reaches the page
  const p = await page();
  await p.evaluate(() => { const v = document.querySelector('video'); Object.defineProperty(v, 'webkitPresentationMode', { get: () => 'picture-in-picture' }); window.__ytSleep.set({ video: true }); window.__ytSleep.stop(); });
  const play = () => p.evaluate(() => { window.__ytSleep.ours(); document.querySelector('video').play().catch(() => {}); });
  await play(); await p.waitForTimeout(500);
  check('in the small window, at once after the stop: no', await paused(p));
  await p.waitForTimeout(2000); await play(); await p.waitForTimeout(500);
  check('its play button, later: yes', !(await paused(p)));
  await p.close();
}
{ // ends in the background of everything: no timer of the page runs, only the video's own steps
  const p = await page();
  await p.evaluate(() => { for (let i = 1; i < 9999; i++) clearInterval(i); });
  await set(p, HOUR); await shift(p, HOUR + 1000); await p.waitForTimeout(1800);
  check('with no page timer at all', await paused(p));
  await p.close();
}
{ // the app does not answer
  const p = await page(null, 'silent');
  await set(p, 1000); await p.waitForTimeout(3000);
  check('it waits for the app to fade', !(await paused(p)));
  await p.waitForTimeout(8500);
  check('and stops by itself should the app not answer', await paused(p));
  await p.close();
}
{ // the end of the video (the page alone, the app silent: the last moment it may stop)
  const p = await page(null, 'silent');
  await set(p, 0, true);
  await p.evaluate(() => { const v = document.querySelector('video'); v.loop = false; window.ended = 0; v.addEventListener('ended', () => window.ended++); v.currentTime = Math.max(0, v.duration - 8.5); });
  await p.waitForTimeout(900);
  check('End of this video: not before', !(await paused(p)) && await p.evaluate(() => document.getElementById('yts-moon').textContent) === 'End');
  await p.waitForFunction(() => document.querySelector('video').paused, null, { timeout: 30000 }).catch(() => {});
  const r = await p.evaluate(() => { const v = document.querySelector('video'); return [v.paused, window.ended, v.duration - v.currentTime]; });
  check('and just before its end, so no next video', r[0] && r[1] === 0 && r[2] < 1, r);
  await p.close();
}
{ // changed, off, over
  const p = await page();
  await set(p, 2000); await set(p, HOUR); await p.waitForTimeout(3000);
  check('changed: the first end is gone', !(await paused(p)));
  await set(p, 1500); await set(p, 0); await p.waitForTimeout(3000);
  check('off', !(await paused(p)) && await p.evaluate(() => document.getElementById('yts-moon').textContent) === '');
  await set(p, 1500); await p.evaluate(() => document.querySelector('video').pause()); await p.waitForTimeout(2200);
  await p.evaluate(() => document.querySelector('video').play()); await p.waitForTimeout(1200);
  check('its time went by while paused: that timer is over, and the video plays', !(await paused(p)) && await p.evaluate(() => sent.includes('over')));
  await p.click('#yts-moon');
  check('a tap on the moon opens the list', await p.evaluate(() => sent.includes('open')));
  await p.close();
}
{ // a page loaded anew
  const p = await page({ end: Date.now() + 90e3, video: false }); await p.waitForTimeout(400);
  check('a page loaded anew goes on with the timer', await p.evaluate(() => window.__ytSleep.on));
  await p.close();
}
{ // YouTube's question
  const p = await page();
  await set(p, 3 * HOUR);
  const keys = await p.evaluate(async () => { let n = 0; document.addEventListener('keyup', () => n++); window.__ytSleepShift = 0; await new Promise((r) => setTimeout(r, 1500)); return n; });
  check('someone is there, told once a minute and not more', keys <= 1, keys);
  await p.evaluate(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.innerHTML = 'Video paused. Continue watching? <button>No</button><button id=yes>Yes</button>'; d.querySelector('#yes').onclick = () => { window.yes = 1; d.remove(); }; document.body.append(d); window.__ytSleep.ours(); document.querySelector('video').pause(); }); // (no user's act)
  await p.waitForTimeout(1200);
  check('its question is answered and the video goes on', !(await paused(p)) && await p.evaluate(() => window.yes === 1));
  await p.evaluate(() => { window.__ytSleep.ours(); document.querySelector('video').pause(); }); await p.waitForTimeout(2200);
  check('a pause without the question stays a pause', await paused(p));
  await p.close();
}
await browser.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
