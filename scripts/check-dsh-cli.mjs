// Verify the official DSH CLI loads TDA in an isolated home without model credentials.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const packagePrefix = process.argv[2];
assert.ok(packagePrefix, 'Pass the installed official DSH package prefix.');
const root = resolve(import.meta.dirname, '..');
const dshPackage = resolve(packagePrefix, 'node_modules/@deepseek-ai/dsh');
const dshBin = join(dshPackage, 'lib/bin.js');
const home = mkdtempSync(join(tmpdir(), 'tda-dsh-cli-'));
const profile = join(home, 'profiles', 'tda-smoke');
const overlay = join(root, 'profiles/cordis-dsh-harness.yml');
const isolatedOverlay = join(home, 'tda-cli-overlay.yml');
writeFileSync(isolatedOverlay, `- insert:\n    - id: tda-harness\n      name: tda-harness\n      config:\n        displayPort: 0\n`);
const run = args => spawnSync(process.execPath, [dshBin, ...args], {
  cwd: home,
  encoding: 'utf8',
  env: { ...process.env, DSH_HOME: home, DEEPSEEK_API_KEY: '' },
  timeout: 30_000,
});

try {
  const init = run(['--profile', 'tda-smoke', '--from-default-profile', 'headless', '--dump-default-config']);
  assert.equal(init.status, 0, `failed to initialize isolated DSH profile\n${init.stderr}`);

  const profileModules = join(profile, 'node_modules');
  mkdirSync(profileModules, { recursive: true });
  symlinkSync(resolve(root, 'harness/tda-harness'), join(profileModules, 'tda-harness'), 'junction');

  const result = run(['--profile', 'tda-smoke', '--patch', overlay, '--patch', isolatedOverlay, 'TDA offline launch check']);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output, /\[tda-harness\] workspace .*panorama http:\/\/127\.0\.0\.1:\d+/,
    'official CLI did not start the TDA panorama service');
  assert.match(output, /MISSING_CREDENTIAL/,
    'expected the credential guard to stop execution before any model request');
  assert.equal(result.status, 1, `expected a clean credential-guard exit, got ${result.status}\n${output}`);
  console.log('DSH-CLI-TDA-BOOT-OK');
} finally {
  rmSync(home, { recursive: true, force: true });
}
