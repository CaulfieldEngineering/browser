#!/usr/bin/env node
// Per-app update offers for the phone apps (Browser, Instagram, Facebook).
//
// The three apps are built from one code base, so every push used to give each of them a new build number and every
// app offered an update, even when nothing that app runs had changed. This script lets each app's version.json keep
// the build that last changed that app, so the app's Update capsule (which compares version.json's "build" with its
// own build) appears only when the app itself is different.
//
//   hash <App.app> [--env NAME,NAME...] [--list <file>]
//       Prints a fingerprint of the built app bundle: every file's path and SHA-256, except the code signature and
//       the embedded profile, plus the SHA-256 of each named environment variable (the signing profile and
//       certificate, so a renewed profile counts as a change). --list writes the per-file hashes for comparison.
//       The bundle must come from an unsigned build with a fixed version (ios-build.yml's fingerprint compile).
//
//   version --prev <version.json> --fingerprint <text or @file> --build N --version V --commit SHA --built-at ISO
//       Prints the app's new version.json. "version" is always the build the install page now serves (what Install
//       and Update give). "build" is the newest build that changed this app: the previous one when the fingerprint is
//       the same as last time, this build otherwise. An empty or unreadable fingerprint, or a previous file without
//       one, always counts as a change, so nothing can hold back a build whose effect is unknown.
//
// Any change to a shared file (the filter scripts, the shared Swift code, the site lists) changes every app's bundle,
// so it is offered to all three.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SCHEME = 'fp1';
const SKIP = new Set(['_CodeSignature', 'embedded.mobileprovision', '.DS_Store']);

const sha = (data) => createHash('sha256').update(data).digest('hex');

export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir).sort()) {
      if (SKIP.has(name)) continue;
      const full = path.join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) out.push([r, 'link:' + fs.readlinkSync(full)]);
      else if (st.isDirectory()) walk(full, r);
      else out.push([r, sha(fs.readFileSync(full))]);
    }
  };
  walk(root, '');
  return out;
}

export function fingerprint(files, extras = []) {
  if (!files.length) return '';
  const body = files.map(([p, h]) => `${h}  ${p}`).join('\n') + '\n' + extras.map(([n, h]) => `${h}  env:${n}`).join('\n');
  return `${SCHEME}:${sha(body)}`;
}

/** The new version.json for one app. prev: the previous file's object (or null). */
export function nextVersion(prev, { fingerprint: fp, build, version, commit, builtAt }) {
  const same = Boolean(fp) && prev && typeof prev === 'object' && prev.fingerprint === fp
    && Number.isInteger(prev.build) && prev.build > 0 && prev.build <= build && typeof prev.changedVersion === 'string';
  const changedBuild = same ? prev.build : build;
  return {
    version,
    // The build an installed app compares with its own: the newest build that changed this app.
    build: changedBuild,
    changedVersion: same ? prev.changedVersion : version,
    changedCommit: same ? prev.changedCommit || '' : commit,
    changedAt: same ? prev.changedAt || '' : builtAt,
    latestBuild: build,
    fingerprint: fp || '',
    commit,
    builtAt,
  };
}

function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1] ?? '', i++;
    else a._.push(argv[i]);
  }
  return a;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = args(rest);
  if (cmd === 'hash') {
    const app = a._[0];
    if (!app || !fs.existsSync(app)) { console.error(`no app bundle at ${app}`); process.exit(1); }
    const files = listFiles(app);
    const extras = (a.env || '').split(',').filter(Boolean).map((n) => [n, sha(process.env[n] || '')]);
    if (a.list) fs.writeFileSync(a.list, files.map(([p, h]) => `${h}  ${p}`).join('\n') + '\n');
    process.stdout.write(fingerprint(files, extras) + '\n');
  } else if (cmd === 'version') {
    let prev = null;
    try { prev = JSON.parse(fs.readFileSync(a.prev, 'utf8')); } catch { prev = null; }
    let fp = a.fingerprint || '';
    if (fp.startsWith('@')) { try { fp = fs.readFileSync(fp.slice(1), 'utf8'); } catch { fp = ''; } }
    fp = fp.trim();
    if (!fp.startsWith(SCHEME + ':')) fp = '';
    const build = Number(a.build);
    if (!Number.isInteger(build) || build <= 0 || !a.version) { console.error('--build and --version are needed'); process.exit(1); }
    const next = nextVersion(prev, { fingerprint: fp, build, version: a.version, commit: a.commit || '', builtAt: a['built-at'] || '' });
    process.stdout.write(JSON.stringify(next, null, 2) + '\n');
  } else {
    console.error('usage: app-fingerprint.mjs hash <App.app> [--env A,B] [--list file] | version --prev f --fingerprint fp --build N --version V --commit sha --built-at iso');
    process.exit(2);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('app-fingerprint.mjs')) main();
