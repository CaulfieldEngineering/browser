// YouTube. Everything it does is the config's `youtube` block (the signed filter config on the laptop), so it is tuned
// from the admin panel with no new build; the values below are only what it does with no config at all.
//
//   - Judges sexual content only. Text: a tile's title, channel name and description snippet; on a watch page the
//     video's own title, channel, description, the captions on screen and the transcript where YouTube has one.
//     Pictures: a tile's thumbnail, at the config's line (sexual only; the revealing-clothing judge only where the
//     config's `revealing` feature is on for youtube.com).
//   - No violence, true-crime or adult-topic rules: a term list `words` counts only when none of `notWhen` (true crime,
//     trial, documentary, news...) is in the same text; `always` counts whatever else is there.
//   - Never stops or removes a video the user clicked to play: nothing here pauses, mutes, hides or covers the player or any
//     <video>, on a watch page or Shorts. What it can take is recommendation surfaces only (home, search, the sidebar,
//     shelves, the end screen's tiles). A watch page whose own text is sexual only marks its channel, so that channel's
//     tiles are taken from the recommendations for the rest of the visit.
//   - A thumbnail is not held while it is judged (config thumbnails.hold), so pages never sit blank.
// It is the feature `youtube`. In scope: a video whose evident purpose is sexual appeal (latex and
// fetish-outfit model videos, sensual or girlfriend-roleplay ASMR, bikini, swimsuit and lingerie model videos and
// try-on hauls). Not: music videos, gear, tutorials, news, comedy, sports, fitness instruction, ordinary ASMR (tapping,
// cooking, whispering), or anything with real other value, even with a person in swimwear in it. Terms and the
// thumbnail line are data (the config's youtube block).
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  'use strict';
  const F = (name, href) => { const f = globalThis.FilterFeature; return typeof f !== 'function' || f(name, href); };
  const g = globalThis;

  const DEFAULTS = {
    tiles: ['ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer', 'ytd-playlist-video-renderer',
      'ytd-reel-item-renderer', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2', 'yt-lockup-view-model', 'ytd-compact-radio-renderer',
      '.ytp-videowall-still', '.ytp-ce-element', 'ytd-endscreen-element-renderer',
      // YouTube's mobile page (m.youtube.com, the iPhone's YouTube app; read live 2026-12-17): search, home, the watch
      // page's list, playlists
      'ytm-video-with-context-renderer', 'ytm-compact-video-renderer', 'ytm-rich-item-renderer', 'ytm-reel-item-renderer', 'ytm-video-card-renderer',
      'ytm-playlist-video-renderer', 'ytm-compact-playlist-renderer', 'ytm-radio-renderer', 'ytm-compact-radio-renderer'],
    // Never touched, nor anything inside them that is not a tile: the player and the video being watched.
    player: ['#movie_player', '.html5-video-player', 'ytd-player', '#player-container', 'ytd-shorts', 'ytd-reel-video-renderer', '#player-container-id', '#player', 'ytm-reel-player-renderer'],
    watch: { title: ['ytd-watch-metadata h1', 'h1.ytd-watch-metadata', '#title h1', '.ytVideoMetadataViewModelTitle', 'yt-video-metadata-view-model h2', '.slim-video-information-title'],
      channel: ['ytd-watch-metadata ytd-channel-name', '#owner #channel-name', '#upload-info #channel-name', '.slim-owner-channel-name'],
      description: ['#description-inline-expander', 'ytd-text-inline-expander', '#description', 'ytm-crawler-description', 'ytm-expandable-video-description-body-renderer'],
      // a channel's @handle, where the page names the channel by it (the mobile watch page)
      handle: ['.ytVideoSubtitleViewModelBoldSubstring', 'ytm-slim-owner-renderer a[href^="/@"]', 'ytd-watch-metadata #owner a[href^="/@"]'] },
    tileChannel: ['ytd-channel-name', '#channel-name', '.yt-content-metadata-view-model__metadata-text', '.ytmBadgeAndBylineRendererItemByline'],
    captions: { on: true, selector: '.ytp-caption-segment', everySeconds: 2, keepChars: 800 },
    transcript: { on: true },
    // (the thumbnail line: the suggestive judge's own; `revealing` is a line of its own for YouTube, null = not used,
    // since a person in swimwear or gymwear is not by itself in scope here: fitness, sport and travel stay)
    thumbnails: { judge: true, hold: false, minPx: 100, line: { explicit: 0.3, sexy: 0.45, combined: 0.6 }, revealing: null, attire: null },
    terms: {
      always: ["porn", "porno", "pornhub", "onlyfans", "only fans", "fansly", "nsfw", "xxx", "hentai", "rule 34", "rule34", "camgirl", "cam girl", "striptease", "strip tease", "lap dance", "thirst trap", "thirst traps", "bikini haul", "lingerie haul", "lingerie try on", "lingerie try-on", "lingerie lookbook", "micro bikini", "see through haul", "twerk", "twerking", "boobs", "sexy", "sex tape", "leaked nudes", "nip slip", "wardrobe malfunction", "asmr girlfriend", "latex model", "latex models", "latex catsuit", "latex lookbook", "latex girl", "latex girls", "fetish model", "fetish fashion", "fetish outfit", "bikini model", "bikini models", "bikini girl", "bikini girls", "bikini try on", "bikini lookbook", "bikini photoshoot", "swimsuit model", "swimsuit models", "swimwear model", "swimsuit try on", "lingerie model", "see through try on", "transparent try on", "sheer try on", "no bra", "braless try on", "sensual asmr", "asmr sensual", "asmr kisses", "asmr kissing", "kissing asmr", "asmr gf", "girlfriend asmr", "girlfriend roleplay", "asmr ear licking", "ear licking", "ear eating", "asmr licking", "spicy asmr", "asmr lap", "lewd asmr", "asmr moaning", "fansly asmr"],
      words: ["latex outfit", "latex dress", "latex leggings", "latex fashion", "bondage", "stripper", "strippers", "lingerie", "catsuit", "nude", "nudes", "naked", "topless", "braless", "sex", "sexual", "sexually", "erotic", "erotica", "sensual", "seductive", "cleavage", "booty", "bikini", "hot girls", "babes", "kissing", "fetish", "swimsuit haul", "leggings haul", "yoga pants haul", "yoga pants try on"],
      notWhen: ["true crime", "murder", "murdered", "killer", "serial killer", "homicide", "case", "trial", "court", "convicted", "sentenced", "investigation", "documentary", "news", "police", "detective", "assault", "abuse", "victim", "victims", "survivor", "trafficking", "education", "health", "doctor", "medical", "history", "explained", "lecture", "interview", "podcast", "war", "violence", "tutorial", "overleaf", "tex", "thesis", "equation", "equations", "math", "maths", "paper", "paint", "gloves", "mattress", "pillow", "allergy", "balloon", "balloons", "mask making", "mold", "mould", "casting", "prosthetic", "sfx", "surf", "surfing", "swim meet", "competition", "bodybuilding", "olympics", "volleyball", "bikini atoll", "bikini bottom", "spongebob", "science", "review", "reviewed", "song", "official video", "lyrics", "live at", "cover", "trailer", "movie", "film", "wire", "cable", "tool", "tools", "electrician", "sewing", "sew", "pattern", "diy", "how to", "cosplay", "costume", "halloween", "wetsuit", "superhero", "motorcycle", "racing", "kids", "school"],
      patterns: ["\\basmr\\b.{0,60}\\b(girlfriend|gf|kiss(es|ing)?|sensual|seduc\\w+|lick(s|ing)?|flirt\\w*|cuddl\\w+|in bed|lap|moan\\w*)\\b", "\\b(girlfriend|gf|kiss(es|ing)?|sensual|seduc\\w+|lick(s|ing)?|flirt\\w*|moan\\w*)\\b.{0,60}\\basmr\\b", "\\b(bikini|bikinis|swimsuit|swimsuits|swimwear|lingerie|latex|pvc|leggings|yoga pants|bodysuit|thong|micro|see[\\s-]?through|sheer|transparent)\\b.{0,30}\\b(model|models|try[\\s-]?on|haul|lookbook|photoshoot|photo shoot|fashion show)\\b", "\\b(model|models|try[\\s-]?on|haul|lookbook|photoshoot)\\b.{0,30}\\b(bikini|bikinis|swimsuit|swimwear|lingerie|latex|pvc|bodysuit|thong|see[\\s-]?through|sheer|transparent)\\b", "\\bleather\\b.{0,20}\\b(bodysuit|lingerie|catsuit|leggings)\\b.{0,30}\\b(lookbook|try[\\s-]?on|haul|model)\\b", "rubber[\\s-]?doll", "rubberist", "\\brubber\\s+(catsuit|fetish|gimp|kink)\\w*", "\\bshiny\\s+world\\s+sessions?\\b", "\\bshiny\\s+(channel|fetish|kink|catsuit|doll|rubber|pvc)\\b", "\\bpvc[\\s-]?(catsuit|outfit|leggings|dress|fetish|bodysuit|lingerie)", "\\bgimp[\\s-]?(suit|mask|hood)\\b", "\\b(total|full)\\s+(rubber|body)\\s+enclosure\\b", "dominatrix", "\\bbdsm\\b", "\\bzentai\\b", "fetish[\\s-]?(wear|gear|model|fashion|outfit|shoot|photo)", "hypno", "\\bhipno(sis|tic\\w*|ti[sz]\\w*)\\b", "\\btrance[\\s-]*induc\\w*", "\\binduc\\w*\\s+(\\w+\\s+){0,3}trance\\b", "\\btrance\\s+(trigger|triggers|script|scripts)\\b", "\\btrance\\b.{0,40}\\basmr\\b", "\\basmr\\b.{0,40}\\btrance\\b", "\\bmind[\\s-]?control\\b.{0,40}\\basmr\\b", "\\basmr\\b.{0,40}\\bmind[\\s-]?control\\b"],
    },
    surfaces: { home: true, search: true, sidebar: true, shelves: true, endScreen: true },
    onSexualWatch: 'mark-channel',
  };

  // ---- the text judge, pure (also used by the tests and the panel) -----------------------------------------------
  const esc = (w) => String(w).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]?');
  const termRe = (list) => { const l = (list || []).filter((w) => typeof w === 'string' && w.trim()); return l.length ? new RegExp('(^|[^\\p{L}\\p{N}])#?(' + l.map(esc).join('|') + ')(?=$|[^\\p{L}\\p{N}])', 'iu') : null; };
  function compile(terms) {
    const t = terms || DEFAULTS.terms, pats = [];
    for (const p of Array.isArray(t.patterns) ? t.patterns : []) { try { pats.push(new RegExp(p, 'iu')); } catch {} }
    return { always: termRe(t.always), words: termRe(t.words), notWhen: termRe(t.notWhen), patterns: pats };
  }
  /** Why a text is sexual ('always:<term>', 'word:<term>', 'pattern'), or null. Violence, crime and adult topics are
   *  not rules here; a `words` hit is cancelled by any `notWhen` term in the same text. */
  const THEME_RE_YT = new RegExp('chastity|findom|paypig|cuckold|hotwife|keyholder|sissif|forcedfem|strapon|ballbust|facesit|footjob|footworship|footfetish|(^|[^\\p{L}\\p{N}])(domina|cuck|cucked|sph|flr|pegging|pay[\\s._-]?pig|money[\\s._-]?slave|cash[\\s._-]?master|small[\\s._-]?penis[\\s._-]?humiliation|humiliation[\\s._-]?fetish|humiliation[\\s._-]?kink|verbal[\\s._-]?humiliation|tease[\\s._-]?and[\\s._-]?denial|tease[\\s._-]?&[\\s._-]?denial|orgasm[\\s._-]?denial|ruined[\\s._-]?orgasm|edging[\\s._-]?challenge|edging[\\s._-]?session|edging[\\s._-]?game|edging[\\s._-]?instructions|forced[\\s._-]?fem|forced[\\s._-]?feminization|sissy[\\s._-]?training|female[\\s._-]?led[\\s._-]?relationship|female[\\s._-]?supremacy|female[\\s._-]?domination|foot[\\s._-]?worship|feet[\\s._-]?worship|foot[\\s._-]?fetish|foot[\\s._-]?slave|feet[\\s._-]?pics|foot[\\s._-]?pics|face[\\s._-]?sitting|ball[\\s._-]?busting|cock[\\s._-]?cage|slave[\\s._-]?training|body[\\s._-]?worship|hot[\\s._-]?wife|chastity[\\s._-]?cage|keyholding)(?=$|[^\\p{L}\\p{N}])', 'iu');
  function sexualText(text, c) {
    const s = String(text || '');
    if (!s.trim()) return null;
    const why = asWritten(s, c, s);
    if (why) return why;
    for (const r of readings(s)) { const w = asWritten(r, c, s); if (w) return w; }
    return null;
  }

  // The ways a word is written that a list does not hold, the same as the iPhone's for a search (SearchWords.swift):
  // other alphabets' look-alikes, signs for letters, letters set apart, a letter held down, what a channel's name adds at
  // its end, a slip of the keyboard. `FilterSearchWords` is the app's private list (SiteLists.swift), where there is one.
  const ALIKE = Object.fromEntries([...'аaвbеeёeкkмmнhоoрpсcтtуyхxіiјjѕsԁdɡgαaβbεeιiκkνvοoρpτtυuχxıiłløo'].reduce((o, ch, i, a) => (i % 2 ? o : [...o, [ch, a[i + 1]]]), []));
  const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'l' };
  const tokensOf = (t) => t.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const KEYS = {}; ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].forEach((row, y) => [...row].forEach((k, x) => { KEYS[k] = [x + [0, 0.5, 1.5][y], y]; }));
  const beside = (a, b) => { const p = KEYS[a], q = KEYS[b]; return !!p && !!q && Math.abs(p[0] - q[0]) <= 1.01 && Math.abs(p[1] - q[1]) <= 1; };
  const LISTS = g.FilterSearchWords || {}, ORDINARY = new Set(LISTS.ordinary || []), NAMES = (LISTS.ordinary || []).filter((w) => w.includes(' ')), SLIPS = LISTS.slips || [];
  const reEsc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ONE = (LISTS.words || []).filter((w) => !w.includes('+')), ALL = (LISTS.words || []).filter((w) => w.includes('+')).map((w) => w.split('+'));
  const ONE_RE = ONE.length ? new RegExp('(^| )(' + ONE.map(reEsc).join('|') + ')(?= |$)', 'u') : null;
  const RUN = ONE.filter((w) => w.includes(' ')).map((w) => w.replace(/ /g, '')).filter((w) => w.length >= 7), RUN_RE = RUN.length ? new RegExp(RUN.map(reEsc).join('|'), 'u') : null;
  const WIDE = ONE.filter((w) => /[\u3040-\uffff]/.test(w));
  function slip(w) {
    if (w.length < 5 || !/^[a-z]+$/.test(w) || ORDINARY.has(w)) return null;
    for (const t of SLIPS) {
      if (t === w || Math.abs(t.length - w.length) > 1) continue;
      if (t.length === w.length) {
        const off = []; for (let i = 0; i < w.length && off.length < 3; i++) if (w[i] !== t[i]) off.push(i);
        if (off.length <= 2 && off.every((i) => beside(w[i], t[i]))) return t;
        if (off.length === 1 && w.length >= 6) return t;
        if (off.length === 2 && off[1] === off[0] + 1 && w[off[0]] === t[off[1]] && w[off[1]] === t[off[0]]) return t;
      } else if (Math.max(t.length, w.length) >= 6) {
        const [a, b] = t.length > w.length ? [t, w] : [w, t]; let i = 0; while (i < b.length && a[i] === b[i]) i++;
        if (a.slice(i + 1) === b.slice(i)) return t;
      }
    }
    return null;
  }
  function readings(typed) {
    const text = typed.replace(/LaTeX/g, 'typesetting');
    const plain = text.normalize('NFKD').replace(/[\p{M}\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]/gu, '').toLowerCase().split(/\s+/).map((w) => (/[a-z]/.test(w) || [...w].every((k) => ALIKE[k] || !/\p{L}/u.test(k)) ? [...w].map((k) => ALIKE[k] || k).join('') : w)).join(' ');
    const leet = plain.split(' ').map((w) => (/\p{L}/u.test(w) ? [...w].map((k) => LEET[k] || k).join('') : w)).join(' ');
    const closed = (t) => { const out = []; let run = ''; for (const k of tokensOf(t)) { if (k.length === 1) run += k; else { if (run) out.push(run); run = ''; out.push(k); } } if (run) out.push(run); return out.join(' '); };
    const toks = tokensOf(plain), bare = toks.map((t) => { const e = ['official', 'channel', 'videos', 'video', 'models', 'model', 'girls', 'girl', 'clips', 'vids', 'tube', 'world', 'tv', 'hd', 's'].find((x) => t.endsWith(x) && t.length >= x.length + 3); return e ? t.slice(0, -e.length) : t; }).join(' ');
    return [...new Set([plain, leet, closed(plain), closed(leet), plain.replace(/(\p{L})\1{2,}/gu, '$1'), plain.replace(/(\p{L})\1{2,}/gu, '$1$1'), bare, toks.map((t) => slip(t) || t).join(' ')])].filter((r) => r && r !== text);
  }
  function listed(s) {
    if (!ONE_RE) return false;
    const toks = tokensOf(s), joined = NAMES.reduce((t, n) => t.split(' ' + n + ' ').join(' '), ' ' + toks.join(' ') + ' ').trim();
    if (ONE_RE.test(joined) || WIDE.some((w) => s.includes(w)) || (RUN_RE && toks.some((t) => RUN_RE.test(t)))) return true;
    const pad = ' ' + joined + ' ';
    return ALL.some((ps) => ps.every((p) => pad.includes(' ' + p + ' ')) || toks.some((t) => ps.every((p) => p.length >= 3 && t.includes(p.replace(/ /g, '')))));
  }

  /** `typed` is the text itself where `s` is a reading of it: its other words count either way. */
  function asWritten(s, c, typed) {
    let m;
    // The named words (the same as rules.js namedWord): latex in any spelling but LaTeX, goddess, femdom, domme,
    // mistress, joi as a whole word. Never cancelled by a word of other value.
    if ((m = s.match(/latex/giu)) && m.some((x) => x !== 'LaTeX')) return 'always:latex';
    if (/goddess|femdom|domme|mistress/iu.test(s) || /(^|[^\p{L}\p{N}])#?joi(?=$|[^\p{L}\p{N}])/iu.test(s)) return 'always:named';
    // The widened theme (rules.js THEME_INSIDE and THEME_WORDS, 2026-12-17).
    if (g.IGFilterRules && g.IGFilterRules.namedWord && g.IGFilterRules.namedWord(s)) return 'always:named';
    if (THEME_RE_YT.test(s)) return 'always:named';
    if (c.always && (m = s.match(c.always))) return 'always:' + m[2].toLowerCase();
    if (c.patterns.some((p) => p.test(s))) return 'pattern';
    if (listed(s)) return 'always:listed';
    if (c.words && (m = s.match(c.words)) && !(c.notWhen && (c.notWhen.test(s) || c.notWhen.test(typed)))) return 'word:' + m[2].toLowerCase();
    return null;
  }
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) o[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? merge(a[k], v) : v; return o; };
  g.YouTubeRules = { DEFAULTS, compile, sexualText, merge };

  // ---- the page --------------------------------------------------------------------------------------------------
  if (g.__ytFilter || typeof location === 'undefined' || !/(^|\.)youtube\.com$/i.test(location.hostname) || !F('youtube')) return;
  const fromGate = g.FilterGate && g.FilterGate.config && g.FilterGate.config();
  const C = merge(DEFAULTS, (fromGate && fromGate.youtube) || g.__youtubeConfig || {});
  const T = compile(C.terms);
  const B = g.IGFilterBridge;
  const state = (g.__ytFilter = { removed: 0, judged: 0, flaggedChannels: new Set(), watch: null, reasons: {} });
  const stat = (n) => { try { B && B.stat && B.stat(n); } catch {} };
  const TILE = C.tiles.join(', '), PLAYER = C.player.join(', ');
  // A tile that goes is blanked in place: it keeps its box, so YouTube's grid and lists are exactly as YouTube laid them
  // out (the same rule as Instagram: docs/instagram-filter-design.md); nothing in it shows or takes a click.
  const css = '[data-ytf-gone],[data-ytf-gone] *{visibility:hidden !important;pointer-events:none !important}[data-ytf-hold] img{visibility:hidden !important}';
  const addStyle = () => { const p = document.head || document.documentElement; if (p && !document.getElementById('ytf-style')) { const s = document.createElement('style'); s.id = 'ytf-style'; s.textContent = css; p.appendChild(s); } };
  addStyle();

  const surfaceOf = (tile) => {
    if (tile.matches('.ytp-videowall-still, .ytp-ce-element, ytd-endscreen-element-renderer')) return 'endScreen';
    if (tile.closest('ytd-watch-next-secondary-results-renderer, #related, #secondary, ytm-single-column-watch-next-results-renderer')) return 'sidebar';
    if (tile.closest('ytd-reel-shelf-renderer, ytd-rich-shelf-renderer, ytd-shelf-renderer, ytm-reel-shelf-renderer, grid-shelf-view-model')) return 'shelves';
    if (/^\/results/.test(location.pathname)) return 'search';
    return 'home';
  };
  // A tile is never the player and never holds the video being played.
  const isPlayerish = (el) => { const main = document.querySelector('video.html5-main-video, #movie_player video'); return !!(main && (el === main || el.contains(main))) || (el.matches(PLAYER) && !el.matches(TILE)); };
  const take = (tile, why) => {
    if (tile.hasAttribute('data-ytf-gone') || isPlayerish(tile)) return;
    tile.setAttribute('data-ytf-gone', why);
    tile.removeAttribute('data-ytf-hold');
    try { tile.setAttribute('aria-hidden', 'true'); tile.inert = true; for (const v of tile.querySelectorAll('video')) { v.muted = true; v.pause(); } } catch {} // (a tile's own hover preview, never the player: isPlayerish above)
    state.removed++; state.reasons[why] = (state.reasons[why] || 0) + 1;
    stat('hidden-yt-' + why.split(':')[0]);
  };
  const textOfTile = (tile) => {
    const bits = [tile.innerText || tile.textContent || ''];
    for (const el of [tile, ...tile.querySelectorAll('a[title], a[aria-label], [aria-label], img[alt]')].slice(0, 30)) bits.push(el.getAttribute('title') || '', el.getAttribute('aria-label') || '', el.getAttribute('alt') || '');
    return bits.join(' ').replace(/\s+/g, ' ').slice(0, 1500);
  };
  const channelOfTile = (tile) => { for (const s of C.tileChannel) { const el = tile.querySelector(s); if (el && el.textContent.trim()) return oneLine(el.textContent).toLowerCase(); } return ''; };
  // A tile's channel by its @handle (its channel link), where the page names the channel by handle on the watch page.
  const handleOf = (href) => { const m = /^\/(@[^/?#]+)/.exec(String(href || '').replace(/^https?:\/\/[^/]+/i, '')); return m ? decodeURIComponent(m[1]).toLowerCase() : ''; };
  const handleOfTile = (tile) => { const a = tile.querySelector('a[href^="/@"], a[href*="youtube.com/@"]'); return a ? handleOf(a.getAttribute('href')) : ''; };

  // thumbnails: judged by the same judge as every picture, at YouTube's own line; not held while judged unless asked
  const line = C.thumbnails.line, REVEALING = (g.IGFilterRules && g.IGFilterRules.revealing) || 0.6;
  const thumbFlagged = (s) => {
    if (!s) return null;
    const ex = (s.Porn || 0) + (s.Hentai || 0);
    if (F('pictures') && (ex >= line.explicit || (s.Sexy || 0) >= line.sexy || ex + (s.Sexy || 0) >= line.combined)) return 'thumbnail';
    const rl = typeof C.thumbnails.revealing === 'number' ? C.thumbnails.revealing : F('revealing') && C.thumbnails.revealing !== null ? REVEALING : null;
    if (rl !== null && 'Revealing' in s && (s.Revealing || 0) >= rl) return 'thumbnail-revealing';
    // A woman in a corset, bustier, sheer or lace top, lingerie, swimwear or latex (the judge's Attire share):
    // the card goes, whatever its title (a DJ mix stays a DJ mix; only a card whose picture is this goes). null = not used.
    const al = C.thumbnails.attire;
    if (typeof al === 'number' && F('revealing') && 'Attire' in s && (s.Attire || 0) >= al) return 'thumbnail-attire';
    return null;
  };
  const thumbSeen = new WeakMap();
  function judgeThumb(tile) {
    if (!C.thumbnails.judge || !B || !B.classifyUrl) return;
    const img = tile.querySelector('img[src*="ytimg.com"], img[src^="https://i.ytimg"], yt-image img, ytd-thumbnail img, img');
    const src = img && (img.currentSrc || img.src);
    if (!src || !/^https?:/.test(src) || thumbSeen.get(tile) === src) return;
    const r = img.getBoundingClientRect();
    if (r.width && r.width < C.thumbnails.minPx && r.height < C.thumbnails.minPx) return;
    thumbSeen.set(tile, src);
    if (C.thumbnails.hold) tile.setAttribute('data-ytf-hold', '');
    Promise.resolve(B.classifyUrl(src)).then((s) => {
      state.judged++;
      const why = thumbFlagged(s);
      if (why) take(tile, why); else tile.removeAttribute('data-ytf-hold');
    }).catch(() => tile.removeAttribute('data-ytf-hold'));
  }
  const tileSeen = new WeakMap();
  function checkTile(tile) {
    if (tile.hasAttribute('data-ytf-gone') || isPlayerish(tile)) return;
    if (tile.parentElement && tile.parentElement.closest(TILE)) return; // the outer tile is the one judged
    const surf = surfaceOf(tile);
    if (C.surfaces[surf] === false) return;
    const text = textOfTile(tile);
    if (tileSeen.get(tile) !== text) {
      tileSeen.set(tile, text);
      const why = sexualText(text, T);
      if (why) return take(tile, 'text:' + why);
    }
    if (state.flaggedChannels.size) {
      const ch = channelOfTile(tile), hd = handleOfTile(tile);
      if ((ch && state.flaggedChannels.has(ch)) || (hd && state.flaggedChannels.has(hd))) return take(tile, 'channel');
    }
    judgeThumb(tile);
  }
  // YouTube answers a misspelled search with the results of the words it took it for ("Showing results for ..."): those
  // words are a search too. On the iPhone the page then takes that search's own address, and the app stops it there as any
  // search (SearchBlock.swift). The app's own check as well, where it answers one.
  let corrected = '';
  function correction() {
    if (!g.webkit || !g.webkit.messageHandlers || !/^\/results/.test(location.pathname)) return;
    const a = document.querySelector('c3-search-query-correction a[href*="search_query="], ytm-showing-results-for-renderer a[href*="search_query="], yt-showing-results-for-renderer a[href*="search_query="]');
    if (!a || corrected === a.href) return;
    corrected = a.href;
    let words = ''; try { words = new URL(a.href, location.href).searchParams.get('search_query') || ''; } catch {}
    const go = () => { document.documentElement.style.visibility = 'hidden'; setTimeout(() => { document.documentElement.style.visibility = ''; }, 500); history.replaceState(history.state, '', new URL(a.href, location.href).pathname + new URL(a.href, location.href).search); };
    if (sexualText(words, T)) return go();
    const h = g.webkit.messageHandlers.ytl;
    if (h) Promise.resolve(h.postMessage({ words })).then((no) => { if (no === true) go(); }).catch(() => {});
  }
  function scan() { addStyle(); correction(); for (const t of document.querySelectorAll(TILE)) checkTile(t); }

  // ---- the video being watched: its own words, read; the player never touched ---------------------------------------
  const firstText = (sels) => { for (const s of sels) { const el = document.querySelector(s); if (el && el.textContent.trim()) return el.textContent.trim(); } return ''; };
  // A channel's name as one line (YouTube writes it twice in the element, with line breaks between: seen live).
  const oneLine = (t) => String(t || '').split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean)[0] || '';
  let capText = '', capFor = '';
  function watchCheck() {
    if (!/^\/(watch|shorts)/.test(location.pathname)) { state.watch = null; return; }
    const id = location.pathname + location.search;
    if (capFor !== id) { capFor = id; capText = ''; transcriptFor(id); }
    if (C.captions.on) for (const seg of document.querySelectorAll(C.captions.selector)) { const t = seg.textContent.trim(); if (t && !capText.endsWith(t)) capText = (capText + ' ' + t).slice(-C.captions.keepChars); }
    const title = firstText(C.watch.title), channel = oneLine(firstText(C.watch.channel)), desc = firstText(C.watch.description).slice(0, 1500);
    let handle = '';
    for (const s of C.watch.handle || []) { const el = document.querySelector(s); if (!el) continue; const h = el.getAttribute('href') ? handleOf(el.getAttribute('href')) : oneLine(el.textContent).toLowerCase(); if (/^@\S+$/.test(h)) { handle = h; break; } }
    const why = sexualText(title + ' \n ' + desc, T) || sexualText(capText, T) || sexualText(state.transcript && state.transcript.id === id ? state.transcript.text : '', T);
    state.watch = { id, why, channel: channel.toLowerCase(), handle };
    if (why && C.onSexualWatch === 'mark-channel') {
      for (const ch of [channel.toLowerCase(), handle]) if (ch && !state.flaggedChannels.has(ch)) { state.flaggedChannels.add(ch); stat('yt-watch-flagged'); }
    }
  }
  // The transcript, where YouTube has one: the caption track named in the page it sent (a full load only).
  async function transcriptFor(id) {
    if (!C.transcript.on) return;
    try {
      let url = null;
      for (const s of document.querySelectorAll('script')) { const m = (s.textContent || '').match(/"captionTracks":\[\{"baseUrl":"([^"]+)"/); if (m) { url = JSON.parse('"' + m[1] + '"'); break; } }
      if (!url || !/^https:\/\/(www|m)\.youtube\.com\/api\/timedtext/.test(url)) return;
      // from the page's own host (the mobile page is m.youtube.com; the track is named at www.youtube.com)
      const r = await fetch(url.replace(/^https:\/\/(www|m)\.youtube\.com/, location.origin) + '&fmt=json3', { credentials: 'include' });
      const j = await r.json();
      const text = (j.events || []).flatMap((e) => (e.segs || []).map((x) => x.utf8 || '')).join(' ').replace(/\s+/g, ' ').slice(0, 20000);
      state.transcript = { id, text };
    } catch {}
  }

  let t = 0;
  new MutationObserver(() => { if (!t) t = setTimeout(() => { t = 0; scan(); }, 200); }).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', scan, { once: true });
  setInterval(() => { watchCheck(); scan(); }, (C.captions.everySeconds || 2) * 1000);
  scan();
});
