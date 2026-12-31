// Puts the browser's signing files in this repo's Actions secrets, on the mini PC, after apple-provision.mjs:
//   npm i --no-save libsodium-wrappers && node scripts/apple-secrets.mjs
// The certificate is Blocks', the profile is the browser's own, and INSTALL_DEPLOY_KEY lets the build push to the
// public install page repo (CaulfieldEngineering/browser-install). Nothing is printed but the secret names. Names given
// as arguments set only those secrets.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import sodium from 'libsodium-wrappers';

const REPO = 'CaulfieldEngineering/browser';
const BLOCKS = `${process.env.USERPROFILE || process.env.HOME}/.apple/blocks`;
const OWN = `${process.env.USERPROFILE || process.env.HOME}/.apple/browser`;
const token = execSync('printf "protocol=https\\nhost=github.com\\n" | git credential fill', { shell: 'C:/Program Files/Git/bin/bash.exe' })
  .toString().match(/^password=(.+)$/m)[1].trim();
const gh = async (method, p, body) => {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${p}`, {
    method,
    headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204 || r.status === 201) return null;
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status}: ${j.message}`);
  return j;
};

await sodium.ready;
const pub = await gh('GET', 'actions/secrets/public-key');
const seal = (value) =>
  sodium.to_base64(sodium.crypto_box_seal(sodium.from_string(value), sodium.from_base64(pub.key, sodium.base64_variants.ORIGINAL)), sodium.base64_variants.ORIGINAL);

const b64file = (f) => fs.readFileSync(f).toString('base64');
const secrets = {
  IOS_DIST_CERT_P12_BASE64: () => b64file(`${BLOCKS}/dist.p12`),
  IOS_DIST_CERT_PASSWORD: () => fs.readFileSync(`${BLOCKS}/p12-password.txt`, 'utf8').trim(),
  IOS_ADHOC_PROFILE_BASE64: () => b64file(`${OWN}/Browser_AdHoc.mobileprovision`),
  // The Instagram app built from the same code (target Instagram), its own ad-hoc profile.
  IOS_ADHOC_PROFILE_INSTAGRAM_BASE64: () => b64file(`${OWN}/Instagram_AdHoc.mobileprovision`),
  IOS_ADHOC_PROFILE_FACEBOOK_BASE64: () => b64file(`${OWN}/Facebook_AdHoc.mobileprovision`),
  IOS_ADHOC_PROFILE_YOUTUBE_BASE64: () => b64file(`${OWN}/YouTube_AdHoc.mobileprovision`),
  IOS_KEYCHAIN_PASSWORD: () => crypto.randomBytes(16).toString('hex'),
  IOS_TEAM_ID: () => 'D56QY8C7WL',
  INSTALL_DEPLOY_KEY: () => fs.readFileSync(`${OWN}/install_key`, 'utf8'),
  // TestFlight (.github/workflows/ios-testflight.yml): the App Store profile from apple-testflight.mjs profile, and the
  // App Store Connect API key the upload signs in with.
  IOS_APPSTORE_PROFILE_BASE64: () => b64file(`${OWN}/Browser_AppStore.mobileprovision`),
  ASC_KEY_ID: () => 'KFXSM9CH9R',
  ASC_ISSUER_ID: () => 'db8a43da-8566-4d1a-93ee-8b09463088b6',
  ASC_KEY_P8_BASE64: () => b64file(`${process.env.USERPROFILE || process.env.HOME}/.apple/AuthKey_KFXSM9CH9R.p8`),
};
// Names on the command line set only those: node scripts/apple-secrets.mjs IOS_APPSTORE_PROFILE_BASE64 ASC_KEY_ID
const only = process.argv.slice(2);
for (const [name, value] of Object.entries(secrets)) {
  if (only.length && !only.includes(name)) continue;
  let v;
  try {
    v = value();
  } catch {
    console.log('skipped', name, '(its file is not there yet)');
    continue;
  }
  await gh('PUT', `actions/secrets/${name}`, { encrypted_value: seal(v), key_id: pub.key_id });
  console.log('set', name);
}
const list = await gh('GET', 'actions/secrets');
console.log('repo now has', list.secrets.map((s) => s.name).join(', '));
