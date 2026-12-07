import {
  t,
  getLanguage,
  setLanguage,
  bindStaticTranslations,
  resolveLanguage,
} from './lib/i18n.js';
import {
  parseCSV,
  writeCSV,
  importMatrix,
  exportMatrix,
  renderTemplate,
  normalizePhone,
  progress,
  STATUS_LABELS,
} from './lib/core.js';
import { getKV, setKV, put, all, remove } from './lib/db.js';
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
let state = { contacts: [], campaigns: [], templates: [], settings: {} },
  selected = new Set(),
  fileRefs = [],
  activeTab = 'contacts',
  activeCampaignId = null,
  historyId = null,
  page = 0,
  toastTimer,
  draftTimer;
let lastImportErrors = [];
const recordPages = new Map();
const recordListStates = new Map();
setLanguage(resolveSavedLanguage());
function resolveSavedLanguage() {
  try {
    return resolveLanguage(localStorage.getItem('wa-batch-language'), navigator.language);
  } catch {
    return getLanguage();
  }
}
const applyStaticLanguage = bindStaticTranslations();
applyStaticLanguage();
$('#language-picker').value = getLanguage();
$('#language-picker').addEventListener('change', async (e) => {
  setLanguage(e.target.value);
  localStorage.setItem('wa-batch-language', getLanguage());
  applyStaticLanguage();
  $('#toast').hidden = true;
  $('#import-summary').hidden = true;
  renderContacts();
  renderCompose();
  renderQueue();
  renderHistory();
  try {
    const result = await request('check');
    $('#connection-text').textContent = t(result.message);
    $('#connection-dot').classList.toggle('online', !!result.ready);
  } catch {}
});
async function request(type, args = {}) {
  const r = await chrome.runtime.sendMessage({ type, ...args });
  if (!r?.ok) throw new Error(r?.error || t('后台未响应，请重新打开插件'));
  return r.data;
}
function toast(text, error = false) {
  clearTimeout(toastTimer);
  $('#toast').textContent = t(text);
  $('#toast').className = error ? 'error' : '';
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => ($('#toast').hidden = true), error ? 7000 : 3500);
}
function guard(fn) {
  return async (e) => {
    try {
      await fn(e);
    } catch (error) {
      toast(error.message, true);
    }
  };
}
async function modal(title, body, { confirm = t('确认'), input = false } = {}) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = body;
  $('#modal-confirm').textContent = confirm;
  $('#modal').returnValue = '';
  $('#modal').showModal();
  if (input) $('#modal-body input')?.focus();
  return new Promise((resolve) =>
    $('#modal').addEventListener(
      'close',
      () =>
        resolve(
          $('#modal').returnValue === 'confirm'
            ? input
              ? $('#modal-body input').value.trim()
              : true
            : false,
        ),
      { once: true },
    ),
  );
}
function tab(name) {
  activeTab = name;
  $$('.tab-panel').forEach((x) => (x.hidden = x.id !== name));
  $$('nav button').forEach((x) => {
    x.classList.toggle('active', x.dataset.tab === name);
    if (x.dataset.tab === name) x.setAttribute('aria-current', 'page');
    else x.removeAttribute('aria-current');
  });
  if (name === 'compose') renderCompose();
  if (name === 'queue') renderQueue();
  if (name === 'history') renderHistory();
  window.scrollTo(0, 0);
}
async function refresh() {
  state = await request('snapshot');
  lastSnapshot = JSON.stringify(state);
  selected = new Set([...selected].filter((id) => state.contacts.some((c) => c.id === id)));
  $('#contact-count').textContent = state.contacts.length;
  renderContacts();
  renderCompose();
  renderQueue();
  renderHistory();
}
const eligible = () => state.contacts.filter((c) => selected.has(c.id));
function filtered() {
  const query = $('#contact-search').value.trim().toLowerCase();
  return state.contacts.filter((c) => (c.phone + ' ' + c.name).toLowerCase().includes(query));
}
function renderContacts() {
  const rows = filtered();
  page = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  const slice = rows.slice(page * 50, page * 50 + 50);
  const table = $('#contact-table');
  const view = page + ':' + $('#contact-search').value.trim().toLowerCase();
  const scrollTop = table.dataset.view === view ? table.scrollTop : 0;
  table.dataset.view = view;
  $('#list-count').textContent = state.contacts.length;
  $('#selection-count').textContent = t('已选 {0}', selected.size);
  $('#select-all').checked = rows.length > 0 && rows.every((c) => selected.has(c.id));
  $('#select-all').indeterminate =
    rows.some((c) => selected.has(c.id)) && !$('#select-all').checked;
  $('#contact-table').innerHTML = slice.length
    ? t(
        '<table><thead><tr><th></th><th>姓名 / 电话</th><th></th></tr></thead><tbody>{0}</tbody></table>',
        slice
          .map((c) =>
            t(
              '<tr><td><input type="checkbox" data-select="{0}" aria-label="选择 {1}" {2}></td><td><div class="contact-name">{3}</div><div class="phone">{4}</div></td><td><button class="text-button" data-edit="{5}">编辑</button></td></tr>',
              esc(c.id),
              esc(c.phone),
              selected.has(c.id) ? 'checked' : '',
              esc(c.name || t('未命名')),
              esc(c.phone),
              esc(c.id),
            ),
          )
          .join(''),
      )
    : `<div class="empty">${state.contacts.length ? t('未找到匹配的联系人。') : t('<strong>暂无联系人</strong>导入表格，或手动添加联系人。')}</div>`;
  table.scrollTop = scrollTop;
  $('#contact-pagination').innerHTML =
    rows.length > 50
      ? t(
          '<button class="text-button" data-page="-1" {0}>上一页</button><span>{1} / {2}</span><button class="text-button" data-page="1" {3}>下一页</button>',
          page === 0 ? 'disabled' : '',
          page + 1,
          Math.ceil(rows.length / 50),
          (page + 1) * 50 >= rows.length ? 'disabled' : '',
        )
      : '';
  const eligibleCount = eligible().length;
  $('#go-compose').disabled = eligibleCount === 0;
  $('#eligible-count').textContent = t('可加入队列 {0} 人', eligibleCount);
  $('#export-scope').textContent = selected.size
    ? t('导出选中的 {0} 位联系人。', selected.size)
    : t('未选择联系人时导出全部名单。');
  $('#remove-selected').disabled = !selected.size;
}
async function saveContacts(contacts) {
  await request('save-contacts', { contacts });
  await refresh();
}
async function loadFile(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) throw new Error(t('导入文件不能超过 10 MB'));
  let matrix;
  if (/\.csv$/i.test(file.name)) {
    const buffer = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('gb18030').decode(buffer);
    }
    matrix = parseCSV(text);
  } else if (/\.xlsx$/i.test(file.name)) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error(t('Excel 没有工作表'));
    if (sheet.rowCount > 10001) throw new Error(t('最多导入 10,000 行'));
    if (sheet.columnCount > 100) throw new Error(t('最多支持 100 列'));
    matrix = [];
    sheet.eachRow({ includeEmpty: true }, (row) => {
      const values = [];
      for (let i = 1; i <= Math.max(sheet.columnCount, 1); i++) {
        const cell = row.getCell(i);
        if (cell.type === ExcelJS.ValueType.Formula)
          throw new Error(t('导入不支持公式单元格，请粘贴为值后重试'));
        values.push(cell.text || '');
      }
      matrix.push(values);
    });
    // Excel may retain styled empty columns; trim only trailing empty header columns.
    while (
      matrix[0]?.length &&
      matrix[0].at(-1) === '' &&
      matrix.every((row) => !String(row.at(-1) ?? '').trim())
    )
      matrix.forEach((r) => r.pop());
  } else throw new Error(t('请选择 .xlsx 或 .csv，旧版 .xls 请先另存为 .xlsx'));
  const parsed = importMatrix(matrix, state.settings.countryCode);
  lastImportErrors = parsed.errors;
  if (!parsed.contacts.length) {
    $('#import-summary').hidden = false;
    $('#import-summary').textContent = t(
      '没有可导入的联系人。{0}',
      parsed.errors
        .slice(0, 8)
        .map((x) => t('第 {0} 行：{1}', x.row, x.error))
        .join('；'),
    );
    return;
  }
  let contacts = parsed.contacts,
    existingDuplicates = 0;
  if (!$('#replace-import').checked) {
    const map = new Map(state.contacts.map((c) => [c.phone, c]));
    for (const c of contacts) {
      if (map.has(c.phone)) {
        existingDuplicates++;
        continue;
      }
      map.set(c.phone, c);
    }
    contacts = [...map.values()];
  }
  if (contacts.length > 10000) throw new Error(t('合并后超过 10,000 人，请分开管理'));
  if ($('#replace-import').checked && state.contacts.length) {
    const yes = await modal(
      t('替换联系人名单'),
      t('<p>将用本次导入的 {0} 位联系人替换现有名单。活动历史仍会保留。</p>', contacts.length),
    );
    if (!yes) return;
    selected.clear();
  }
  await saveContacts(contacts);
  parsed.contacts.forEach((c) => selected.add(c.id));
  renderContacts();
  renderCompose();
  await persistDraft();
  $('#import-summary').hidden = false;
  $('#import-summary').innerHTML = t(
    '有效 {0} 行；文件内重复 {1} 行；现有重复 {2} 行；无效 {3} 行。{4}',
    parsed.contacts.length,
    parsed.duplicates,
    existingDuplicates,
    parsed.errors.length,
    parsed.errors.length
      ? t('<button id="export-import-errors" class="text-button">下载无效行说明</button>')
      : '',
  );
  toast(t('联系人导入完成'));
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);
async function downloadExcel(matrix, name) {
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet('Contacts');
  matrix.forEach((row) => sheet.addRow(row.map((v) => String(v ?? ''))));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF19362E' },
  };
  sheet.getRow(1).height = 26;
  sheet.columns.forEach((col, i) => {
    col.width = i === 2 ? 48 : 23;
    col.numFmt = '@';
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  download(
    new Blob([await book.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    name,
  );
}
function renderCompose() {
  const previous = $('#preview-contact').value,
    contacts = eligible();
  $('#preview-contact').innerHTML = contacts.length
    ? contacts
        .map(
          (c) =>
            `<option value="${esc(c.id)}">${esc(c.name || c.phone)} · ${esc(c.phone)}</option>`,
        )
        .join('')
    : t('<option value="">暂无已选联系人</option>');
  if (contacts.some((c) => c.id === previous)) $('#preview-contact').value = previous;
  $('#launch-count').textContent = t('{0} 位收件人', contacts.length);
  $('#launch-policy').textContent = t(
    '随机间隔 {0}–{1} 秒',
    state.settings.minDelay ?? 45,
    state.settings.maxDelay ?? 90,
  );
  const picked = $('#template-picker').value;
  $('#template-picker').innerHTML =
    t('<option value="">选择已保存的模板</option>') +
    state.templates.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  if (state.templates.some((t) => t.id === picked)) $('#template-picker').value = picked;
  $('#delete-template').disabled = !$('#template-picker').value;
  renderAttachments();
  preview();
}
function preview() {
  const contact = eligible().find((c) => c.id === $('#preview-contact').value);
  $('#char-count').textContent = `${$('#message-text').value.length} / 10000`;
  $('#preview-error').textContent = '';
  $('#message-preview').textContent = t('添加并选择联系人后，预览会显示在这里。');
  if (contact)
    try {
      $('#message-preview').textContent =
        renderTemplate($('#message-text').value, contact) || t('（仅发送附件）');
    } catch (e) {
      $('#preview-error').textContent = t(e.message);
      $('#message-preview').textContent = t('请先补全模板变量。');
    }
  if (fileRefs.length) {
    const small = document.createElement('small');
    small.textContent = t('另有 {0} 个附件', fileRefs.length);
    $('#message-preview').append(small);
  }
}
function renderAttachments() {
  $('#attachment-count').textContent = fileRefs.length;
  $('#attachment-list').innerHTML = fileRefs
    .map((f) =>
      t(
        '<div class="attachment"><span class="file-icon">{0}</span><div class="file-info"><strong>{1}</strong><small>{2}</small></div><button class="icon-button" data-remove-file="{3}" aria-label="移除 {4}">×</button></div>',
        f.type.startsWith('image/') ? 'IMG' : f.type.startsWith('video/') ? 'VID' : 'FILE',
        esc(f.name),
        f.size < 1024 * 1024
          ? Math.max(1, Math.ceil(f.size / 1024)) + ' KB'
          : (f.size / 1024 / 1024).toFixed(1) + ' MB',
        esc(f.id),
        esc(f.name),
      ),
    )
    .join('');
}
async function persistDraft() {
  clearTimeout(draftTimer);
  await setKV('draft', {
    name: $('#campaign-name').value,
    text: $('#message-text').value,
    files: fileRefs,
    asDocument: $('#as-document').checked,
    selected: [...selected],
  });
}
function draftChanged() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => persistDraft().catch((e) => toast(e.message, true)), 250);
}
function date(value) {
  return new Date(value).toLocaleString(getLanguage() === 'zh' ? 'zh-CN' : 'en-US', {
    hour12: false,
  });
}
function currentCampaign() {
  return (
    state.campaigns.find((c) => c.id === activeCampaignId) ||
    state.campaigns.find((c) => c.status === 'running') ||
    state.campaigns[0]
  );
}
function rowsHTML(c) {
  const current = Math.min(
    recordPages.get(c.id) || 0,
    Math.max(0, Math.ceil(c.recipients.length / 50) - 1),
  );
  recordPages.set(c.id, current);
  const pager =
    c.recipients.length > 50
      ? t(
          '<div class="pagination"><button class="text-button" data-record-page="-1" data-campaign="{0}" {1}>上一页</button><span>{2} / {3}</span><button class="text-button" data-record-page="1" data-campaign="{4}" {5}>下一页</button></div>',
          c.id,
          current === 0 ? 'disabled' : '',
          current + 1,
          Math.ceil(c.recipients.length / 50),
          c.id,
          (current + 1) * 50 >= c.recipients.length ? 'disabled' : '',
        )
      : '';
  return t(
    '<details class="list-disclosure record-disclosure" data-list-key="{3}" {5}><summary><span>收件人记录 <span class="count">{4}</span></span><span class="disclosure-state"><span class="when-closed">展开</span><span class="when-open">收起</span></span></summary><div class="table-wrap recipient-records" data-view="{2}" tabindex="0" role="region" aria-label="收件人记录"><table><thead><tr><th>联系人 / 内容</th><th>状态</th></tr></thead><tbody>{0}</tbody></table></div>{1}<p class="hint">{6} 已跳过</p></details>',
    c.recipients
      .slice(current * 50, current * 50 + 50)
      .map((r) =>
        t(
          '<tr><td><div>{0}</div><div class="phone">{1}</div><details class="row-detail" data-recipient="{10}"><summary>查看内容{2}</summary><div class="log-text">{3}</div>{4}{5}{6}</details></td><td><span class="status {7}">{8}</span>{9}</td></tr>',
          esc(r.name || r.phone),
          esc(r.phone),
          r.error ? t(' / 原因') : '',
          esc(r.text || t('（仅附件）')),
          r.error ? `<p>${esc(t(r.error))}</p>` : '',
          r.ids?.length ? t('<p>消息 ID：{0}</p>', esc(r.ids.join(', '))) : '',
          r.finishedAt ? `<p>${date(r.finishedAt)}</p>` : '',
          esc(r.status),
          t(STATUS_LABELS[r.status]) || esc(r.status),
          r.status === 'uncertain'
            ? t(
                '<div><button class="text-button" data-resolve="{0}" data-campaign="{1}" data-resolution="submitted">核对已发送</button><br><button class="text-button" data-resolve="{2}" data-campaign="{3}" data-resolution="skipped">跳过</button></div>',
                r.id,
                c.id,
                r.id,
                c.id,
              )
            : '',
          esc(r.id),
        ),
      )
      .join(''),
    pager,
    esc(c.id + ':' + current),
    esc(c.id),
    c.recipients.length,
    c.recipients.some((r) => r.status === 'uncertain') ? 'open' : '',
    progress(c).skipped,
  );
}
function replaceRecordContent(container, html) {
  const previousList = container.querySelector('.record-disclosure');
  if (previousList)
    recordListStates.set(container.id + ':' + previousList.dataset.listKey, previousList.open);
  const policyOpen = container.querySelector('.queue-policy')?.open;
  const previous = container.querySelector('.recipient-records');
  const view = previous?.dataset.view;
  const scrollTop = previous?.scrollTop || 0;
  const expanded = new Set(
    [...(previous?.querySelectorAll('details[open]') || [])].map((el) => el.dataset.recipient),
  );
  container.innerHTML = html;
  const list = container.querySelector('.record-disclosure');
  const listKey = list && container.id + ':' + list.dataset.listKey;
  if (list && recordListStates.has(listKey)) list.open = recordListStates.get(listKey);
  if (policyOpen) container.querySelector('.queue-policy')?.setAttribute('open', '');
  const records = container.querySelector('.recipient-records');
  if (!records || records.dataset.view !== view) return;
  for (const detail of records.querySelectorAll('details'))
    detail.open = expanded.has(detail.dataset.recipient);
  records.scrollTop = scrollTop;
}
function renderQueue() {
  const c = currentCampaign();
  if (!c) {
    $('#queue-content').innerHTML = t(
      '<div class="card empty"><strong>暂无活动</strong>在消息页创建活动后，可在这里查看进度。</div>',
    );
    return;
  }
  const p = progress(c);
  activeCampaignId = c.id;
  replaceRecordContent(
    $('#queue-content'),
    t(
      '<div class="progress-summary"><div class="progress-top"><div><h2>{0}</h2><small class="muted">{1}</small></div><span class="badge {2}">{3}</span></div><div class="progress-numbers"><strong>已处理 {4} / {5} 人</strong><span>{6}%</span></div><div class="progress-track"><i style="width:{7}%"></i></div><p class="small muted" id="next-send-label"></p><div class="stats"><div class="stat"><strong>{8}</strong><span>已提交</span></div><div class="stat"><strong>{9}</strong><span>待发送</span></div><div class="stat"><strong>{10}</strong><span>失败</span></div><div class="stat"><strong>{11}</strong><span>待核对</span></div></div></div>{12}<div class="queue-controls">{13}{14}<button class="secondary" data-export-log="{15}">导出记录</button></div><details class="queue-policy"><summary>发送设置与说明</summary><p class="hint">今日已尝试 {16} 次。活动间隔 {17}–{18} 秒，每 {19} 位休息 {20} 秒。<br>已提交 ≠ 已送达或已读。电脑休眠或关闭 Chrome 后，发送会延后。</p></details>{21}',
      esc(c.name),
      date(c.createdAt),
      esc(c.status),
      t(STATUS_LABELS[c.status]),
      p.done,
      p.total,
      p.percent,
      p.percent,
      p.submitted,
      p.queued,
      p.failed,
      p.uncertain,
      c.reason ? `<div class="notice">${esc(t(c.reason))}</div>` : '',
      c.status === 'running'
        ? t('<button class="primary" data-pause="{0}">暂停发送</button>', c.id)
        : c.status === 'paused'
          ? `<button class="primary" data-start="${c.id}" ${p.uncertain || p.sending ? 'disabled' : ''}>${p.done ? t('继续发送') : t('开始发送')}</button>`
          : '',
      ['running', 'paused'].includes(c.status)
        ? t(
            '<button class="secondary" data-cancel="{0}" {1}>取消活动</button>',
            c.id,
            p.sending ? 'disabled' : '',
          )
        : '',
      c.id,
      state.quota,
      c.settings.minDelay,
      c.settings.maxDelay,
      c.settings.batchSize,
      c.settings.cooldown,
      rowsHTML(c),
    ),
  );
  countdown();
}
function countdown() {
  const label = $('#next-send-label'),
    c = currentCampaign();
  if (!label || !c) return;
  label.textContent =
    c.status === 'running'
      ? c.recipients.some((r) => r.status === 'sending')
        ? t('正在提交当前联系人…')
        : c.nextAt
          ? t('下次提交最早在 {0} 秒后', Math.max(0, Math.ceil((c.nextAt - Date.now()) / 1000)))
          : t('等待调度…')
      : t('内容与发送进度已保存在本地');
}
function renderHistory() {
  $('#history-count').textContent = state.campaigns.length;
  $('#history-list').innerHTML = state.campaigns.length
    ? state.campaigns
        .map((c) => {
          const p = progress(c);
          return t(
            '<article class="activity"><div class="activity-head"><strong>{0}</strong><span class="badge {1}">{2}</span></div><small>{3} · {4} 人 · {5} 已提交 · {6} 失败</small><div class="button-row"><button class="text-button" data-view="{7}">查看详情 →</button><button class="text-button" data-export-log="{8}">导出记录</button><button class="text-button danger" data-delete-campaign="{9}" {10}>删除历史</button></div></article>',
            esc(c.name),
            esc(c.status),
            t(STATUS_LABELS[c.status]),
            date(c.createdAt),
            p.total,
            p.submitted,
            p.failed,
            c.id,
            c.id,
            c.id,
            c.status === 'running' ? 'disabled' : '',
          );
        })
        .join('')
    : t('<div class="card empty">还没有活动记录。</div>');
  const c = state.campaigns.find((x) => x.id === historyId);
  replaceRecordContent(
    $('#history-detail'),
    c
      ? t(
          '<div class="section-heading"><h2>{0} · 明细</h2><button class="text-button" data-open-queue="{1}">在队列中打开</button></div>{2}',
          esc(c.name),
          c.id,
          rowsHTML(c),
        )
      : '',
  );
}
async function checkConnection() {
  $('#connection-text').textContent = t('正在检测…');
  const result = await request('check');
  $('#connection-dot').classList.toggle('online', !!result.ready);
  $('#connection-text').textContent = t(result.message);
  return result;
}
$$('nav button').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));
$('#check-connection').addEventListener('click', guard(checkConnection));
$('#open-whatsapp').addEventListener(
  'click',
  guard(() => request('open-whatsapp')),
);
$('#import-file').addEventListener(
  'change',
  guard(async (e) => {
    try {
      await loadFile(e.target.files[0]);
    } finally {
      e.target.value = '';
    }
  }),
);
for (const type of ['dragenter', 'dragover'])
  $('#dropzone').addEventListener(type, (e) => {
    e.preventDefault();
    $('#dropzone').classList.add('dragover');
  });
