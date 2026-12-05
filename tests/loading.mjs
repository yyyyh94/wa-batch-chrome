import { mkdir, cp, unlink, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = path.join(root, 'test-artifacts', 'loading-' + Date.now());
await mkdir(run, { recursive: true });
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root, '.browsers');
const { chromium } = await import('@playwright/test');
let executable = process.env.WA_BATCH_BROWSER_PATH || chromium.executablePath();
try {
  await access(executable);
} catch {
  executable = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
}
const current = path.resolve(process.env.WA_BATCH_OUTPUT || path.join(root, 'dist'));
const old = process.env.WA_BATCH_OLD ? path.resolve(process.env.WA_BATCH_OLD) : null;
const cases = [
  ...(old ? [{ name: 'old-file-missing', source: old, removeFile: true, expectError: true }] : []),
  { name: 'new-complete', source: current, removeFile: false, expectError: false },
  { name: 'new-file-missing', source: current, removeFile: true, expectError: false },
];
const results = [];
for (const fixture of cases) {
  const folder = path.join(run, fixture.name);
  await cp(fixture.source, folder, { recursive: true });
  if (fixture.removeFile) await unlink(path.join(folder, 'vendor/wppconnect-wa.js'));
  const context = await chromium.launchPersistentContext(
    path.join(run, 'profile-' + fixture.name),
    {
      headless: true,
      executablePath: executable,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    },
  );
  const unexpected = [];
  await context.route(/^https?:\/\//, (route) => {
    if (new URL(route.request().url()).hostname === 'web.whatsapp.com')
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><title>Local load-only fixture</title><p>No account, no message APIs.</p>',
      });
    unexpected.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  await context.routeWebSocket('**/*', (socket) => socket.close());
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    await worker.evaluate(() => {
      globalThis.injectedFiles = [];
      const original = chrome.scripting.executeScript.bind(chrome.scripting);
      chrome.scripting.executeScript = (options, ...args) => {
        if (options.files) globalThis.injectedFiles.push(...options.files);
        return original(options, ...args);
      };
    });
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);
    const wa = await context.newPage();
    await wa.goto('https://web.whatsapp.com/');
    const response = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'check' }));
    const state = await wa.evaluate(() => ({
      installed: !!window.WPP,
      analyticsDisabled: window.WPPConfig?.disableGoogleAnalytics === true,
    }));
    const files = await worker.evaluate(() => globalThis.injectedFiles);
    if (fixture.expectError) {
      assert.match(response.data.message, /Could not load file.*vendor\/wppconnect-wa\.js/);
      assert.equal(state.installed, false);
    } else {
      assert.equal(state.installed, true);
      assert.equal(state.analyticsDisabled, true);
      assert.deepEqual(files, []);
      assert.doesNotMatch(response.data.message, /Could not load file/);
      // A second check uses the existing runtime; it must not attempt a legacy read either.
      await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'check' }));
      assert.deepEqual(await worker.evaluate(() => globalThis.injectedFiles), []);
    }
    assert.deepEqual(unexpected, []);
    const version = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8')).version;
    results.push({
      fixture: fixture.name,
      version,
      passed: true,
      installed: state.installed,
      fileInjection: files,
      message: response.data.message,
      networkRequests: unexpected,
      realWhatsAppSent: false,
    });
    console.log('PASS ' + fixture.name + ' (' + version + ')');
  } finally {
    await context.close();
  }
}
await writeFile(
  path.join(root, 'test-artifacts/loading-result.json'),
  JSON.stringify({ passed: true, browser: executable, results, realWhatsAppSent: false }, null, 2),
);
console.log(JSON.stringify({ passed: results.length, realWhatsAppSent: false }, null, 2));
