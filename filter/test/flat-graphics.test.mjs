// The flat-graphic check in classifier.js (2026-12-15, the false-positive check): a logo, icon or lettering that only
// nsfwjs's explicit class flags, that the second judge leans to calling no person, that nsfwjs does not call a drawing
// and whose judged middle is made of a few flat colours (a mostly grey one of four tones or fewer), is shown. Run on
// numbers only, measured by the real judges and flatness() on real pictures:
//   - the logos found hidden on ordinary pages pass it;
//   - no known-bad picture passes it with its real scores;
//   - and the harder check: with the judges at their worst (explicit 0.5, nothing suggestive, revealing or drawn, the
//     second judge sure there is no person), the flatness alone keeps out every known-bad photograph, and the flatness
//     with nsfwjs's own drawing score keeps out every known-bad drawing.
import fs from 'node:fs';
import vm from 'node:vm';
const src = fs.readFileSync(new URL('../shared/classifier.js', import.meta.url), 'utf8');
const window = { IGClip: {} };
vm.runInNewContext(src, { window, globalThis: window, performance, console, document: {} });
const { flatGraphic, onlyExplicit, GRAY } = window.IGClassifier;
const load = (n) => JSON.parse(fs.readFileSync(new URL(`fixtures/pictures/${n}.json`, import.meta.url), 'utf8')).pictures;
const m = (s) => ({ flat: s.Flat, flat4: s.Flat4, grey: s.Grey });
let failed = 0;
const check = (name, ok, d = '') => { console.log(`${ok ? 'ok' : 'FAIL'} ${name}${d ? `: ${d}` : ''}`); if (!ok) failed++; };
const flats = load('fine').filter((p) => p.id.startsWith('flat-'));
check('flat fixtures present', flats.length >= 10, String(flats.length));
for (const p of flats) check(`logo ${p.id} passes (it was hidden: ${p.before.Porn} explicit)`, onlyExplicit(p.before) && flatGraphic(p.before, p.scores.Scene, m(p.scores)), JSON.stringify(m(p.scores)));
const bad = load('bad').filter((p) => p.scores.Flat != null);
check('known-bad pictures with flatness measured', bad.length >= 30, String(bad.length));
const drawn = (p) => /draw|sketch|pinup/.test(p.id);
for (const p of bad) {
  const s = p.scores, worst = { Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: drawn(p) ? s.Drawing : 0 }, scene = Math.max(s.Scene, GRAY.flatScene);
  check(`bad ${p.id}: never passes with its own scores`, !flatGraphic(s, s.Scene, m(s)));
  check(`bad ${p.id}: kept out by ${drawn(p) ? 'its flatness and drawing score' : 'its flatness alone'} even with the judges at their worst`, !flatGraphic(worst, scene, m(s)), JSON.stringify(m(s)));
}
const logo = { flat: 0.98, flat4: 0.95, grey: 0.5 };
check('a flat picture with a person never passes', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0 }, 0.4, logo));
check('a picture the second judge is unsure about never passes', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0 }, 0.65, logo));
check('a photograph never passes', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0 }, 0.85, { flat: 0.6, flat4: 0.4, grey: 0.1 }));
check('a black-and-white photograph (8 greys cover 95%, 4 cover 80%) never passes', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0 }, 0.85, { flat: 0.95, flat4: 0.8, grey: 1 }));
check('a revealing score keeps it out', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0.3, Drawing: 0 }, 0.85, logo));
check('a drawing keeps it out', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0.2 }, 0.85, logo));
check('no measure (too small, or failed) keeps it out', !flatGraphic({ Porn: 0.5, Sexy: 0, Hentai: 0, Revealing: 0, Drawing: 0 }, 0.85, null));
console.log(`${failed} failed`);
process.exitCode = failed ? 1 : 0;
