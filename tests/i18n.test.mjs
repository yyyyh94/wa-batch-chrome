import test from 'node:test';
import assert from 'node:assert/strict';
import { t, setLanguage, resolveLanguage } from '../src/lib/i18n.js';
import { EN } from '../src/lib/translations.js';

test('language resolution respects a valid saved choice and otherwise follows the browser', () => {
  assert.equal(resolveLanguage('en', 'zh-CN'), 'en');
  assert.equal(resolveLanguage('zh', 'en-US'), 'zh');
  assert.equal(resolveLanguage('bad', 'zh-TW'), 'zh');
  assert.equal(resolveLanguage(null, 'fr-FR'), 'en');
});
test('both languages preserve interpolated names and message placeholders', () => {
  setLanguage('en');
  assert.equal(t('已选 {0}', 3), 'Selected: 3');
  assert.equal(
    t('消息 ID：{0}', '${secret} {{name}} 中文'),
    'Message IDs: ${secret} {{name}} 中文',
  );
  setLanguage('zh');
  assert.equal(t('已选 {0}', 3), '已选 3');
});
test('English translates static markup and attributes before inserting escaped user data', () => {
  setLanguage('en');
  assert.equal(
    t('<label>姓名<input placeholder="可选" value="{0}"></label>', '&lt;张&gt;'),
    '<label>Name<input placeholder="Optional" value="&lt;张&gt;"></label>',
  );
  assert.equal(t('缺少模板变量：company'), 'Missing template variable: company');
  assert.equal(t('队列中断：保存失败'), 'Queue interrupted: Could not save data');
  setLanguage('zh');
});
test('English catalog preserves every numbered parameter and user template variable', () => {
  const tokens = (s) => [...s.matchAll(/\{\d+\}|\{\{[^{}]+\}\}/g)].map((m) => m[0]).sort();
  for (const [source, value] of Object.entries(EN))
    assert.deepEqual(tokens(value), tokens(source), source);
});
test('formatted help text translates even when HTML wraps lines', () => {
  setLanguage('en');
  const source='可使用导入表格的任意自定义列作为变量，例如 {{company}}。联系人 message\n  列有内容时，会覆盖这里的消息。随机文本在创建活动时固定。';
  assert.equal(/[\u3400-\u9fff]/u.test(t(source)),false);
  assert.ok(t(source).includes('{{company}}'));
  setLanguage('zh');
});
