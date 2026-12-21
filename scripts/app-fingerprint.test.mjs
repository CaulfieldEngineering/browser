// Tests for scripts/app-fingerprint.mjs: node scripts/app-fingerprint.test.mjs
// Covers the decision an installed app's Update capsule depends on: a build that leaves an app the same keeps that
// app's "build" where it was; any change (or anything unknown) moves it to the new build; an app far behind still
// sees a build newer than its own.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprint, listFiles, nextVersion, SCHEME } from './app-fingerprint.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, 'app-fingerprint.mjs');
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok', name); };

// What an installed app does with version.json (BrowserViewController.applyUpdate): offer when build > its own.
const offers = (json, installedBuild) => json.build > installedBuild;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appfp-'));
const makeApp = (name, files) => {
  const dir = path.join(tmp, name);
  for (const [p, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), body);
  }
  return dir;
};
const base = { 'Instagram': 'binary-1', 'Info.plist': 'plist', 'shared/ig-filter.js': 'filter-1', 'shared/web-guard.js': 'guard-1' };

test('the same bundle gives the same fingerprint; signature and profile are ignored', () => {
  const a = makeApp('a.app', base);
  const b = makeApp('b.app', { ...base, '_CodeSignature/CodeResources': 'sig-xyz', 'embedded.mobileprovision': 'p' });
  assert.equal(fingerprint(listFiles(a)), fingerprint(listFiles(b)));
  assert.ok(fingerprint(listFiles(a)).startsWith(SCHEME + ':'));
});

test('any changed, added or removed file changes the fingerprint', () => {
  const a = fingerprint(listFiles(makeApp('c.app', base)));
  assert.notEqual(a, fingerprint(listFiles(makeApp('d.app', { ...base, 'shared/ig-filter.js': 'filter-2' }))));
  assert.notEqual(a, fingerprint(listFiles(makeApp('e.app', { ...base, 'shared/new.js': 'x' }))));
  const { ['shared/web-guard.js']: _, ...less } = base;
  assert.notEqual(a, fingerprint(listFiles(makeApp('f.app', less))));
  // a file moved to another name is a change too
  const { ['shared/ig-filter.js']: f, ...rest } = base;
  assert.notEqual(a, fingerprint(listFiles(makeApp('g.app', { ...rest, 'shared/ig-filter2.js': f }))));
});

test('a new signing profile or certificate is a change', () => {
  const files = listFiles(makeApp('h.app', base));
  assert.notEqual(fingerprint(files, [['PROFILE', 'aaa']]), fingerprint(files, [['PROFILE', 'bbb']]));
});

test('an empty bundle gives no fingerprint', () => {
  fs.mkdirSync(path.join(tmp, 'empty.app'));
  assert.equal(fingerprint(listFiles(path.join(tmp, 'empty.app'))), '');
});

const run = (prev, fp, build) => nextVersion(prev, { fingerprint: fp, build, version: `0.1.${build}`, commit: `c${build}`, builtAt: `t${build}` });

test('an unchanged app keeps its build; the install page still serves the newest version', () => {
  const v300 = run(null, 'fp1:A', 300);
  assert.equal(v300.build, 300);
  const v305 = run(v300, 'fp1:A', 305);
  assert.equal(v305.build, 300);
  assert.equal(v305.version, '0.1.305');
  assert.equal(v305.latestBuild, 305);
  assert.equal(v305.changedVersion, '0.1.300');
  assert.equal(v305.changedCommit, 'c300');
  // installed at 300 or at 305: no offer
  assert.equal(offers(v305, 300), false);
  assert.equal(offers(v305, 305), false);
});

test('a changed app moves to the new build and is offered', () => {
  const v300 = run(null, 'fp1:A', 300);
  const v306 = run(run(v300, 'fp1:A', 305), 'fp1:B', 306);
  assert.equal(v306.build, 306);
  assert.equal(offers(v306, 300), true);
  assert.equal(offers(v306, 305), true);
  assert.equal(offers(v306, 306), false);
});

