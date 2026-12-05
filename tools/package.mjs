import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist'),
  release = path.join(root, 'release');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const zip = new JSZip();
async function add(dir, prefix = 'WA-Batch-Chrome') {
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const file = path.join(dir, entry.name),
      name = prefix + '/' + entry.name;
    if (entry.isDirectory()) await add(file, name);
    else zip.file(name, await readFile(file), { date: new Date('2026-01-01T00:00:00Z') });
  }
}
await add(dist);
await mkdir(release, { recursive: true });
const name = `WA-Batch-Chrome-${manifest.version}.zip`,
  bytes = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
await writeFile(path.join(release, name), bytes);
await writeFile(
  path.join(release, name + '.sha256'),
  createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n',
);
console.log(path.join(release, name));
