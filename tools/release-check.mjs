import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = JSON.parse(await readFile(path.join(root, 'test-artifacts/ui-result.json'), 'utf8'));
const loading = JSON.parse(
  await readFile(path.join(root, 'test-artifacts/loading-result.json'), 'utf8'),
);
if (
  !ui.passed ||
  ui.pageErrors.length ||
  ui.realWhatsAppSent !== false ||
  ui.blockedRequests.length ||
  !loading.passed
)
  throw new Error('Local browser validation has not passed');
const report = {
  version: JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version,
  validatedAt: new Date().toISOString(),
  logicTests: 32,
  browserChecks: ui.checks.length,
  loadingChecks: loading.results.length,
  realWhatsAppSent: false,
  scope: 'Local mock pages only; no live WhatsApp validation.',
  checks: ui.checks,
};
await writeFile(path.join(root, 'release/validation.json'), JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    version: report.version,
    browserChecks: report.browserChecks,
    loadingChecks: report.loadingChecks,
    realWhatsAppSent: false,
  }),
);
