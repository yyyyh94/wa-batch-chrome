import { mkdir, cp, copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.resolve(process.argv[2] || path.join(root, 'dist'));
const { generateRuntime } = await import('./generate-runtime.mjs');
await generateRuntime();
await mkdir(target, { recursive: true });
await cp(path.join(root, 'src'), target, { recursive: true });
await mkdir(path.join(target, 'vendor'), { recursive: true });
await mkdir(path.join(target, 'licenses'), { recursive: true });
for (const [source, dest] of [
  ['node_modules/@wppconnect/wa-js/dist/wppconnect-wa.js', 'vendor/wppconnect-wa.js'],
  ['node_modules/exceljs/dist/exceljs.min.js', 'vendor/exceljs.min.js'],
  ['node_modules/@wppconnect/wa-js/LICENSE', 'licenses/WPPConnect-Apache-2.0.txt'],
  [
    'node_modules/@wppconnect/wa-js/dist/wppconnect-wa.js.LICENSE.txt',
    'licenses/WPPConnect-bundle-NOTICES.txt',
  ],
  ['node_modules/exceljs/LICENSE', 'licenses/ExcelJS-MIT.txt'],
  ['README.md', 'README.md'],
  ['README.zh-CN.md', 'README.zh-CN.md'],
  ['README.zh-CN.md', '使用说明.md'],
  ['CONTRIBUTING.md', 'CONTRIBUTING.md'],
  ['SECURITY.md', 'SECURITY.md'],
  ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
  ['LICENSE', 'LICENSE'],
  ['LICENSE', 'LICENSE.txt'],
])
  await copyFile(path.join(root, source), path.join(target, dest));
await cp(path.join(root, 'docs'), path.join(target, 'docs'), { recursive: true });
await copyFile(
  path.join(root, 'node_modules/exceljs/dist/exceljs.min.js.LICENSE.txt'),
  path.join(target, 'licenses/ExcelJS-bundle-NOTICES.txt'),
).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
await writeFile(
  path.join(target, '第三方组件说明.txt'),
  'WPPConnect WA-JS 4.8.6 — Apache-2.0\nExcelJS 4.4.0 — MIT\n运行文件均在本地打包；WA-JS 的 Google Analytics 与外部链接预览服务在加载前禁用。\n完整授权见 licenses/。本项目与 WhatsApp、Meta 无隶属或官方合作关系。\n',
);
const { writeCSV } = await import('../src/lib/core.js');
await writeFile(
  path.join(target, '联系人模板.csv'),
  writeCSV([
    ['phone', 'name', 'message', 'company'],
    ['+14155550123', 'Alex', '[[您好|你好]] {{name}}，这是给 {{company}} 的消息。', 'Example Co.'],
  ]),
);
const manifest = JSON.parse(await readFile(path.join(target, 'manifest.json'), 'utf8'));
console.log(
  JSON.stringify(
    {
      target,
      version: manifest.version,
      permissions: manifest.permissions,
      hosts: manifest.host_permissions,
    },
    null,
    2,
  ),
);
