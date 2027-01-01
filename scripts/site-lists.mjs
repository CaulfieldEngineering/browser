// The sites and site names the app keeps closed. This repo is public, so they are never in it: the list is kept on the
// mini PC, reaches the build as the Actions secret SITE_LISTS, and is put into the app as ios/Browser/site-lists.txt
// (ignored by git). ios/site-lists.sha256 pins exactly which list a commit is built with, so a build with a missing,
// old or shortened list fails instead of shipping a weaker app.
//   node scripts/site-lists.mjs publish    after editing the list: sets the secret and writes the pin; then commit the pin
//   node scripts/site-lists.mjs write      in the build (or here, for a local build): puts the checked list in the app
// SITE_LISTS_FILE names the list on the mini PC if it is not in the usual place. Prints counts only, never a name.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.SITE_LISTS_FILE || path.join(os.homedir(), '.held', 'browser-lists', 'site-lists.json');
const PIN = path.join(root, 'ios', 'site-lists.sha256');
const APP = path.join(root, 'ios', 'Browser', 'site-lists.txt');
const HOSTS = ['otherEngines', 'aiSites', 'copySites', 'copyWhole', 'playgrounds', 'pictureSites', 'videoSites'];
const WEB = ['riskyPage', 'pageTerms', 'textTerms', 'hostWords'];
const stop = (why) => { console.error(`site lists: ${why}`); process.exit(1); };

/** The list as one line of base64, checked: every part there, none empty, plain lower-case entries. */
function pack(text) {
  const d = JSON.parse(text);
  const parts = [...HOSTS.map((k) => d.hosts?.[k]), ...WEB.map((k) => d.web?.[k]), d.searchWords, d.ordinaryWords, d.ordinaryContext];
  if (parts.some((p) => !Array.isArray(p) || !p.length || p.some((x) => typeof x !== 'string' || !x || x !== x.trim().toLowerCase()))) stop('a part is missing, empty or not plain lower case');
  const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, from[k]]));
  const packed = Buffer.from(JSON.stringify({ hosts: pick(d.hosts, HOSTS), web: pick(d.web, WEB), searchWords: d.searchWords, ordinaryWords: d.ordinaryWords, ordinaryContext: d.ordinaryContext })).toString('base64');
  return { packed, entries: parts.reduce((n, p) => n + p.length, 0) };
}
const digest = (packed) => crypto.createHash('sha256').update(packed).digest('hex');

const command = process.argv[2];
if (command === 'publish') {
  const { packed, entries } = pack(fs.readFileSync(SOURCE, 'utf8'));
  execFileSync('gh', ['secret', 'set', 'SITE_LISTS', '--repo', 'CaulfieldEngineering/browser'], { input: packed, stdio: ['pipe', 'ignore', 'inherit'] });
  fs.writeFileSync(PIN, `${digest(packed)}\n`);
  console.log(`site lists: ${entries} entries in the secret; commit ios/site-lists.sha256 to build with them`);
} else if (command === 'write') {
  const fromSecret = (process.env.SITE_LISTS || '').trim();
  if (!fromSecret && !fs.existsSync(SOURCE)) stop('the secret SITE_LISTS is not set');
  const { packed, entries } = pack(fromSecret ? Buffer.from(fromSecret, 'base64').toString('utf8') : fs.readFileSync(SOURCE, 'utf8'));
  if (digest(packed) !== fs.readFileSync(PIN, 'utf8').trim()) stop('the list is not the one this commit is pinned to (ios/site-lists.sha256); run publish');
  fs.writeFileSync(APP, packed);
  console.log(`site lists: ${entries} entries, as pinned`);
} else stop('say publish or write');
