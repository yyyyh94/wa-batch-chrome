export const STANDARD_COLUMNS = ['phone', 'name', 'message'];
export const DEFAULT_SETTINGS = Object.freeze({
  countryCode: '',
  minDelay: 45,
  maxDelay: 90,
  dailyLimit: 50,
  batchSize: 10,
  cooldown: 300,
  maxFailures: 2,
  timezone: 'Asia/Shanghai',
});
export const STATUS_LABELS = {
  queued: '等待发送',
  sending: '正在提交',
  submitted: '已提交',
  failed: '失败',
  uncertain: '待核对',
  skipped: '已跳过',
  running: '进行中',
  paused: '已暂停',
  completed: '已完成',
  cancelled: '已取消',
};
export function normalizePhone(value, countryCode = '') {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('电话号码为空');
  if (/[eE]/.test(raw) || /[^\d\s+().-]/.test(raw))
    throw new Error('号码必须为文本格式，不能使用科学计数法');
  if ((raw.match(/\+/g) || []).length > 1 || (raw.includes('+') && !raw.startsWith('+')))
    throw new Error('国际区号格式错误');
  const international = raw.startsWith('+') || raw.startsWith('00');
  let number = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) number = number.slice(2);
  const cc = String(countryCode).replace(/\D/g, '');
  if (!international && cc && !number.startsWith(cc)) number = cc + number.replace(/^0+/, '');
  if (!/^[1-9]\d{7,14}$/.test(number)) throw new Error('请使用 8–15 位国际号码（包含国家区号）');
  return '+' + number;
}
export function parseCSV(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [],
    cell = '',
    quoted = false,
    afterQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
        afterQuote = true;
      } else cell += ch;
    } else if (ch === '"') {
      if (cell.length || afterQuote) throw new Error('CSV 引号格式有误');
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      afterQuote = false;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      cell = '';
      afterQuote = false;
    } else {
      if (afterQuote && !/\s/.test(ch)) throw new Error('CSV 引号后出现多余内容');
      if (!afterQuote) cell += ch;
    }
  }
  if (quoted) throw new Error('CSV 存在未闭合的引号');
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}
export function writeCSV(matrix) {
  // Leading apostrophes neutralize spreadsheet formulas, reversed on contact reimport.
  return (
    '\uFEFF' +
    matrix
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
export function unescapeSheet(value) {
  const s = String(value ?? '');
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}
const ALIASES = {
  电话号码: 'phone',
  手机号: 'phone',
  号码: 'phone',
  姓名: 'name',
  自定义消息: 'message',
  消息: 'message',
  同意接收: 'opt_in',
  是否同意接收: 'opt_in',
};
export function importMatrix(matrix, countryCode = '') {
  if (matrix.length < 1) throw new Error('文件为空');
  const headers = matrix[0].map((v) => {
    let s = String(v ?? '').trim();
    return ALIASES[s] || s.toLowerCase();
  });
  if (!headers.includes('phone')) throw new Error('缺少 phone 列；请使用下载的模板');
  if (headers.some((x) => !x || !/^[\p{L}\p{N}_-]+$/u.test(x)))
    throw new Error('表头仅支持文字、数字、下划线和连字符');
  if (headers.length > 100) throw new Error('最多支持 100 列');
  if (new Set(headers).size !== headers.length) throw new Error('表头不能重复');
  if (matrix.length > 10001) throw new Error('一次最多导入 10,000 行');
  const contacts = [],
    errors = [],
    seen = new Set();
  let duplicates = 0;
  matrix.slice(1).forEach((row, index) => {
    if (!row.some((v) => String(v ?? '').trim())) return;
    try {
      if (
        row.length > headers.length &&
        row.slice(headers.length).some((v) => String(v ?? '').trim())
      )
        throw new Error('字段数量多于表头');
      // Older templates may contain opt_in; accept them without changing selection.
      const vars = Object.fromEntries(
        headers
          .filter((h) => h !== 'opt_in')
          .map((h) => [h, unescapeSheet(row[headers.indexOf(h)])]),
      );
      const phone = normalizePhone(vars.phone, countryCode);
      if (seen.has(phone)) {
        duplicates++;
        return;
      }
      seen.add(phone);
      contacts.push({ id: phone, phone, name: vars.name || '', message: vars.message || '', vars });
    } catch (error) {
      errors.push({
        row: index + 2,
        phone: String(row[headers.indexOf('phone')] ?? ''),
        error: error.message,
      });
    }
  });
  return { contacts, errors, duplicates, headers };
}
export function exportMatrix(contacts, extraHeaders = []) {
  const extras = [
    ...new Set([...extraHeaders, ...contacts.flatMap((c) => Object.keys(c.vars || {}))]),
  ].filter((h) => !STANDARD_COLUMNS.includes(h) && h !== 'opt_in');
  const headers = [...STANDARD_COLUMNS, ...extras];
  return [
    headers,
    ...contacts.map((c) =>
      headers.map((h) =>
        h === 'phone'
          ? c.phone
          : h === 'name'
            ? c.name
            : h === 'message'
              ? c.message
              : (c.vars?.[h] ?? ''),
      ),
    ),
  ];
}
export function renderTemplate(template, contact, rng = Math.random) {
  let text = String(contact.message || template || '');
  if (text.length > 10000) throw new Error('消息超过 10,000 字符');
  // Spintax is selected once at campaign creation, so a resume never changes the message.
  text = text.replace(/\[\[([^\[\]]+)\]\]/g, (_, s) => {
    const choices = s.split('|');
    return choices[Math.min(choices.length - 1, Math.floor(rng() * choices.length))];
  });
  const vars = { ...(contact.vars || {}), phone: contact.phone, name: contact.name };
  text = text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, key) => {
    if (!Object.hasOwn(vars, key) || vars[key] === '') throw new Error(`缺少模板变量：${key}`);
    return String(vars[key]);
  });
  if (text.length > 10000) throw new Error('解析后的消息超过 10,000 字符');
  if (/\{\{|\}\}|\[\[|\]\]/.test(text)) throw new Error('模板括号未正确闭合');
  return text.trim();
}
export function validateSettings(input) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  for (const k of ['minDelay', 'maxDelay', 'dailyLimit', 'batchSize', 'cooldown', 'maxFailures']) {
    s[k] = Number(s[k]);
    if (!Number.isInteger(s[k])) throw new Error('发送策略必须填写整数');
  }
  if (s.minDelay < 30 || s.maxDelay < s.minDelay || s.maxDelay > 3600)
    throw new Error('发送间隔须为 30–3600 秒，最大值不能小于最小值');
  if (s.dailyLimit < 1 || s.dailyLimit > 1000) throw new Error('每日上限须为 1–1000 次提交尝试');
  if (s.batchSize < 1 || s.batchSize > 100 || s.cooldown < 60 || s.cooldown > 86400)
    throw new Error('每批 1–100 人，批间休息 60–86400 秒');
  if (s.maxFailures < 1 || s.maxFailures > 10) throw new Error('连续失败停止阈值须为 1–10');
  if (!/^\d{0,3}$/.test(String(s.countryCode))) throw new Error('默认区号为 1–3 位数字，不含 +');
  try {
    new Intl.DateTimeFormat('en', { timeZone: s.timezone });
  } catch {
    throw new Error('时区无效');
  }
  return s;
}
export function randomDelay(settings, rng = Math.random) {
  return (
    (settings.minDelay + Math.floor(rng() * (settings.maxDelay - settings.minDelay + 1))) * 1000
  );
}
export function localDay(timestamp, timezone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(timestamp));
}
export function progress(c) {
  const counts = { submitted: 0, failed: 0, uncertain: 0, skipped: 0, queued: 0, sending: 0 };
  for (const r of c?.recipients || []) counts[r.status] = (counts[r.status] || 0) + 1;
  const total = c?.recipients.length || 0,
    done = total - counts.queued - counts.sending;
  return { ...counts, total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}
