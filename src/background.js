import { all, get, put, getKV, setKV, remove } from './lib/db.js';
import {
  DEFAULT_SETTINGS,
  validateSettings,
  normalizePhone,
  renderTemplate,
  progress,
  localDay,
} from './lib/core.js';
import { QueueEngine } from './lib/engine.js';
import { whatsapp } from './lib/whatsapp.js';

const notify = () => chrome.runtime.sendMessage({ event: 'state-changed' }).catch(() => {});
const repo = {
  list: () => all('campaigns'),
  get: (id) => get('campaigns', id),
  save: (c) => put('campaigns', c),
  quota: (d) => getKV('quota:' + d, 0),
  setQuota: (d, n) => setKV('quota:' + d, n),
};
const engine = new QueueEngine({
  repo,
  adapter: whatsapp,
  schedule: (when) => chrome.alarms.create('wa-batch-tick', { when }),
  notify,
});
const ready = engine.recover();
chrome.runtime.onStartup.addListener(() => {
  ready.catch(console.error);
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'wa-batch-tick' || alarm.name === 'wa-batch-recovery') {
    try {
      await ready;
      if (alarm.name === 'wa-batch-recovery') await engine.recover();
      await engine.tick();
    } catch (error) {
      console.error('队列异常，稍后尝试跳过当前记录继续恢复', error);
      await chrome.alarms.create('wa-batch-recovery', { delayInMinutes: 1 });
    }
  }
});

async function handle(msg) {
  await ready;
  switch (msg.type) {
    case 'snapshot': {
      const settings = await getKV('settings', DEFAULT_SETTINGS),
        campaigns = (await all('campaigns')).sort((a, b) => b.createdAt - a.createdAt);
      return {
        settings,
        contacts: await getKV('contacts', []),
        templates: await getKV('templates', []),
        campaigns,
        quota: await repo.quota(localDay(Date.now(), settings.timezone)),
      };
    }
    case 'check':
      return whatsapp.check();
    case 'open-whatsapp': {
      const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
      if (tabs.length) await chrome.tabs.update(tabs[0].id, { active: true });
      else await chrome.tabs.create({ url: 'https://web.whatsapp.com/' });
      return true;
    }
    case 'get-wa-contacts':
      return whatsapp.contacts();
    case 'save-contacts': {
      if (!Array.isArray(msg.contacts) || msg.contacts.length > 10000)
        throw new Error('联系人数量超限');
      const seen = new Set();
      const contacts = msg.contacts.map((c) => {
        const phone = normalizePhone(c.phone);
        if (seen.has(phone)) throw new Error('联系人号码重复');
        seen.add(phone);
        const { opt_in: legacyOptIn, ...fields } = c;
        const { opt_in: legacyVariable, ...vars } = c.vars || {};
        return {
          ...fields,
          id: phone,
          phone,
          name: String(c.name || '').slice(0, 300),
          message: String(c.message || '').slice(0, 10000),
          vars,
        };
      });
      await setKV('contacts', contacts);
      notify();
      return true;
    }
    case 'save-settings': {
      const settings = validateSettings(msg.settings);
      await setKV('settings', settings);
      return settings;
    }
    case 'save-templates': {
      if (!Array.isArray(msg.templates) || msg.templates.length > 100)
        throw new Error('最多保存 100 个模板');
      await setKV('templates', msg.templates);
      return true;
    }
    case 'create': {
      const input = msg.campaign,
        settings = validateSettings(await getKV('settings', DEFAULT_SETTINGS));
      if (!input) throw new Error('缺少活动内容');
      const ids = new Set(input.contactIds || []),
        contacts = (await getKV('contacts', [])).filter((c) => ids.has(c.id));
      if (!contacts.length) throw new Error('请先选择联系人');
      if (contacts.length !== ids.size) throw new Error('联系人列表发生变化，请重新核对');
      const files = [];
      let size = 0;
      for (const ref of input.files || []) {
        const f = await get('files', ref.id);
        if (!f) throw new Error('找不到附件');
        size += f.blob.size;
        if (f.blob.size > 10 * 1024 * 1024 || size > 20 * 1024 * 1024)
          throw new Error('附件大小超限');
        files.push({
          id: f.id,
          name: f.name,
          type: f.type,
          size: f.blob.size,
          mode: ref.mode === 'document' ? 'document' : 'auto',
        });
      }
      if (files.length > 5) throw new Error('每个活动最多 5 个附件');
      const recipients = contacts.map((c) => {
        const text = renderTemplate(input.template, c);
        if (!text && !files.length) throw new Error(`${c.phone} 没有消息或附件`);
        return {
          id: crypto.randomUUID(),
          phone: c.phone,
          name: c.name,
          text,
          status: 'queued',
          ids: [],
        };
      });
      const campaign = {
        id: crypto.randomUUID(),
        name: String(input.name || '未命名活动').slice(0, 100),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: 'paused',
        reason: '已创建，等待开始',
        template: String(input.template || ''),
        files,
        recipients,
        settings,
        nextAt: null,
      };
      await put('campaigns', campaign);
      await setKV('draft', null);
      notify();
      return campaign;
    }
    case 'start':
      await engine.start(msg.id);
      return true;
    case 'pause':
      await engine.pause(msg.id);
      return true;
    case 'cancel':
      await engine.cancel(msg.id);
      return true;
    case 'resolve':
      await engine.resolve(msg.id, msg.rowId, msg.status);
      return true;
    case 'delete-campaign': {
      const c = await get('campaigns', msg.id);
      if (c?.status === 'running' || c?.recipients.some((r) => r.status === 'sending'))
        throw new Error('请先停止活动');
      await remove('campaigns', msg.id);
      // Files are shared by drafts/history; only clear explicitly through the library UI.
      notify();
      return true;
    }
    default:
      throw new Error('未知操作');
  }
}
// Serialize commands, but keep pause responsive while an alarm sends one recipient.
let commands = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id || msg.event) return false;
  commands = commands.catch(() => {}).then(() => handle(msg));
  commands.then(
    (data) => respond({ ok: true, data }),
    (e) => respond({ ok: false, error: e.message }),
  );
  return true;
});
