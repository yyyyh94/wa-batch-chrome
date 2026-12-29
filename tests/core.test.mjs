import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  parseCSV,
  writeCSV,
  importMatrix,
  exportMatrix,
  renderTemplate,
  validateSettings,
  DEFAULT_SETTINGS,
  randomDelay,
  progress,
  localDay,
} from '../src/lib/core.js';
test('normalizes international and national phone numbers', () => {
  assert.equal(normalizePhone('00 44 7700 900123'), '+447700900123');
  assert.equal(normalizePhone('13800138000', '86'), '+8613800138000');
  assert.equal(normalizePhone('+1 (415) 555-0123', '86'), '+14155550123');
  assert.equal(normalizePhone('8613800138000', '86'), '+8613800138000');
  for (const input of [
    '1.38E+10',
    '++8613800138000',
    'abc',
    '01234567',
    '123',
    '+1234567890123456',
  ])
    assert.throws(() => normalizePhone(input));
});
test('CSV parses quotes, commas, CRLF and embedded paragraphs', () => {
  assert.deepEqual(parseCSV('\uFEFFphone,message\r\n+14155550123,"hello,\n""Alex"""'), [
    ['phone', 'message'],
    ['+14155550123', 'hello,\n"Alex"'],
  ]);
  assert.throws(() => parseCSV('a,"unterminated'));
  assert.throws(() => parseCSV('a,"bad"x'));
});
test('contact export/import preserves custom columns, messages and formula-safe text', () => {
  const contacts = [
    {
      phone: '+14155550123',
      name: '=SUM(A1)',
      message: 'hello,\n"friend"',
      opt_in: true,
      vars: { company: '@example', city: '上海', opt_in: 'no' },
    },
    {
      phone: '+447700900123',
      name: 'Alex',
      message: '',
      opt_in: false,
      vars: { company: 'ACME', city: 'London' },
    },
  ];
  const out = importMatrix(parseCSV(writeCSV(exportMatrix(contacts))));
  assert.equal(out.errors.length, 0);
  assert.equal(out.contacts[0].name, '=SUM(A1)');
  assert.equal(out.contacts[0].phone, contacts[0].phone);
  assert.equal(out.contacts[0].message, contacts[0].message);
  assert.equal(out.contacts[0].vars.company, '@example');
  assert.equal(Object.hasOwn(out.contacts[0], 'opt_in'), false);
  assert.equal(exportMatrix(contacts)[0].includes('opt_in'), false);
});
test('import deduplicates normalized numbers and reports row errors', () => {
  const result = importMatrix([
    ['phone', 'name', 'opt_in'],
    ['+1 415 555 0123', 'A', 'yes'],
    ['+14155550123', 'B', 'no'],
    ['garbage', 'C', 'yes'],
  ]);
  assert.equal(result.contacts.length, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.errors[0].row, 4);
  assert.throws(() => importMatrix([['name'], ['Alex']]));
  assert.throws(() => importMatrix([['phone', 'phone']]));
});
test('Chinese and legacy opt-in headers import without requiring permission fields', () => {
  const r = importMatrix([
    ['电话号码', '姓名', '自定义消息', '同意接收'],
    ['+8613800138000', '李', '你好', '否'],
    ['+8613800138001', '王', '', ''],
  ]);
  assert.equal(r.contacts.length, 2);
  assert.equal(r.contacts[0].name, '李');
  assert.equal(Object.hasOwn(r.contacts[0], 'opt_in'), false);
  assert.equal(Object.hasOwn(r.contacts[0].vars, 'opt_in'), false);
  assert.deepEqual(exportMatrix(r.contacts)[0], ['phone', 'name', 'message']);
});
test('custom messages override shared templates and random alternatives are bounded', () => {
  const c = { name: 'Alex', phone: '+14155550123', vars: { company: 'ACME' }, message: '' };
  assert.equal(
    renderTemplate('[[Hi|Hello]] {{name}} from {{company}}', c, () => 0.99),
    'Hello Alex from ACME',
  );
  assert.equal(
    renderTemplate('unused', { ...c, message: 'custom {{phone}}' }),
    'custom +14155550123',
  );
  assert.throws(() => renderTemplate('{{missing}}', c));
  assert.throws(() => renderTemplate('[[broken', c));
});
test('strategy validation and delay bounds', () => {
  assert.equal('maxFailures' in DEFAULT_SETTINGS, false);
  assert.equal('maxFailures' in validateSettings({ ...DEFAULT_SETTINGS, maxFailures: 2 }), false);
  assert.equal(
    randomDelay(DEFAULT_SETTINGS, () => 0),
    45000,
  );
  assert.equal(
    randomDelay(DEFAULT_SETTINGS, () => 0.999999),
    90000,
  );
  assert.throws(() => validateSettings({ minDelay: 1 }));
  assert.throws(() => validateSettings({ maxDelay: 30 }));
  assert.throws(() => validateSettings({ timezone: 'bogus' }));
  assert.throws(() => validateSettings({ dailyLimit: 0 }));
});
test('progress distinguishes submitted, uncertain, failed and pending', () => {
  const p = progress({
    recipients: ['submitted', 'uncertain', 'failed', 'queued', 'sending', 'skipped'].map(
      (status) => ({ status }),
    ),
  });
  assert.equal(p.total, 6);
  assert.equal(p.done, 4);
  assert.equal(p.percent, 67);
  assert.equal(p.submitted, 1);
});
test('daily quotas use configured timezone', () => {
  assert.equal(localDay(Date.parse('2026-12-01T16:01:00Z'), 'Asia/Shanghai'), '2026-12-02');
  assert.equal(localDay(Date.parse('2026-12-01T16:01:00Z'), 'UTC'), '2026-12-01');
});
test('expanded template content cannot bypass message length limit', () => {
  assert.throws(
    () =>
      renderTemplate('{{company}}'.repeat(20), {
        name: 'A',
        phone: '+14155550123',
        vars: { company: 'x'.repeat(1000) },
      }),
    /10,000/,
  );
});
test('CSV column limit matches Excel column limit', () => {
  const headers = ['phone', ...Array.from({ length: 100 }, (_, i) => 'var' + i)];
  assert.throws(() => importMatrix([headers]), /100 列/);
});