$('#dropzone').addEventListener('dragleave', () => $('#dropzone').classList.remove('dragover'));
$('#dropzone').addEventListener(
  'drop',
  guard(async (e) => {
    e.preventDefault();
    $('#dropzone').classList.remove('dragover');
    await loadFile(e.dataTransfer.files[0]);
  }),
);
$('#download-template').addEventListener(
  'click',
  guard(() =>
    downloadExcel(
      [
        ['phone', 'name', 'message', 'company'],
        [
          '+14155550123',
          'Alex',
          t('[[您好|你好]] {{name}}，这是给 {{company}} 的消息。'),
          'Example Co.',
        ],
      ],
      t('WA-Batch-联系人模板.xlsx'),
    ),
  ),
);
$('#export-contacts').addEventListener(
  'click',
  guard(() =>
    downloadExcel(
      exportMatrix(
        selected.size ? state.contacts.filter((c) => selected.has(c.id)) : state.contacts,
      ),
      t('WA-Batch-联系人-{0}.xlsx', stamp()),
    ),
  ),
);
$('#export-csv').addEventListener('click', () =>
  download(
    new Blob(
      [
        writeCSV(
          exportMatrix(
            selected.size ? state.contacts.filter((c) => selected.has(c.id)) : state.contacts,
          ),
        ),
      ],
      { type: 'text/csv;charset=utf-8' },
    ),
    t('WA-Batch-联系人-{0}.csv', stamp()),
  ),
);
$('#dropzone').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    $('#import-file').click();
  }
});
$('.file-label').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    $('#attachment-input').click();
  }
});
$('#manual-form').addEventListener(
  'submit',
  guard(async (e) => {
    e.preventDefault();
    const data = new FormData(e.target),
      phone = normalizePhone(data.get('phone'), state.settings.countryCode);
    if (state.contacts.some((c) => c.phone === phone)) throw new Error(t('号码已存在'));
    await saveContacts([
      ...state.contacts,
      { id: phone, phone, name: data.get('name'), message: '', vars: {} },
    ]);
    selected.add(phone);
    renderContacts();
    renderCompose();
    await persistDraft();
    e.target.reset();
    toast(t('联系人已添加并选中'));
  }),
);
$('#contact-search').addEventListener('input', () => {
  page = 0;
  renderContacts();
});
$('#select-all').addEventListener('change', (e) => {
  filtered().forEach((c) => (e.target.checked ? selected.add(c.id) : selected.delete(c.id)));
  renderContacts();
  renderCompose();
  draftChanged();
});
$('#contact-table').addEventListener(
  'change',
  guard(async (e) => {
    if (e.target.dataset.select) {
      const id = e.target.dataset.select;
      e.target.checked ? selected.add(id) : selected.delete(id);
      renderContacts();
      renderCompose();
      draftChanged();
    }
  }),
);
$('#remove-selected').addEventListener(
  'click',
  guard(async () => {
    if (!selected.size) return;
    const yes = await modal(
      t('移除联系人'),
      t('<p>从当前名单移除选中的 {0} 位联系人？活动中的记录会保留。</p>', selected.size),
    );
    if (yes) {
      await saveContacts(state.contacts.filter((c) => !selected.has(c.id)));
      selected.clear();
      renderContacts();
      renderCompose();
      await persistDraft();
    }
  }),
);
$('#wa-import').addEventListener(
  'click',
  guard(async () => {
    toast(t('正在读取已保存的 WhatsApp 联系人…'));
    const result = await request('get-wa-contacts');
    if (!result.contacts) throw new Error(result.message || t('读取失败'));
    const map = new Map(state.contacts.map((c) => [c.phone, c]));
    let added = 0;
    for (const c of result.contacts) {
      if (!map.has(c.phone)) {
        map.set(c.phone, { ...c, id: c.phone });
        added++;
      }
    }
    await saveContacts([...map.values()]);
    toast(t('新增 {0} 位联系人；{1} 条无可见电话号码的记录未导出', added, result.hidden));
  }),
);
$('#go-compose').addEventListener('click', () => tab('compose'));
for (const id of ['message-text', 'campaign-name', 'as-document'])
  $('#' + id).addEventListener('input', () => {
    preview();
    draftChanged();
  });
