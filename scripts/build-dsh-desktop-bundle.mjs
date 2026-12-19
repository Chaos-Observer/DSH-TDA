// Produce a self-contained DSH bundle for local installation in Desktop.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync,readFileSync,cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'harness/tda-harness/src/cordis-plugin.ts');
const clientSource = join(root, 'bundles/dsh-tda-harness/client.ts');
const target = join(root, 'harness/tda-harness/dist', process.argv.includes('--staging') ? 'dsh-tda-harness-staging' : 'dsh-tda-harness-bundle');
const packageName = 'tda-dsh-harness-bundle';
const requireHarness = createRequire(join(root, 'harness/tda-harness/package.json'));
const { build } = requireHarness('esbuild');
const catalog=readdirSync(join(root,'plugins')).filter(name=>name.startsWith('tda-')).sort().map(name=>{
  const p=JSON.parse(readFileSync(join(root,'plugins',name,'package.json'),'utf8'))
  return {name:p.name,version:p.version,dependencies:Object.keys(p.dependencies??{}).filter(k=>k.startsWith('tda-')||k.startsWith('@tda/'))}
})
const define = { __TDA_CATALOG__:JSON.stringify(catalog),__TDA_BUILD__: JSON.stringify(randomUUID().slice(0, 8)) };

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
await build({
  entryPoints: [source], define,
  outfile: join(target, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
});
const clientBuild = await build({
  entryPoints: [clientSource], define,
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  external: ['react'],
  write: false,
});
assert.equal(clientBuild.outputFiles.length, 1);
const clientCode = new TextDecoder().decode(clientBuild.outputFiles[0].contents);
const clientBundle = [
  `window.__ModuleLoader__.load({id:${JSON.stringify(packageName)},factory:require=>{`,
  'var module={exports:{}};var exports=module.exports;',
  clientCode,
  'return module.exports;}});',
].join('\n');
await import('node:fs').then(({ writeFileSync }) => writeFileSync(join(target, 'client.mjs'), clientBundle));
cpSync(join(root, 'bundles/dsh-tda-harness/package.json'), join(target, 'package.json'));
cpSync(join(root, 'bundles/dsh-tda-harness/cordis.patch.yml'), join(target, 'cordis.patch.yml'));
const manifest = JSON.parse(requireHarness('node:fs').readFileSync(join(target, 'package.json'), 'utf8'));
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
assert.equal(manifest.exports['./client'], './client.mjs');
assert.equal(manifest.dsh.client.platform, 'web');
console.log(`Built Host and Client entries in ${target}`);
