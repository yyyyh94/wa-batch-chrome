import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
assert.equal(manifest.version, pkg.version);
assert.deepEqual(manifest.host_permissions, ['https://web.whatsapp.com/*']);
async function files(dir) {
  let result = [];
  for (const f of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) result.push(...(await files(p)));
    else result.push(p);
  }
  return result;
}
for (const file of await files(path.join(root, 'src'))) {
  const built = path.join(dist, path.relative(path.join(root, 'src'), file));
  assert.deepEqual(await readFile(built), await readFile(file), 'Build differs: ' + file);
  if (file.endsWith('.js')) {
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
}
for (const file of [
  'vendor/exceljs.min.js',
  'lib/wa-runtime.js',
  'licenses/WPPConnect-Apache-2.0.txt',
  'licenses/WPPConnect-bundle-NOTICES.txt',
  'licenses/ExcelJS-MIT.txt',
  'README.md',
  'README.zh-CN.md',
  '使用说明.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
])
  assert.ok((await readFile(path.join(dist, file))).length > 0, file);
console.log('Build, syntax, local runtime, version and license checks passed.');