$$('[data-insert]').forEach((b) =>
  b.addEventListener('click', () => {
    const t = $('#message-text');
    t.setRangeText(
      getLanguage() === 'en' && b.dataset.insert === '[[您好|你好]]'
        ? '[[Hi|Hello]]'
        : b.dataset.insert,
      t.selectionStart,
      t.selectionEnd,
      'end',
    );
    t.focus();
    preview();
    draftChanged();
  }),
);
$('#refresh-preview').addEventListener('click', preview);
$('#preview-contact').addEventListener('change', preview);
$('#template-picker').addEventListener('change', () => {
  $('#delete-template').disabled = !$('#template-picker').value;
  const t = state.templates.find((x) => x.id === $('#template-picker').value);
  if (t) {
    $('#message-text').value = t.text;
    preview();
    draftChanged();
  }
});
$('#save-template').addEventListener(
  'click',
  guard(async () => {
    if (!$('#message-text').value.trim()) throw new Error(t('请先填写消息内容'));
    const name = await modal(
      t('保存消息模板'),
      t('<label>模板名称<input maxlength="80" placeholder="例如：客户回访"></label>'),
      { input: true, confirm: t('保存') },
    );
    if (!name) return;
    await request('save-templates', {
      templates: [
        ...state.templates,
        { id: crypto.randomUUID(), name, text: $('#message-text').value },
      ],
    });
    await refresh();
    $('#template-picker').value = state.templates.at(-1).id;
    $('#delete-template').disabled = false;
    toast(t('模板已保存'));
  }),
);
$('#delete-template').addEventListener(
  'click',
  guard(async () => {
    const id = $('#template-picker').value;
    if (!id) return;
    const confirmed = await modal(
      t('删除消息模板'),
      t('<p>删除此模板？编辑框中的内容会保留。</p>'),
      { confirm: t('删除') },
    );
    if (!confirmed) return;
    await request('save-templates', {
      templates: state.templates.filter((t) => t.id !== id),
    });
    await refresh();
    toast(t('模板已删除'));
  }),
);
$('#attachment-input').addEventListener(
  'change',
  guard(async (e) => {
    try {
      const chosen = [...e.target.files];
      if (chosen.length + fileRefs.length > 5) throw new Error(t('最多 5 个附件'));
      let total = fileRefs.reduce((n, f) => n + f.size, 0);
      for (const f of chosen) {
        if (!f.size) throw new Error(t('不能添加空文件'));
        if (f.size > 10 * 1024 * 1024) throw new Error(t('{0} 超过 10 MB', f.name));
        total += f.size;
      }
      if (total > 20 * 1024 * 1024) throw new Error(t('附件总计超过 20 MB'));
      for (const f of chosen) {
        const ref = {
          id: crypto.randomUUID(),
          name: f.name,
          type: f.type || 'application/octet-stream',
          size: f.size,
        };
        await put('files', { ...ref, blob: f });
        fileRefs.push(ref);
      }
      renderAttachments();
      preview();
      await persistDraft();
    } finally {
      e.target.value = '';
    }
  }),
);
$('#attachment-list').addEventListener(
  'click',
  guard(async (e) => {
    const id = e.target.closest('[data-remove-file]')?.dataset.removeFile;
    if (id) {
      fileRefs = fileRefs.filter((f) => f.id !== id);
      renderAttachments();
      preview();
      await persistDraft();
    }
  }),
);
$('#create-campaign').addEventListener(
  'click',
  guard(async () => {
    const contacts = eligible();
    if (!contacts.length) throw new Error(t('请先选择联系人'));
    $('#create-campaign').disabled = true;
    try {
      await persistDraft();
      const c = await request('create', {
        campaign: {
          name: $('#campaign-name').value,
          template: $('#message-text').value,
          files: fileRefs.map((f) => ({
            ...f,
            mode: $('#as-document').checked ? 'document' : 'auto',
          })),
          contactIds: contacts.map((c) => c.id),
        },
      });
      activeCampaignId = c.id;
      fileRefs = [];
      $('#campaign-name').value = '';
      $('#message-text').value = '';
      $('#as-document').checked = false;
      await persistDraft();
      await refresh();
      tab('queue');
      toast(t('活动已创建，核对后点击开始发送'));
    } finally {
      $('#create-campaign').disabled = false;
    }
  }),
);
$('#settings-form').addEventListener(
  'submit',
  guard(async (e) => {
    e.preventDefault();
    const settings = Object.fromEntries(new FormData(e.target));
    await request('save-settings', { settings });
    await refresh();
    toast(t('设置已保存，将用于新活动'));
  }),
);
$('#delete-unused-files').addEventListener(
  'click',
  guard(async () => {
    const draft = await getKV('draft', null);
    const used = new Set([
      ...state.campaigns.flatMap((c) => c.files.map((f) => f.id)),
      ...(draft?.files || []).map((f) => f.id),
      ...fileRefs.map((f) => f.id),
    ]);
    let count = 0;
    for (const f of await all('files'))
      if (!used.has(f.id)) {
        await remove('files', f.id);
        count++;
      }
    toast(t('清理了 {0} 个未使用附件', count));
  }),
);
document.addEventListener(
  'click',
  guard(async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.page) {
      page += Number(b.dataset.page);
      renderContacts();
    }
    if (b.dataset.recordPage) {
      recordPages.set(
        b.dataset.campaign,
        Math.max(0, (recordPages.get(b.dataset.campaign) || 0) + Number(b.dataset.recordPage)),
      );
      renderQueue();
      renderHistory();
    }
    if (b.dataset.edit) {
      const c = state.contacts.find((x) => x.id === b.dataset.edit);
      const extra = Object.keys(c.vars || {}).filter(
        (k) => !['phone', 'name', 'message', 'opt_in'].includes(k),
      );
      const yes = await modal(
        t('编辑联系人'),
        t(
          '<label>姓名<input id="edit-name" value="{0}" maxlength="300"></label><label>自定义消息<textarea id="edit-message" rows="4" maxlength="10000">{1}</textarea></label>{2}',
          esc(c.name),
          esc(c.message),
          extra
            .map(
              (key, i) =>
                `<label>${esc(key)}<input id="edit-extra-${i}" value="${esc(c.vars[key])}" maxlength="10000"></label>`,
            )
            .join(''),
        ),
      );
      if (yes) {
        const vars = { ...c.vars };
        extra.forEach((k, i) => (vars[k] = $('#edit-extra-' + i).value));
        await saveContacts(
          state.contacts.map((x) =>
            x.id === c.id
              ? {
                  ...x,
                  name: $('#edit-name').value,
                  message: $('#edit-message').value,
                  vars,
                }
              : x,
          ),
        );
      }
    }
    if (b.dataset.start) {
      await request('start', { id: b.dataset.start });
      await refresh();
      toast(t('队列已启动，请保持 WhatsApp Web 页面打开'));
    }
    if (b.dataset.pause) {
      await request('pause', { id: b.dataset.pause });
      await refresh();
      toast(t('已暂停；正在提交的联系人会先完成'));
    }
    if (b.dataset.cancel) {
      const yes = await modal(
        t('取消发送活动'),
        t('<p>剩余联系人将被跳过，已提交的消息无法撤回。</p>'),
      );
      if (yes) {
        await request('cancel', { id: b.dataset.cancel });
        await refresh();
      }
    }
    if (b.dataset.resolve) {
      const yes = await modal(
        t('核对发送结果'),
        t(
          '<p>{0}此操作不会发送消息。</p>',
          b.dataset.resolution === 'submitted'
            ? t('请先在 WhatsApp 聊天中确认本联系人的文字和全部附件已发送。')
            : t('此联系人将被跳过，不会在本活动中再次尝试。'),
        ),
      );
      if (yes) {
        await request('resolve', {
          id: b.dataset.campaign,
          rowId: b.dataset.resolve,
          status: b.dataset.resolution,
        });
        await refresh();
      }
    }
    if (b.dataset.view) {
      historyId = b.dataset.view;
      renderHistory();
      $('#history-detail').scrollIntoView({
        behavior: 'instant',
        block: 'start',
      });
    }
    if (b.dataset.openQueue) {
      activeCampaignId = b.dataset.openQueue;
      tab('queue');
    }
    if (b.dataset.deleteCampaign) {
      const yes = await modal(
        t('删除活动历史'),
        t('<p>删除后无法在此工作台恢复。可以先导出记录。WhatsApp 中的消息不会被删除。</p>'),
      );
      if (yes) {
        await request('delete-campaign', { id: b.dataset.deleteCampaign });
        await refresh();
      }
    }
    if (b.dataset.exportLog) {
      const c = state.campaigns.find((x) => x.id === b.dataset.exportLog);
      const rows = [
        ['campaign', 'phone', 'name', 'message', 'status', 'submitted_at', 'message_ids', 'error'],
        ...c.recipients.map((r) => [
          c.name,
          r.phone,
          r.name,
          r.text,
          t(STATUS_LABELS[r.status]),
          r.finishedAt ? date(r.finishedAt) : '',
          (r.ids || []).join(';'),
          t(r.error || ''),
        ]),
      ];
      download(
        new Blob([writeCSV(rows)], { type: 'text/csv;charset=utf-8' }),
        t('WA-Batch-发送记录-{0}.csv', c.id.slice(0, 8)),
      );
    }
    if (b.id === 'export-import-errors')
      download(
        new Blob(
          [
            writeCSV([
              ['row', 'phone', 'error'],
              ...lastImportErrors.map((r) => [r.row, r.phone, t(r.error)]),
            ]),
          ],
          { type: 'text/csv;charset=utf-8' },
        ),
        t('WA-Batch-导入错误.csv'),
      );
  }),
);
let lastSnapshot = '';
let refreshPending;
async function refreshIfChanged() {
  const next = await request('snapshot'),
    key = JSON.stringify(next);
  if (key === lastSnapshot) return;
  lastSnapshot = key;
  state = next;
  selected = new Set([...selected].filter((id) => state.contacts.some((c) => c.id === id)));
  $('#contact-count').textContent = state.contacts.length;
  renderContacts();
  if (activeTab === 'compose') renderCompose();
  renderQueue();
  renderHistory();
}
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.event === 'state-changed') {
    clearTimeout(refreshPending);
    refreshPending = setTimeout(() => refreshIfChanged().catch((e) => toast(e.message, true)), 50);
  }
});
setInterval(countdown, 1000);
// A quiet heartbeat also refreshes history if the service worker restarted.
setInterval(() => {
  if (['queue', 'history'].includes(activeTab)) refreshIfChanged().catch(() => {});
}, 5000);
async function init() {
  await refresh();
  const draft = await getKV('draft', null);
  if (draft) {
    $('#campaign-name').value = draft.name || '';
    $('#message-text').value = draft.text || '';
    fileRefs = draft.files || [];
    $('#as-document').checked = !!draft.asDocument;
    selected = new Set(
      (draft.selected || []).filter((id) => state.contacts.some((c) => c.id === id)),
    );
  }
  for (const [key, value] of Object.entries(state.settings)) {
    const input = $(`#settings-form [name="${key}"]`);
    if (input) input.value = value;
  }
  renderContacts();
  renderCompose();
  if (!state.contacts.length) tab('contacts');
}
init().catch((e) => toast(e.message, true));
