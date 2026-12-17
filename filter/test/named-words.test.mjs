// The named words, in the shared rule code every place runs (the iPhone apps and the laptop), and the wider YouTube
// vocabulary.
//   node filter/test/named-words.test.mjs
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const shared = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'shared');
let failed = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : x}`); if (!ok) failed++; };
const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['filter-config.js', 'rules.js', 'youtube-filter.js']) vm.runInContext(fs.readFileSync(path.join(shared, f), 'utf8'), ctx, { filename: f });
const R = ctx.IGFilterRules, Y = ctx.YouTubeRules, T = Y.compile(Y.DEFAULTS.terms);
const post = (s) => R.first('text', s), name = (s) => R.namedWord(String(s).replace(/[._]+/g, ' ')), yt = (s) => Y.sexualText(s, T);

const GONE = ['latex model', '#LATEX', '#latexmodel', 'latexfashion', 'my Latex outfit', 'LATEX tutorial', 'laTeX', 'goddess', 'goddessxyz', '#goddess', 'Greek goddess Athena: a mythology lecture',
  'JOI', '#joi', 'joi_anna', 'femdom', 'femdomqueen', 'Domme life', 'mistress', 'mistress.anna', 'the headmistress'];
const SHOWN = ['LaTeX tutorial', 'learn LaTeX in 30 minutes', 'LaTeX vs Word for your thesis', 'Joie de vivre', 'Joint venture explained', 'enjoin the parties', 'new fuzz pedal on the bench', 'dome tweeter', 'mister softee'];
for (const s of GONE) { check(`a post or caption is removed: ${s}`, !!post(s)); check(`an account name or bio is flagged: ${s}`, name(s)); check(`YouTube removes: ${s}`, !!yt(s)); }
for (const s of SHOWN) { check(`a post or caption is shown: ${s}`, !post(s), String(post(s))); check(`an account name or bio is not flagged: ${s}`, !name(s)); check(`YouTube shows: ${s}`, !yt(s), String(yt(s))); }

// YouTube: two result shapes (title, channel, snippet as a tile's text), the wider vocabulary, and what stays.
const YT_GONE = ['The Rubber Doll Photoshoot Behind The Scenes 3 Latexshooter 12K views', 'The Rubber Doll Photoshoot Behind The Scenes 3', 'Some shoot behind the scenes Latexshooter 3 weeks ago',
  'GAS MASK and LATEX concise gear review of full-face respirator #gasmask #cyberpunk #cyber Example Channel', 'Gear talk Example Channel SHINY WORLD SESSIONS Looking to support this shiny channel?',
  'How to make a latex dress: SFX tutorial', 'Latex gloves review', 'rubberist meetup', 'rubberdoll transformation', 'PVC catsuit try on', 'gimp suit unboxing', 'total rubber enclosure', 'dominatrix explains', 'fetishwear haul'];
const YT_SHOWN = ['3M 6200 respirator review: fit test and filters', 'Rubber band gun build', 'Restoring a vintage doll', 'Doll house toys for kids', 'Glossy car paint correction: shiny finish in one step',
  'GIMP tutorial: remove a background', 'Full enclosure for the Ender 3', 'Shiny Charizard hunt', 'PVC pipe shelf', 'Overleaf and LaTeX: tables', 'Joist hangers', 'ASMR tapping and scratching for sleep'];
for (const s of YT_GONE) check(`YouTube removes: ${s}`, !!yt(s));
for (const s of YT_SHOWN) check(`YouTube shows: ${s}`, !yt(s), String(yt(s)));
// Taunting and tease-genre phrases and money-domination words (nightly web review, 2026-12-17): flagged in names, bios and captions.
const TEASE_GONE = ['Miss X: what youll never have', "what you'll never have", 'tease and denial club', 'Tease & Denial', 'findom queen', 'cuckold stories', 'gooner hub', 'gooning'];
const TEASE_SHOWN = ['Shakespeare: the tempest', 'we will never have this again, sad song', 'denial of service attack explained', 'rooster crowing at dawn', 'what you will need to bring'];
for (const s of TEASE_GONE) check(`an account name, bio or caption is flagged: ${s}`, !!R.account(s) && !!post(s));
for (const s of TEASE_SHOWN) check(`an account name, bio or caption is not flagged: ${s}`, !R.account(s) && !post(s));
// The widened theme (Joe, 2026-12-17: "'chastity', 'femdom', 'domme' etc are big big themes"): hits everywhere the
// named words go, and the ordinary words that stay.
const THEME_GONE = ['chastity', '#chastitycage', 'Chastity cage review', 'keyholder wanted', 'findomme', 'pay pig', 'paypig', 'money_slave', 'cuckold', 'cuck stories', 'hotwife life', 'hot.wife',
  'sissification', 'forced fem', 'forcedfem', 'pegging', 'strapon', 'foot worship', 'footworship', 'feet pics', 'foot fetish', 'tease and denial', 'Tease & Denial', '#teaseanddenial', 'orgasm denial',
  'ruined orgasm', 'edging challenge', 'female led relationship', 'FLR', 'female supremacy', 'SPH', 'small penis humiliation', 'ballbusting', 'face sitting', 'facesitting', 'cock cage', 'slave training', 'domina'];
const THEME_SHOWN = ['domain name for sale', 'dominant chord in jazz', 'Dominic', 'dominate the market', 'Dominican Republic travel', 'edging the lawn', 'lawn edging stones', 'foot pedal for the amp',
  'six feet of snow', 'strap on your helmet', 'key holder for the wall', 'sissy bar for a Harley', 'public humiliation in politics', 'denial of service', 'pegboard storage', 'hot water heater',
  'cuckoo clock', 'chaste tree berry', 'footnote style', 'keyboard holder'];
for (const s of THEME_GONE) { check(`the theme: a post or caption is removed: ${s}`, R.namedWord(s) && !!post(s)); check(`the theme: YouTube removes: ${s}`, !!yt(s)); }
for (const s of THEME_SHOWN) { check(`the theme: shown: ${s}`, !name(s) && !post(s), String(post(s))); check(`the theme: YouTube shows: ${s}`, !yt(s), String(yt(s))); }
check('the kinds the dashboard counts include the named words', R.accountKinds().includes('words he named'));
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
