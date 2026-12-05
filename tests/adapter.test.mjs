import test from 'node:test';
import assert from 'node:assert/strict';
import { pageOperation } from '../src/lib/whatsapp.js';
function mock() {
  const calls = [];
  globalThis.window = {
    WPP: {
      isReady: true,
      conn: {
        isAuthenticated: () => true,
        isRegistered: () => true,
        getMyUserId: () => 'me',
        isOnline: () => true,
      },
      contact: { queryExists: async () => ({ wid: { _serialized: '14155550123@c.us' } }) },
      chat: {
        sendTextMessage: async (...args) => {
          calls.push(['text', ...args]);
          return { id: 'text-id', ack: 1 };
        },
        sendFileMessage: async (...args) => {
          calls.push(['file', ...args]);
          return { id: 'file-id', ack: 1 };
        },
      },
    },
  };
  return calls;
}
test('adapter submits text then image/video/document with valid local API options', async () => {
  const calls = mock();
  const result = await pageOperation('send', {
    account: 'me',
    phone: '+14155550123',
    text: 'Hello',
    files: [
      { name: 'a.png', type: 'image/png', data: 'data:image/png;base64,AA==' },
      { name: 'b.mp4', type: 'video/mp4', data: 'data:video/mp4;base64,AA==' },
      { name: 'c.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,AA==' },
    ],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.ids, ['text-id', 'file-id', 'file-id', 'file-id']);
  assert.equal(calls[1][3].type, 'image');
  assert.equal(calls[2][3].type, 'video');
  assert.equal(calls[3][3].type, 'document');
  assert.equal(calls[0][3].waitForAck, true);
});
test('partial text/media failure is uncertain rather than retryable', async () => {
  mock();
  window.WPP.chat.sendFileMessage = async () => {
    throw new Error('upload failed');
  };
  const result = await pageOperation('send', {
    account: 'me',
    phone: '+14155550123',
    text: 'Hello',
    files: [{ type: 'image/png', name: 'a', data: 'x' }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.uncertain, true);
  assert.deepEqual(result.ids, ['text-id']);
});
test('unregistered number fails before any submission', async () => {
  const calls = mock();
  window.WPP.contact.queryExists = async () => null;
  const r = await pageOperation('send', { account: 'me', phone: '+14155550123', text: 'Hello' });
  assert.equal(r.uncertain, false);
  assert.equal(calls.length, 0);
});
test('contact export skips hidden numbers and groups and deduplicates', async () => {
  mock();
  window.WPP.contact.list = async () => [
    { id: { _serialized: '14155550123@c.us' }, name: 'Alex' },
    { id: { _serialized: '111@lid' }, name: 'Hidden' },
    { id: { _serialized: '123@g.us' } },
    { id: { _serialized: '14155550123@c.us' } },
  ];
  window.WPP.contact.getPnLidEntry = async () => ({});
  const r = await pageOperation('contacts');
  assert.equal(r.contacts.length, 1);
  assert.equal(r.hidden, 2);
  assert.equal(r.contacts[0].phone, '+14155550123');
});
