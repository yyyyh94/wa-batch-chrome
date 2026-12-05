import { EN } from './translations.js';

export function resolveLanguage(saved, browserLanguage = 'en') {
  if (saved === 'zh' || saved === 'en') return saved;
  return String(browserLanguage).toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
let language = resolveLanguage(null, globalThis.navigator?.language);
export const getLanguage = () => language;
export function setLanguage(value) {
  if (!['zh', 'en'].includes(value)) throw new Error('Unsupported language');
  language = value;
}
const patternCache = new Map();
function translatedText(source) {
  if (Object.hasOwn(EN, source)) return EN[source];
  // HTML formatting may wrap a single label or help paragraph across lines.
  const normalized = source.replace(/\s+/g, ' ');
  if (Object.hasOwn(EN, normalized)) return EN[normalized];
  // Stored errors and reasons from the background use the same Chinese message IDs.
  // Match their parameters without translating or modifying user-supplied values.
  for (const [key, value] of Object.entries(EN)) {
    if (!/\{\d+\}/.test(key)) continue;
    let pattern = patternCache.get(key);
    if (!pattern) {
      const indexes = [];
      const expression = key
        .split(/(\{\d+\})/)
        .map((part) => {
          if (/^\{\d+\}$/.test(part)) {
            indexes.push(Number(part.slice(1, -1)));
            return '([\\s\\S]*?)';
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        })
        .join('');
      pattern = { regex: new RegExp('^' + expression + '$'), indexes };
      patternCache.set(key, pattern);
    }
    const match = source.match(pattern.regex);
    if (match) {
      const args = [];
      pattern.indexes.forEach((n, i) => (args[n] = match[i + 1]));
      return interpolate(value, args);
    }
  }
  // Errors with native-library details use a stable translated prefix.
  for (const prefix of [
    '队列中断：',
    '无法初始化 WhatsApp 连接。请在扩展管理页重新加载插件，再刷新 WhatsApp 页面。详情：',
  ]) {
    if (source.startsWith(prefix)) return EN[prefix] + translatedText(source.slice(prefix.length));
  }
  return source;
}
function translatePart(part) {
  const trimmed = part.trim();
  if (!trimmed) return part;
  return part.replace(trimmed, () => translatedText(trimmed));
}
function interpolate(source, args) {
  // A callback prevents replacement metacharacters in names/messages from being interpreted.
  // User placeholders such as {{name}} are deliberately left alone.
  return source.replace(/(?<!\{)\{(\d+)\}(?!\})/g, (token, index) =>
    index < args.length ? String(args[index] ?? '') : token,
  );
}
export function t(source, ...args) {
  let text = String(source ?? '');
  if (language === 'en') {
    text = text
      .split(/(<[^>]*>)/g)
      .map((part) =>
        part.startsWith('<')
          ? part.replace(
              /(\b(?:placeholder|aria-label|title)=")([^"]*)(")/g,
              (_, start, value, end) => start + translatedText(value) + end,
            )
          : translatePart(part),
      )
      .join('');
  }
  return interpolate(text, args);
}
export function bindStaticTranslations(root = document) {
  const textNodes = [],
    attributes = [];
  const walker = root.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement?.closest('script,style,[data-no-translate]')) continue;
    if (/[\u3400-\u9fff]/u.test(node.nodeValue)) textNodes.push({ node, source: node.nodeValue });
  }
  for (const element of root.querySelectorAll('[placeholder],[aria-label],[title]')) {
    for (const name of ['placeholder', 'aria-label', 'title']) {
      const source = element.getAttribute(name);
      if (source && /[\u3400-\u9fff]/u.test(source)) attributes.push({ element, name, source });
    }
  }
  return () => {
    root.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    for (const { node, source } of textNodes) if (node.isConnected) node.nodeValue = t(source);
    for (const { element, name, source } of attributes) element.setAttribute(name, t(source));
  };
}