test('an app far behind still sees Update when a later build changed it, even after unchanged builds', () => {
  let v = run(null, 'fp1:A', 200);
  v = run(v, 'fp1:B', 250); // changed
  for (let b = 251; b <= 280; b++) v = run(v, 'fp1:B', b); // thirty builds that leave it alone
  assert.equal(v.build, 250);
  assert.equal(offers(v, 210), true); // installed before the change
  assert.equal(offers(v, 250), false);
  assert.equal(offers(v, 265), false); // installed from the page after the change
});

test('unknown is a change: no fingerprint now, none before, an old-style file, a damaged file', () => {
  const v300 = run(null, 'fp1:A', 300);
  assert.equal(run(v300, '', 301).build, 301);
  assert.equal(run({ version: '0.1.300', build: 300, commit: 'x', builtAt: 'y' }, 'fp1:A', 301).build, 301);
  assert.equal(run({ ...v300, build: 'x' }, 'fp1:A', 301).build, 301);
  assert.equal(run({ ...v300, build: 0 }, 'fp1:A', 301).build, 301);
  assert.equal(run({ ...v300, build: 999 }, 'fp1:A', 301).build, 301); // never a build beyond this one
  assert.equal(run('nonsense', 'fp1:A', 301).build, 301);
});

test('a shared filter change reaches all three apps', () => {
  const apps = ['Browser', 'Instagram', 'Facebook'];
  const before = Object.fromEntries(apps.map((a) => [a, run(null, fingerprint(listFiles(makeApp(`${a}1.app`, { ...base, [a]: a }))), 300)]));
  const after = Object.fromEntries(apps.map((a) => [a, run(before[a], fingerprint(listFiles(makeApp(`${a}2.app`, { ...base, [a]: a, 'shared/web-guard.js': 'guard-2' }))), 301)]));
  for (const a of apps) assert.equal(after[a].build, 301, a);
});

test('a change to one app only reaches that app', () => {
  const apps = ['Browser', 'Instagram', 'Facebook'];
  const before = Object.fromEntries(apps.map((a) => [a, run(null, fingerprint(listFiles(makeApp(`${a}3.app`, { ...base, [a]: a }))), 300)]));
  const after = Object.fromEntries(apps.map((a) => [a, run(before[a], fingerprint(listFiles(makeApp(`${a}4.app`, { ...base, [a]: a === 'Instagram' ? 'Instagram-2' : a }))), 301)]));
  assert.deepEqual(apps.map((a) => after[a].build), [300, 301, 300]);
});

test('the command line: hash, then version reading the previous file and a fingerprint file', () => {
  const app = makeApp('cli.app', base);
  const list = path.join(tmp, 'list.txt');
  const fp = execFileSync('node', [script, 'hash', app, '--env', 'FP_TEST_SECRET', '--list', list], { env: { ...process.env, FP_TEST_SECRET: 's' } }).toString().trim();
  assert.ok(fp.startsWith(SCHEME + ':'));
  assert.ok(fs.readFileSync(list, 'utf8').includes('shared/ig-filter.js'));
  const fpFile = path.join(tmp, 'fp.txt');
  fs.writeFileSync(fpFile, fp + '\n');
  const prevFile = path.join(tmp, 'version.json');
  const v = (build) => JSON.parse(execFileSync('node', [script, 'version', '--prev', prevFile, '--fingerprint', '@' + fpFile, '--build', String(build), '--version', `0.1.${build}`, '--commit', 'abc', '--built-at', '2026-12-21T00:00:00Z']).toString());
  const first = v(300); // no previous file
  assert.equal(first.build, 300);
  fs.writeFileSync(prevFile, JSON.stringify(first));
  const second = v(301);
  assert.equal(second.build, 300);
  assert.equal(second.version, '0.1.301');
  // a missing fingerprint file counts as a change
  const third = JSON.parse(execFileSync('node', [script, 'version', '--prev', prevFile, '--fingerprint', '@' + path.join(tmp, 'none.txt'), '--build', '302', '--version', '0.1.302']).toString());
  assert.equal(third.build, 302);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${n} passed`);
