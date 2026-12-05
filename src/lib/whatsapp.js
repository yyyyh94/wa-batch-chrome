import { get } from './db.js';
import { installWhatsAppRuntime } from './wa-runtime.js';

// Functions executed in MAIN are self-contained. No DOM selectors or page message bridges.
export async function pageOperation(action, payload = {}) {
  const W = window.WPP;
  if (!W?.isReady) return { ready: false, message: 'WhatsApp 适配器正在加载，请稍后重新检测' };
  if (!W.conn.isAuthenticated() || !W.conn.isRegistered())
    return { ready: false, message: '请在 WhatsApp Web 扫码登录' };
  const account = String(W.conn.getMyUserId() || '');
  if (!account) return { ready: false, message: '无法确认当前发送账号' };
  if (action === 'check') return { ready: true, account, message: '已连接 WhatsApp Web' };
  if (action === 'contacts') {
    const list = await W.contact.list({ onlyMyContacts: true });
    const result = [],
      seen = new Set();
    let hidden = 0;
    for (const c of list) {
      let id = c.id?._serialized || '';
      if (id.endsWith('@lid')) {
        try {
          id = (await W.contact.getPnLidEntry(id)).phoneNumber?._serialized || '';
        } catch {
          id = '';
        }
      }
      if (!/^\d{8,15}@c\.us$/.test(id)) {
        hidden++;
        continue;
      }
      const phone = '+' + id.split('@')[0];
      if (seen.has(phone)) continue;
      seen.add(phone);
      result.push({
        phone,
        name: c.name || c.pushname || c.shortName || '',
        message: '',
        vars: {},
      });
    }
    return { contacts: result, hidden };
  }
  if (action === 'send') {
    if (account !== payload.account)
      return { ok: false, uncertain: false, error: '发送账号发生变化，请重新创建活动' };
    if (!W.conn.isOnline()) return { ok: false, uncertain: false, error: 'WhatsApp 当前离线' };
    let submitted = false;
    const ids = [];
    try {
      const exists = await W.contact.queryExists(payload.phone.replace(/\D/g, '') + '@c.us');
      if (!exists) return { ok: false, uncertain: false, error: '该号码未注册 WhatsApp' };
      const chat = exists.wid?._serialized || String(exists.wid);
      if (payload.text) {
        submitted = true;
        const r = await W.chat.sendTextMessage(chat, payload.text, {
          waitForAck: true,
          linkPreview: false,
        });
        if (!r?.id || r.ack < 0) throw new Error('文本未返回有效提交结果');
        ids.push(r.id);
      }
      for (const file of payload.files || []) {
        submitted = true;
        const type =
          file.mode === 'document'
            ? 'document'
            : file.type.startsWith('image/')
              ? 'image'
              : file.type.startsWith('video/')
                ? 'video'
                : 'document';
        const r = await W.chat.sendFileMessage(chat, file.data, {
          type,
          filename: file.name,
          mimetype: file.type,
          waitForAck: true,
        });
        if (!r?.id || r.ack < 0) throw new Error('附件未返回有效提交结果');
        ids.push(r.id);
      }
      return { ok: true, ids };
    } catch (e) {
      return { ok: false, uncertain: submitted, ids, error: String(e?.message || e).slice(0, 400) };
    }
  }
  throw new Error('不支持的操作');
}
const injectLocks = new Map();
async function findTab() {
  const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
  if (!tabs.length) throw new Error('请先打开 WhatsApp Web 并登录');
  return tabs.find((t) => t.active) || tabs[0];
}
async function ensure(tabId) {
  const [probe] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => ({ injected: !!window.WPP }),
  });
  if (probe.result?.injected) return;
  if (!injectLocks.has(tabId)) {
    injectLocks.set(
      tabId,
      chrome.scripting
        .executeScript({ target: { tabId }, world: 'MAIN', func: installWhatsAppRuntime })
        .finally(() => injectLocks.delete(tabId)),
    );
  }
  try {
    await injectLocks.get(tabId);
  } catch (error) {
    throw new Error(
      '无法初始化 WhatsApp 连接。请在扩展管理页重新加载插件，再刷新 WhatsApp 页面。详情：' +
        String(error.message || error),
    );
  }
}
async function run(action, payload) {
  const tab = await findTab();
  await ensure(tab.id);
  let timer;
  const execution = chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: pageOperation,
    args: [action, payload || {}],
  });
  const [response] = await Promise.race([
    execution,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('等待 WhatsApp 响应超时；请核对聊天中的实际结果')),
        90000,
      );
    }),
  ]).finally(() => clearTimeout(timer));
  if (!response?.result) throw new Error('页面未返回结果，可能已关闭或刷新');
  return response.result;
}
function dataURL(blob) {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
  });
}
export const whatsapp = {
  async check() {
    try {
      return await run('check');
    } catch (e) {
      return { ready: false, message: e.message };
    }
  },
  contacts: () => run('contacts'),
  async send(row, refs, account) {
    const files = [];
    for (const ref of refs || []) {
      const file = await get('files', ref.id);
      if (!file) return { ok: false, uncertain: false, error: '附件已丢失，无法发送' };
      files.push({ ...ref, data: await dataURL(file.blob) });
    }
    return run('send', { phone: row.phone, text: row.text, files, account });
  },
};
