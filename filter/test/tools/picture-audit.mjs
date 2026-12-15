// Compare saved fixture decisions against an earlier source revision. No pictures or runtime history are read.
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
const baseline = process.argv[2];
if (!baseline || !/^[a-f0-9]{7,40}$/.test(baseline)) throw new Error('usage: node picture-audit.mjs <baseline-commit>');
const source = (old, file) => old ? execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' })
  : fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const loadRules = old => {
  const context = vm.createContext({ URL });
  for (const file of ['filter-config.js', 'rules.js']) vm.runInContext(old
    ? execFileSync('git', ['show', `${baseline}:filter/shared/${file}`], { encoding: 'utf8' })
    : fs.readFileSync(new URL(`../../shared/${file}`, import.meta.url), 'utf8'), context);
  return context.IGFilterRules;
};
const before = loadRules(true), after = loadRules(false), report = {};
for (const name of ['bad', 'fine', 'still-hidden']) {
  const pictures = JSON.parse(fs.readFileSync(new URL(`../fixtures/pictures/${name}.json`, import.meta.url), 'utf8')).pictures;
  const decision = rules => pictures.map(p => rules.first('image', p.scores));
  const a = decision(before), b = decision(after);
  report[name] = { total: pictures.length, blockedBefore: a.filter(Boolean).length, blockedAfter: b.filter(Boolean).length,
    shownBefore: a.filter(x => !x).length, shownAfter: b.filter(x => !x).length,
    changed: pictures.filter((_, i) => a[i] !== b[i]).map(p => p.id) };
  if (name === 'bad' && b.some(x => !x)) process.exitCode = 1;
}
const youtubeDecision = old => {
  const context = vm.createContext({ URL });
  vm.runInContext(source(old, 'filter/shared/youtube-filter.js'), context);
  const Y = context.YouTubeRules, config = JSON.parse(source(old, 'filter/config/filter-config.json'));
  const { line, attire } = Y.merge(Y.DEFAULTS, config.youtube || {}).thumbnails;
  return ({ scores: s }) => (s.Porn || 0) + (s.Hentai || 0) >= line.explicit || (s.Sexy || 0) >= line.sexy
    || (s.Porn || 0) + (s.Hentai || 0) + (s.Sexy || 0) >= line.combined || (s.Attire || 0) >= attire;
};
const yt = JSON.parse(fs.readFileSync(new URL('../fixtures/pictures/youtube-attire.json', import.meta.url), 'utf8'));
for (const [label, rows] of Object.entries({ reported: yt.reported, revealing: yt.pictures.filter(p => p.label === 'revealing'), ordinary: yt.pictures.filter(p => p.label === 'ordinary'), borderline: yt.pictures.filter(p => p.label === 'borderline') })) {
  report[`youtube-attire/${label}`] = { total: rows.length, blockedBefore: rows.filter(youtubeDecision(true)).length, blockedAfter: rows.filter(youtubeDecision(false)).length };
}
console.log(JSON.stringify({ baseline, evidence: 'Saved model scores; no new inference run', fixtures: report }, null, 2));
