import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function generateRuntime() {
  const runtime = await readFile(
    path.join(root, 'node_modules/@wppconnect/wa-js/dist/wppconnect-wa.js'),
    'utf8',
  );
  const digest = createHash('sha256').update(runtime).digest('hex');
  if (digest !== '7083613c1b5da452b13952ab9a3ca2479a737e447f3348d5e801326f890c42db')
    throw new Error(
      'Unexpected WhatsApp runtime checksum. Review the upstream package before updating.',
    );
  const source = `/* Generated from @wppconnect/wa-js 4.8.6 (Apache-2.0). Local wrapper added by WA Batch. See licenses/. */\nexport function installWhatsAppRuntime() {\n  if (window.WPP) return;\n  window.WPPConfig={...window.WPPConfig,disableGoogleAnalytics:true,googleAnalyticsId:null,deviceName:false,linkPreviewApiServers:[],poweredBy:null};\n${runtime}\n}\n`;
  await writeFile(path.join(root, 'src/lib/wa-runtime.js'), source);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await generateRuntime();
