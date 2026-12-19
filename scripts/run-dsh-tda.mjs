// Create or use a named DSH profile and launch it with the TDA Harness overlay.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';

const [packagePrefix, profileName = 'tda', ...rest] = process.argv.slice(2);
assert.ok(packagePrefix, 'Usage: node scripts/run-dsh-tda.mjs <dsh-package-prefix> [profile-name] [-- app-args...]');
assert.match(profileName, /^[a-z0-9][a-z0-9-]*$/, 'Profile name must use lowercase letters, numbers, and hyphens.');
const appArgs = rest[0] === '--' ? rest.slice(1) : rest;
const root = resolve(import.meta.dirname, '..');
const packageRoot = basename(resolve(packagePrefix)) === 'node_modules'
  ? resolve(packagePrefix, '@deepseek-ai/dsh')
  : resolve(packagePrefix, 'node_modules/@deepseek-ai/dsh');
const dshBin = join(packageRoot, 'lib/bin.js');
const home = process.env.DSH_HOME?.trim() || join(process.env.USERPROFILE || process.env.HOME, '.dsh');
const profile = join(home, 'profiles', profileName);
const profileModules = join(profile, 'node_modules');
const packageLink = join(profileModules, 'tda-harness');
const overlay = join(root, 'profiles/cordis-dsh-harness.yml');
const run = (args, inherit = true) => spawnSync(process.execPath, [dshBin, ...args], {
  cwd: process.cwd(),
  stdio: inherit ? 'inherit' : ['ignore', 'ignore', 'pipe'],
  encoding: inherit ? undefined : 'utf8',
  env: { ...process.env, DSH_HOME: home },
});

assert.ok(existsSync(dshBin), `DSH CLI not found at ${dshBin}`);
if (!existsSync(profile)) {
  const init = run(['--profile', profileName, '--from-default-profile', 'headless', '--dump-default-config'], false);
  assert.equal(init.status, 0, `Could not create the headless profile.\n${init.stderr}`);
}
mkdirSync(profileModules, { recursive: true });
if (!existsSync(packageLink)) {
  symlinkSync(resolve(root, 'harness/tda-harness'), packageLink, 'junction');
} else {
  assert.equal(realpathSync(packageLink), realpathSync(resolve(root, 'harness/tda-harness')),
    `Refusing to replace existing ${packageLink}`);
}

const result = run(['--profile', profileName, '--patch', overlay, ...appArgs]);
process.exitCode = result.status ?? 1;
