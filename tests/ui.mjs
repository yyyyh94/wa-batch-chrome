import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root, '.browsers');
const { chromium, expect } = await import('@playwright/test');
const extension = path.resolve(process.env.WA_BATCH_OUTPUT || path.join(root, 'dist')),
  artifacts = path.join(root, 'test-artifacts');
await mkdir(artifacts, { recursive: true });
let executable = process.env.WA_BATCH_BROWSER_PATH || chromium.executablePath();
try {
  await access(executable);
} catch {
  executable = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
}
const context = await chromium.launchPersistentContext(
  path.join(artifacts, 'profile-' + Date.now()),
  {
    headless: true,
    executablePath: executable,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--enable-unsafe-extension-debugging',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
    locale: 'zh-CN',
    viewport: { width: 450, height: 1000 },
    acceptDownloads: true,
  },
);
const errors = [];
const checks = [];
const blockedRequests = [];
await context.route(/^https?:\/\//, (route) => {
  if (new URL(route.request().url()).hostname === 'web.whatsapp.com')
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Local mock — no WhatsApp connection</title><h1>Local test fixture</h1>',
    });
  blockedRequests.push(route.request().url());
  return route.abort('blockedbyclient');
});
await context.routeWebSocket('**/*', (socket) => socket.close());
const step = (name) => {
  checks.push(name);
  console.log('PASS ' + name);
};
try {
  console.log('Browser', context.browser().version());
  let loadedId;
  if (executable.includes('Google')) {
    const cdp = await context.browser().newBrowserCDPSession();
    loadedId = (await cdp.send('Extensions.loadUnpacked', { path: extension })).id;
  }
  let worker = context.serviceWorkers()[0];
  if (!worker && !loadedId)
    worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const id = loadedId || new URL(worker.url()).host,
    panel = await context.newPage();
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/panel.html`);
  await panel.locator('#contacts .empty').waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '0');
  step('Unpacked MV3 extension and side panel load with real background worker');
  await panel.locator('[data-tab=settings]').click();
  await panel.locator('[name=countryCode]').fill('1');
  await panel.locator('[name=minDelay]').fill('30');
  await panel.locator('[name=maxDelay]').fill('35');
  await panel.locator('#settings-form button[type=submit]').click();
  await panel.locator('#toast').filter({ hasText: '设置已保存' }).waitFor();
  step('Editable country code and send policy persist');
  const noSlogan = await panel.locator('h1').allTextContents();
  assert.deepEqual(noSlogan, ['联系人', '编辑消息', '发送队列', '活动历史', '设置']);
  assert.equal(await panel.locator('.eyebrow,.title-art,.empty-symbol').count(), 0);
  step('Compact interface has direct labels and no decorative slogans');
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet('Contacts');
  sheet.addRows([
    ['phone', 'name', 'message', 'opt_in', 'company'],
    ['+14155550123', 'Alex', '专属消息 {{name}}', 'yes', 'Example Co'],
    ['+14155550124', 'Jordan', '', 'yes', 'Demo Studio'],
    ['+1 415 555 0123', 'Duplicate', '', 'no', 'duplicate'],
    ['invalid', 'Bad', '', 'no', ''],
  ]);
  const inputFile = path.join(artifacts, 'contacts.xlsx');
  await book.xlsx.writeFile(inputFile);
  await panel.locator('[data-tab=contacts]').click();
  await panel.locator('#import-file').setInputFiles(inputFile);
  await panel.waitForFunction(() => document.querySelector('#contact-count').textContent === '2');
  assert.match(await panel.locator('#import-summary').textContent(), /重复 1/);
  assert.match(await panel.locator('#import-summary').textContent(), /无效 1/);
  step('Excel imports, normalizes, deduplicates and reports invalid rows');
  const downloaded = panel.waitForEvent('download');
  await panel.locator('#export-contacts').click();
  const d = await downloaded;
  const exportPath = path.join(artifacts, 'exported.xlsx');
  await d.saveAs(exportPath);
  const roundtrip = new ExcelJS.Workbook();
  await roundtrip.xlsx.readFile(exportPath);
  assert.equal(roundtrip.worksheets[0].getCell('A2').value, '+14155550123');
  assert.equal(roundtrip.worksheets[0].getCell('D3').value, 'Demo Studio');
  assert.equal(roundtrip.worksheets[0].getRow(1).values.includes('opt_in'), false);
  step('Excel export retains phone text, custom variables without an opt-in column');
  await panel.locator('#import-file').setInputFiles(exportPath);
  await panel.locator('#import-summary').filter({ hasText: '现有重复 2' }).waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '2');
  step('Exported Excel reimports using identical schema');
  await panel.reload();
  await panel.waitForFunction(
    () => document.querySelector('#selection-count').textContent === '已选 2',
  );
  assert.equal(await panel.locator('#go-compose').isDisabled(), false);
  step('Imported selection survives closing and reopening the panel');
  await panel.locator('#contact-list-section > summary').click();
  assert.equal(await panel.locator('#contact-table').isVisible(), false);
  assert.equal(await panel.locator('#go-compose').isDisabled(), false);
  await panel.locator('#contact-list-section > summary').click();
  assert.equal(await panel.locator('#selection-count').textContent(), '已选 2');
  step('Contact list collapses without changing selection or the compose action');
  const templateDownload = panel.waitForEvent('download');
  await panel.locator('#download-template').click();
  const templateFile = await templateDownload;
  const templateBook = new ExcelJS.Workbook();
  await templateBook.xlsx.readFile(await templateFile.path());
  assert.deepEqual(templateBook.worksheets[0].getRow(1).values.slice(1), [
    'phone',
    'name',
    'message',
    'company',
  ]);
  step('Downloaded Excel template matches import/export columns');
  await panel.locator('#import-file').setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,company\nAlice,ACME'),
  });
  await panel.locator('#toast').filter({ hasText: '缺少 phone' }).waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '2');
  const formulaBook = new ExcelJS.Workbook();
  const formulaSheet = formulaBook.addWorksheet('bad');
  formulaSheet.addRow(['phone', 'name']);
  formulaSheet.addRow(['+14155550126', { formula: '1+1', result: 2 }]);
  await panel.locator('#import-file').setInputFiles({
    name: 'formula.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await formulaBook.xlsx.writeBuffer()),
  });
  await panel.locator('#toast').filter({ hasText: '不支持公式' }).waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '2');
  step('Invalid CSV and Excel formulas are rejected without altering the list');
  const malformedBook = new ExcelJS.Workbook();
  const malformedSheet = malformedBook.addWorksheet('bad');
  malformedSheet.addRow(['phone', '']);
  malformedSheet.addRow(['+14155550126', 'unnamed data']);
  await panel.locator('#import-file').setInputFiles({
    name: 'missing-header.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await malformedBook.xlsx.writeBuffer()),
  });
  await panel.locator('#toast').filter({ hasText: '表头仅支持' }).waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '2');
  step('Unnamed Excel columns with data are rejected instead of silently discarded');
  await panel.locator('#manual-details summary').click();
  await panel.locator('#manual-form [name=phone]').fill('4155550199');
  await panel.locator('#manual-form [name=name]').fill('Temporary');
  await panel.locator('#manual-form button').click();
  await panel.waitForFunction(() => document.querySelector('#contact-count').textContent === '3');
  await panel.locator('#toast').filter({ hasText: '联系人已添加并选中' }).waitFor();
  await panel.locator('#manual-form [name=phone]').fill('+14155550199');
  await panel.locator('#manual-form button').click();
  await panel.locator('#toast').filter({ hasText: '号码已存在' }).waitFor();
  assert.equal(await panel.locator('#contact-count').textContent(), '3');
  step('Manual entry applies default country code and rejects duplicate numbers');
  await panel.locator('#select-all').uncheck();
  assert.equal(await panel.locator('#go-compose').isDisabled(), true);
  await panel.locator('[data-select="+14155550199"]').check();
  assert.equal(await panel.locator('#go-compose').isDisabled(), false);
  assert.equal(
    await panel.locator('#contact-table tbody tr').count(),
    await panel.locator('#contact-table input[type=checkbox]').count(),
  );
  assert.equal(await panel.locator('[data-optin],#mark-optin,#confirm-recipients').count(), 0);
  assert.doesNotMatch(await panel.locator('#contacts').textContent(), /同意接收/);
  step('Each contact has one checkbox; selecting it alone enables editing');
  await panel.locator('[data-edit="+14155550199"]').click();
  await panel.locator('#edit-name').fill('Edited contact');
  await panel.locator('#edit-message').fill('Custom {{name}}');
  await panel.locator('#modal-confirm').click();
  await panel.locator('.contact-name').filter({ hasText: 'Edited contact' }).waitFor();
  await panel.locator('#remove-selected').click();
  await panel.locator('#modal button[value=cancel]').last().click();
  assert.equal(await panel.locator('#contact-count').textContent(), '3');
  await panel.locator('#remove-selected').click();
  await panel.locator('#modal-confirm').click();
  await panel.waitForFunction(() => document.querySelector('#contact-count').textContent === '2');
  step('Contact editing and removal confirmation work');
  await panel.locator('#contact-search').fill('missing-person');
  await panel.locator('#contact-table .empty').filter({ hasText: '未找到匹配' }).waitFor();
  await panel.locator('#contact-search').fill('Jordan');
  await panel.locator('#select-all').check();
  assert.equal(await panel.locator('#selection-count').textContent(), '已选 1');
  const csvDownload = panel.waitForEvent('download');
  await panel.locator('#export-csv').click();
  const selectedCSV = await csvDownload;
  const { parseCSV, importMatrix } = await import('../src/lib/core.js');
  const csvContacts = importMatrix(
    parseCSV(await readFile(await selectedCSV.path(), 'utf8')),
  ).contacts;
  assert.equal(csvContacts.length, 1);
  assert.equal(csvContacts[0].phone, '+14155550124');
  assert.equal(csvContacts[0].vars.company, 'Demo Studio');
  step('Search, filtered selection and selected-only CSV export preserve the same schema');
  await panel.locator('#contact-search').fill('');
  await panel.locator('#select-all').check();
  await panel.locator('#manual-details summary').click();
  await panel.locator('#toast').evaluate((el) => (el.hidden = true));
  await panel.screenshot({
    path: path.join(artifacts, 'contacts-preview.png'),
    fullPage: true,
  });
  await panel.locator('#language-picker').selectOption('en');
  await panel.screenshot({
    path: path.join(artifacts, 'contacts-en.png'),
    fullPage: true,
  });
  await panel.locator('#language-picker').selectOption('zh');
  await panel.locator('#go-compose').click();
  assert.equal(await panel.locator('#compose input[type=checkbox]').count(), 1);
  await panel.locator('#campaign-name').fill('十二月客户回访 · 示例');
  await panel.locator('#message-text').fill('[[您好|你好]] {{name}}，感谢 {{company}} 的支持！');
  await panel.locator('#preview-contact').selectOption('+14155550124');
  assert.match(await panel.locator('#message-preview').textContent(), /Jordan/);
  await panel.locator('#save-template').click();
  await panel.locator('#modal-body input').fill('客户回访');
  await panel.locator('#modal-confirm').click();
  await panel.waitForFunction(
    () => document.querySelector('#template-picker').options.length === 2,
  );
  step('Template variables, row override, random text and saved template work');
  await panel.locator('#message-text').fill('Hi {{unknown}}');
  await panel.locator('#preview-error').filter({ hasText: '缺少模板变量' }).waitFor();
  await panel.locator('#create-campaign').click();
  await panel.locator('#toast').filter({ hasText: '缺少模板变量' }).waitFor();
  let invalid = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
  assert.equal(invalid.data.campaigns.length, 0);
  await panel.locator('#template-picker').selectOption({ label: '客户回访' });
  await panel.locator('#preview-error').waitFor({ state: 'hidden' });
  step('Missing template variables block campaign creation');
  await panel.locator('#delete-template').click();
  await panel.locator('#modal-confirm').click();
  await panel.waitForFunction(
    () => document.querySelector('#template-picker').options.length === 1,
  );
  assert.match(await panel.locator('#message-text').inputValue(), /company/);
  assert.equal(await panel.locator('#delete-template').isDisabled(), true);
  step('Deleting a saved template keeps the current editor text');
  await panel.locator('#attachment-input').setInputFiles({
    name: 'empty.txt',
    mimeType: 'text/plain',
    buffer: Buffer.alloc(0),
  });
  await panel.locator('#toast').filter({ hasText: '不能添加空文件' }).waitFor();
  assert.equal(await panel.locator('.attachment').count(), 0);
  await panel.locator('#attachment-input').setInputFiles({
    name: 'too-large.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
  });
  await panel.locator('#toast').filter({ hasText: '超过 10 MB' }).waitFor();
  assert.equal(await panel.locator('.attachment').count(), 0);
  step('Empty and oversized attachments are rejected before storage');
  await panel.locator('#attachment-input').setInputFiles([
    {
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('photo fixture'),
    },
    {
      name: 'video.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('video fixture'),
    },
  ]);
  await panel.locator('#attachment-count').filter({ hasText: '2' }).waitFor();
  assert.equal(
    await panel
      .locator('.file-icon')
      .allTextContents()
      .then((x) => x.join(',')),
    'IMG,VID',
  );
  await panel.locator('#attachment-input').setInputFiles(
    Array.from({ length: 4 }, (_, i) => ({
      name: 'extra' + i + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    })),
  );
  await panel.locator('#toast').filter({ hasText: '最多 5 个附件' }).waitFor();
  assert.equal(await panel.locator('.attachment').count(), 2);
  await panel.locator('#as-document').check();
  await panel.locator('#campaign-name').fill('客户回访');
  await panel
    .locator('#message-text')
    .fill('[[您好|你好]] {{name}}，这是 {{company}} 的产品资料。');
  await panel.waitForTimeout(350);
  await panel.reload();
  await panel.locator('[data-tab=compose]').click();
  await panel.locator('.attachment strong').filter({ hasText: 'video.mp4' }).waitFor();
  assert.equal(await panel.locator('#as-document').isChecked(), true);
  assert.equal(await panel.locator('#campaign-name').inputValue(), '客户回访');
  step('Photo/video metadata, document mode, draft text and recipient selection survive reload');
  await panel.locator('[data-remove-file]').first().click();
  await panel.waitForFunction(() => document.querySelectorAll('.attachment').length === 1);
  await panel.locator('[data-remove-file]').first().click();
  await panel.waitForFunction(() => document.querySelectorAll('.attachment').length === 0);
  await panel.locator('#as-document').uncheck();
  step('Removing attachments updates draft storage and count');
  await panel.locator('#campaign-name').fill('十二月客户回访 · 示例');
  await panel.locator('#message-text').fill('[[您好|你好]] {{name}}，感谢 {{company}} 的支持！');
  await panel.locator('#preview-contact').selectOption('+14155550124');
  await panel.locator('#attachment-input').setInputFiles({
    name: '说明.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Demo attachment'),
  });
  await panel.locator('.attachment strong').filter({ hasText: '说明.txt' }).waitFor();
  await panel.locator('#toast').evaluate((el) => (el.hidden = true));
  await panel.screenshot({
    path: path.join(artifacts, 'preview.png'),
    fullPage: true,
  });
  await panel.locator('#create-campaign').click();
  await panel.locator('#queue-content [data-start]').waitFor();
  let snap = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
  let campaign = snap.data.campaigns[0];
  assert.equal(campaign.recipients.length, 2);
  assert.equal(campaign.recipients[0].text, '专属消息 Alex');
  assert.match(campaign.recipients[1].text, /Jordan/);
  assert.equal(campaign.files.length, 1);
  assert.equal(campaign.status, 'paused');
  step('Campaign freezes per-contact messages and attachments without automatically sending');
  assert.equal(await panel.locator('#queue-content .record-disclosure').getAttribute('open'), null);
  assert.equal(await panel.locator('#queue-content .recipient-records').isVisible(), false);
  assert.equal(await panel.locator('#queue-content [data-start]').isVisible(), true);
  step('Recipient logs start collapsed while activity progress and controls stay visible');
  assert.equal(await panel.locator('#message-text').inputValue(), '');
  assert.equal(await panel.locator('#attachment-count').textContent(), '0');
  step('Creating a campaign clears its old editor content and attachment draft');
  await panel.locator('#queue-content [data-start]').click();
  await panel.locator('#toast').filter({ hasText: '请先打开 WhatsApp' }).waitFor();
  step('Cannot start without a connected WhatsApp tab');
  // Network is intercepted: this page is a local test fixture, never a real WhatsApp session.
  // All HTTP is fulfilled locally or blocked above; no real WhatsApp traffic is allowed.
  const wa = await context.newPage();
  await wa.goto('https://web.whatsapp.com/');
  await panel.locator('#check-connection').click();
  await wa.waitForFunction(() => !!window.WPP);
  assert.equal(await wa.evaluate(() => window.WPPConfig.disableGoogleAnalytics), true);
  step('Locally bundled WPP library injects with analytics disabled');
  await wa.evaluate(() => {
    window.mockCalls = [];
    window.WPP = {
      isReady: true,
      conn: {
        isAuthenticated: () => true,
        isRegistered: () => true,
        isOnline: () => true,
        getMyUserId: () => 'test-account',
      },
      contact: {
        queryExists: async (id) => ({ wid: { _serialized: id } }),
        list: async () => [
          { id: { _serialized: '14155550125@c.us' }, name: 'Saved contact' },
          { id: { _serialized: '999@lid' }, name: 'Hidden' },
        ],
        getPnLidEntry: async () => ({}),
      },
      chat: {
        sendTextMessage: async (id, text) => {
          window.mockCalls.push({ kind: 'text', id, text });
          return { id: 'fake-text-' + window.mockCalls.length, ack: 1 };
        },
        sendFileMessage: async (id, data, options) => {
          window.mockCalls.push({ kind: 'file', id, data, options });
          return { id: 'fake-file-' + window.mockCalls.length, ack: 1 };
        },
      },
    };
  });
  await panel.locator('#check-connection').click();
  await panel.locator('#connection-dot.online').waitFor();
  await panel.locator('#queue-content [data-start]').click();
  // Snapshot requests are async; poll their resolved status before pressing pause.
  await expect
    .poll(
      async () => {
        const r = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
        return r.data.campaigns[0].recipients[0].status;
      },
      { timeout: 45000 },
    )
    .toBe('submitted');
  step('Real extension scripting bridge submits text + attachment against local mock only');
  await panel.locator('#queue-content [data-pause]').click();
  snap = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
  campaign = snap.data.campaigns[0];
  assert.equal(campaign.status, 'paused');
  assert.equal(campaign.recipients[1].status, 'queued');
  const calls = await wa.evaluate(() => window.mockCalls);
  assert.equal(campaign.recipients[0].status, 'submitted');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].text, '专属消息 Alex');
  assert.match(calls[1].data, /^data:text\/plain;base64,/);
  step('Pause retains exact progress and attachment content');
  await panel.reload();
  await panel.locator('[data-tab=history]').click();
  await panel.locator('.activity strong').filter({ hasText: '十二月客户回访' }).waitFor();
  step('Campaign history survives panel reload');
  const logDownload = panel.waitForEvent('download');
  await panel.locator('#history-list [data-export-log]').first().click();
  const logFile = await logDownload;
  const logRows = parseCSV(await readFile(await logFile.path(), 'utf8'));
  assert.equal(logRows.length, 3);
  assert.match(logRows[1][6], /fake-text/);
  step('History export includes actual frozen content, statuses and mock message IDs');
  await panel.locator('[data-tab=contacts]').click();
  await panel.locator('#wa-import').click();
  await panel.waitForFunction(() => document.querySelector('#contact-count').textContent === '3');
  snap = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
  assert.equal(snap.data.contacts.find((c) => c.phone === '+14155550125').name, 'Saved contact');
  step('Saved WA contacts import skips hidden IDs and uses the same selection flow');
  const large = await panel.evaluate(async () => {
    const contacts = Array.from({ length: 61 }, (_, i) => ({
      id: '+' + (14155550200 + i),
      phone: '+' + (14155550200 + i),
      name: i === 0 ? '<img src=x onerror=alert(1)>' : 'Person ' + i,
      message: '',
      opt_in: false,
      vars: {},
    }));
    await chrome.runtime.sendMessage({ type: 'save-contacts', contacts });
    // Model an existing user database with legacy opt_in=false values.
    const db = await import('./lib/db.js');
    await db.setKV('contacts', contacts);
    const r = await chrome.runtime.sendMessage({
      type: 'create',
      campaign: {
        name: '分页测试',
        template: 'Hi {{name}}',
        files: [],
        contactIds: contacts.map((c) => c.id),
      },
    });
    if (!r.ok) throw new Error(r.error);
    return r.data;
  });
  assert.equal(large.recipients.length, 61);
  step('Existing opt_in=false records can create an activity using selection alone');
  await panel.locator('[data-tab=history]').click();
  await panel.locator(`[data-view="${large.id}"]`).click();
  await panel.locator(`[data-open-queue="${large.id}"]`).click();
  await wa.evaluate(() => {
    const original = window.WPP.contact.queryExists;
    window.WPP.contact.queryExists = async (id) =>
      id === '14155550200@c.us' ? null : original(id);
  });
  await panel.locator('#queue-content [data-start]').click();
  await expect
    .poll(async () => {
      const result = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
      const current = result.data.campaigns.find((c) => c.id === large.id);
      return [current.status, current.recipients[0].status, current.recipients[1].status];
    })
    .toEqual(['running', 'failed', 'queued']);
  await panel.locator('#queue-content [data-pause]').click();
  let queueAfterError = await panel.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'snapshot' }),
  );
  let failedCampaign = queueAfterError.data.campaigns.find((c) => c.id === large.id);
  assert.equal(failedCampaign.status, 'paused');
  assert.equal(failedCampaign.recipients[0].status, 'failed');
  assert.equal(failedCampaign.recipients[1].status, 'queued');
  await wa.evaluate(() => {
    window.WPP.contact.queryExists = async (id) => ({ wid: { _serialized: id } });
  });
  step('A recipient-level error is marked failed and the queue moves to the next contact');
  await panel.locator('#queue-content .record-disclosure > summary').click();
  assert.equal(await panel.locator('#queue-content tbody tr').count(), 50);
  assert.equal(await panel.locator('#queue-content img').count(), 0);
  await panel.locator('#queue-content [data-record-page="1"]').click();
  assert.equal(await panel.locator('#queue-content tbody tr').count(), 11);
  step('Large recipient lists paginate and imported markup remains plain text');
  const records = panel.locator('#queue-content .recipient-records');
  for (const view of ['queue', 'history']) {
    await panel.locator(`[data-tab=${view}]`).click();
    const disclosure = panel.locator(
      `#${view === 'queue' ? 'queue-content' : 'history-detail'} .record-disclosure`,
    );
    if (!(await disclosure.evaluate((el) => el.open)))
      await disclosure.locator(':scope > summary').click();
    const metrics = await panel
      .locator(`#${view === 'queue' ? 'queue-content' : 'history-detail'} .recipient-records`)
      .evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        scrollable: el.scrollHeight > el.clientHeight,
        header: getComputedStyle(el.querySelector('th')).position,
      }));
    assert.ok(metrics.height <= 280, `${view} log exceeds its height limit`);
    assert.equal(metrics.scrollable, true);
    assert.equal(metrics.header, 'sticky');
  }
  await panel.locator('[data-tab=queue]').click();
  await records
    .locator('details')
    .nth(3)
    .evaluate((el) => {
      el.open = true;
    });
  const position = await records.evaluate((el) => {
    el.scrollTop = 180;
    return el.scrollTop;
  });
  await panel.evaluate(async (id) => {
    const db = await import('./lib/db.js');
    const c = await db.get('campaigns', id);
    c.reason = '队列布局检查';
    await db.put('campaigns', c);
    await chrome.runtime.sendMessage({ event: 'state-changed' }).catch(() => {});
  }, large.id);
  await panel.locator('#queue-content .notice').filter({ hasText: '队列布局检查' }).waitFor();
  assert.ok(Math.abs((await records.evaluate((el) => el.scrollTop)) - position) <= 1);
  assert.equal(await records.locator('details').nth(3).getAttribute('open'), '');
  await records
    .locator('details')
    .nth(3)
    .evaluate((el) => {
      el.open = false;
    });
  await records.evaluate((el) => {
    el.scrollTop = 0;
  });
  await panel.locator('#toast').evaluate((el) => {
    el.hidden = true;
  });
  await panel.screenshot({
    path: path.join(artifacts, 'queue-compact-zh.png'),
    fullPage: true,
  });
  await panel.locator('#language-picker').selectOption('en');
  await panel.screenshot({
    path: path.join(artifacts, 'queue-compact-en.png'),
    fullPage: true,
  });
  await panel.locator('#language-picker').selectOption('zh');
  step(
    'Queue and history logs stay compact, scroll internally and preserve expanded details on refresh',
  );
  await panel.locator('#queue-content .record-disclosure > summary').click();
  await panel.locator('#language-picker').selectOption('en');
  assert.equal(await records.isVisible(), false);
  assert.equal(
    await panel.locator('#queue-content .record-disclosure .when-closed').textContent(),
    'Expand',
  );
  await panel.locator('[data-tab=history]').click();
  await panel.locator('#history-list-section > summary').click();
  assert.equal(await panel.locator('#history-list').isVisible(), false);
  await panel.locator('#history-list-section > summary').click();
  await panel.locator('[data-tab=queue]').click();
  assert.equal(await records.isVisible(), false);
  await panel.locator('#queue-content .record-disclosure > summary').click();
  await panel.locator('#language-picker').selectOption('zh');
  step('Queue collapse survives language changes and navigation; activity history can also fold');
  await panel.evaluate(async (id) => {
    const db = await import('./lib/db.js');
    const c = await db.get('campaigns', id);
    c.status = 'running';
    c.nextAt = null;
    c.account = 'test-account';
    c.recipients[0].status = 'sending';
    await db.put('campaigns', c);
  }, large.id);
  const swSession = await context.newCDPSession(panel);
  await swSession.send('ServiceWorker.enable');
  await swSession.send('ServiceWorker.stopAllWorkers');
  let recovered;
  for (let i = 0; i < 10; i++) {
    try {
      recovered = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
      if (recovered?.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const restored = recovered.data.campaigns.find((c) => c.id === large.id);
  assert.equal(restored.status, 'running');
  assert.equal(restored.recipients[0].status, 'uncertain');
  await expect
    .poll(async () => {
      const result = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'snapshot' }));
      const current = result.data.campaigns.find((c) => c.id === large.id);
      return [current.status, current.recipients[0].status, current.recipients[1].status];
    })
    .toEqual(['running', 'uncertain', 'submitted']);
  assert.equal((await wa.evaluate(() => window.mockCalls)).length, 3);
  step('Actual service-worker restart marks the interrupted row uncertain and continues the queue');
  await panel.locator('[data-tab=queue]').click();
  await panel.locator('#queue-content [data-record-page="-1"]').click();
  await panel.locator('#queue-content [data-pause]').waitFor();
  await panel.locator('#queue-content [data-resolve][data-resolution=skipped]').waitFor();
  await panel.locator('#queue-content [data-resolve][data-resolution=skipped]').click();
  await panel.locator('#modal-confirm').click();
  assert.equal((await wa.evaluate(() => window.mockCalls)).length, 3);
  step('Reviewing an interrupted row never resubmits it or blocks later queue entries');
  await panel.locator('#queue-content [data-cancel]').click();
  await panel.locator('#modal-confirm').click();
  await panel.locator('#queue-content .badge.cancelled').waitFor();
  step('Cancelling an activity skips queued recipients without submitting');
  await panel.locator('[data-tab=history]').click();
  await panel.locator(`[data-delete-campaign="${large.id}"]`).click();
  await panel.locator('#modal-confirm').click();
  await panel.locator(`[data-delete-campaign="${large.id}"]`).waitFor({ state: 'detached' });
  assert.equal((await wa.evaluate(() => window.mockCalls)).length, 3);
  step('Deleting local activity history leaves message adapter untouched');
  await panel.locator('[data-tab=settings]').click();
  await panel.locator('#delete-unused-files').click();
  await panel.locator('#toast').filter({ hasText: '清理了 2 个' }).waitFor();
  const fileCount = await panel.evaluate(async () => {
    const db = await import('./lib/db.js');
    return (await db.all('files')).length;
  });
  assert.equal(fileCount, 1);
  step('Attachment cleanup preserves files referenced by campaign history');
  await panel.locator('[data-tab=compose]').click();
  await panel.locator('#campaign-name').fill('Do not translate 中文');
  await panel.locator('#message-text').fill('原文 {{name}} — keep me');
  await panel.waitForTimeout(350);
  await panel.locator('#language-picker').selectOption('en');
  assert.equal(await panel.locator('html').getAttribute('lang'), 'en');
  assert.equal(await panel.locator('#compose h1').textContent(), 'Edit message');
  assert.equal(await panel.locator('#message-text').inputValue(), '原文 {{name}} — keep me');
  assert.equal(await panel.locator('#campaign-name').inputValue(), 'Do not translate 中文');
  step('Switching to English translates controls while preserving user messages and names');
  await panel.locator('[data-tab=contacts]').click();
  assert.equal(
    await panel
      .locator('#select-all')
      .locator('..')
      .textContent()
      .then((s) => s.trim()),
    'Select all filtered results',
  );
  assert.equal(
    await panel.locator('#contact-search').getAttribute('placeholder'),
    'Search name or number',
  );
  await panel.locator('#toast').evaluate((el) => (el.hidden = true));
  await panel.locator('[data-select]').nth(1).check();
  await panel.locator('[data-tab=settings]').click();
  assert.equal(
    await panel.locator('#settings-form h2').first().textContent(),
    'Numbers and time zone',
  );
  await panel.locator('[data-tab=history]').click();
  assert.equal(
    await panel.locator('#history-list [data-export-log]').first().textContent(),
    'Export log',
  );
  await panel.locator('[data-tab=compose]').click();
  await panel.locator('#message-text').fill('{{unknown}}');
  await panel.locator('#preview-contact').selectOption({ index: 0 });
  await panel
    .locator('#preview-error')
    .filter({ hasText: 'Missing template variable: unknown' })
    .waitFor();
  await panel.locator('.field-help summary').click();
  assert.doesNotMatch(await panel.locator('.field-help p').textContent(), /[\u3400-\u9fff]/u);
  step('English includes placeholders, settings, history and validation errors');
  await panel.reload();
  await panel.locator('#contacts h1').filter({ hasText: 'Contacts' }).waitFor();
  assert.equal(await panel.locator('#language-picker').inputValue(), 'en');
  step('Language selection persists after reopening the panel');
  await panel.locator('[data-tab=compose]').click();
  await panel.locator('#message-text').fill('Hello {{name}}, here is your update.');
  await panel.locator('#campaign-name').fill('Customer update');
  await panel.locator('#toast').evaluate((el) => (el.hidden = true));
  await panel.screenshot({
    path: path.join(artifacts, 'message-en.png'),
    fullPage: true,
  });
  for (const width of [320, 360, 450, 800]) {
    await panel.setViewportSize({ width, height: 1000 });
    for (const view of ['contacts', 'compose', 'queue', 'history', 'settings']) {
      await panel.locator(`[data-tab=${view}]`).click();
      assert.equal(
        await panel.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${view} English overflow at ${width}`,
      );
      if (view === 'queue')
        assert.ok(
          await panel
            .locator('#queue-content .recipient-records')
            .evaluate((el) => el.getBoundingClientRect().height <= 280),
        );
    }
  }
  step('English layout fits 320, 360, 450 and 800 px widths');
  for (const width of [320, 450, 800]) {
    await panel.setViewportSize({ width, height: 1000 });
    await panel.locator('[data-tab=compose]').click();
    const editor = await panel.locator('.compose-editor').boundingBox();
    const preview = await panel.locator('.preview-card').boundingBox();
    assert.ok(preview.y >= editor.y + editor.height, `Preview must be below editor at ${width}px`);
    assert.ok(Math.abs(preview.x - editor.x) <= 1);
  }
  await panel.locator('[data-tab=settings]').click();
  step('Message editing and preview stay vertically stacked at narrow and wide widths');
  await panel.locator('#language-picker').selectOption('zh');
  assert.equal(await panel.locator('#settings h1').textContent(), '设置');
  await panel.locator('[data-tab=contacts]').click();
  assert.equal(
    await panel.locator('#contact-search').getAttribute('placeholder'),
    '搜索姓名或号码',
  );
  step('Switching back restores Chinese labels');
  for (const width of [320, 360, 450, 800]) {
    await panel.setViewportSize({ width, height: 1000 });
    for (const view of ['contacts', 'compose', 'queue', 'history', 'settings']) {
      await panel.locator(`[data-tab=${view}]`).click();
      assert.equal(
        await panel.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${view} overflow at ${width}`,
      );
    }
  }
  step('All five views fit 320, 360, 450 and 800 px widths');
  assert.deepEqual(errors, []);
  step('No browser page errors');
  assert.deepEqual(blockedRequests, []);
  step('No unexpected network requests; all WhatsApp pages were local fixtures');
  await writeFile(
    path.join(artifacts, 'ui-result.json'),
    JSON.stringify(
      {
        passed: true,
        browser: executable,
        checks,
        pageErrors: errors,
        realWhatsAppSent: false,
        blockedRequests,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        passed: checks.length,
        pageErrors: errors,
        realWhatsAppSent: false,
        blockedRequests,
      },
      null,
      2,
    ),
  );
} finally {
  await context.close();
}
