import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { files } from './build.mjs';

const hostGuard = 'at.isInitialized||gf()';
const hostCatalog = 'translation:t?JSON.parse(JSON.stringify(Fu)):Fu,review:Iu';
export const hash = (value) => createHash('sha256').update(value).digest('hex');
const integrity = (value) => createHash('sha256').update(value).digest('base64').replace(/=+$/, '');

export function replaceExactly(source, before, after, count = 1) {
  let cursor = 0;
  for (let index = 0; index < count; index++) {
    const match = source.indexOf(before, cursor);
    if (match < 0) throw new Error('原版界面文案或位置已变化，无法应用补丁。');
    cursor = match + before.length;
  }
  if (source.indexOf(before, cursor) >= 0) throw new Error('原版界面出现多个匹配位置，无法应用补丁。');
  return source.replaceAll(before, () => after);
}

// 只更新已有文本。占位符、链接或标签有变化的译文保持原样。
export function mergeCatalog(catalog, dictionary) {
  function signature(text) {
    return (text.match(/\{\{[^{}]+\}\}|\{\d+\}|<\/?[\w.-]+(?:\s[^>]*?)?\s*\/?>|https?:\/\/[^\s)"'<>]+|%\d*\$?[sdif]/g) || [])
      .sort().join('\u0001');
  }
  let translated = 0;
  for (const [namespace, entries] of Object.entries(dictionary)) {
    if (!Object.hasOwn(catalog, namespace)) continue;
    const group = catalog[namespace];
    if (!group || typeof group !== 'object') continue;
    for (const [key, translation] of Object.entries(entries)) {
      if (typeof translation !== 'string' || !translation.trim()) continue;
      let target = group;
      let leaf = key;
      if (!Object.hasOwn(group, key)) {
        const segments = key.split('.');
        leaf = segments.pop();
        for (const segment of segments) {
          target = target && typeof target === 'object' && Object.hasOwn(target, segment) ? target[segment] : null;
        }
      }
      if (!target || typeof target !== 'object' || !Object.hasOwn(target, leaf)) continue;
      const original = target[leaf];
      if (typeof original !== 'string' || original === translation || signature(original) !== signature(translation)) continue;
      target[leaf] = translation;
      translated++;
    }
  }
  return translated;
}

export function patchEmbeddedCatalog(source, marker, dictionary) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0 || source.indexOf(marker, markerIndex + marker.length) >= 0) {
    throw new Error('找不到唯一的本地翻译表。');
  }
  const start = markerIndex + marker.length;
  const quote = source[start];
  const template = String.fromCharCode(96);
  if (!["'", '"', template].includes(quote)) throw new Error('本地翻译表格式已变化。');
  let end = start + 1;
  for (; end < source.length; end++) {
    if (source[end] === '\\') {
      end++;
      continue;
    }
    if (source[end] === quote) break;
    if (quote === template && source[end] === '$' && source[end + 1] === '{') {
      throw new Error('翻译表包含动态表达式。');
    }
  }
  if (source[end + 1] !== ')') throw new Error('本地翻译表没有安全的字符串边界。');
  // 这里只解码已检查边界的单个 JavaScript 字符串，随后按 JSON 读取。
  const literal = runInNewContext(source.slice(start, end + 1), {}, { timeout: 1_000 });
  const catalog = JSON.parse(literal);
  const count = mergeCatalog(catalog, dictionary);
  return {
    source: source.slice(0, start) + JSON.stringify(JSON.stringify(catalog)) + source.slice(end + 1),
    count,
  };
}

export function patchHostCatalog(source, dictionary) {
  if (!source.includes(hostCatalog)) throw new Error('Devin 的模型和设置界面翻译入口已变化。');
  const data = JSON.stringify(dictionary);
  const merge = '(' + mergeCatalog.toString() + ')(Fu,' + data + ')';
  return replaceExactly(source, hostGuard, '/* devin-desktop-zh-cn */' + merge + ',' + hostGuard);
}

function patchWelcome(source, labels) {
  const actions = [
    'Go to file', 'Show all commands', 'Find in files', 'Ask Devin',
    'Open project', 'Clone repository', 'Connect via SSH',
  ];
  for (const action of actions) {
    source = replaceExactly(source, 'label:' + JSON.stringify(action), 'label:' + JSON.stringify(labels[action]),
      action === 'Show all commands' ? 2 : 1);
  }
  return replaceExactly(source, 'children:"Recent projects"', 'children:' + JSON.stringify(labels['Recent projects']));
}

function patchEditor(source, labels) {
  const markets = [
    ['label:', 'Marketplace extension gallery service URL'],
    ['description:[', 'Base URL for marketplace search results. Restart Devin to use the new marketplace.'],
    ['linkText:', 'Available marketplace options'],
    ['label:', 'Marketplace gallery item URL'],
    ['description:[', 'Base URL on each extension page. Restart Devin to use the new marketplace.'],
  ];
  for (const [prefix, text] of markets) {
    source = replaceExactly(source, prefix + JSON.stringify(text), prefix + JSON.stringify(labels[text]));
  }
  const link = ',linkUrl:"https://github.com/VSCodium/vscodium/blob/master/docs/index.md#extensions-';
  source = replaceExactly(source, 'linkText:"Available options"' + link,
    'linkText:' + JSON.stringify(labels['Available options']) + link);
  const gallery = ')),!s||s==="https://marketplace.windsurf.com/vscode/gallery"';
  source = replaceExactly(source, 'e.appendChild(document.createTextNode("Using "' + gallery,
    'e.appendChild(document.createTextNode(' + JSON.stringify(labels['Using ']) + gallery);
  for (const text of [' mirror', ' (set by your organization). ']) {
    source = replaceExactly(source, 'document.createTextNode(' + JSON.stringify(text) + ')',
      'document.createTextNode(' + JSON.stringify(labels[text]) + ')');
  }
  source = replaceExactly(source, 'document.createTextNode(" (change ")', 'document.createTextNode("（")');
  const action = ',c.href="#",c.onclick=()=>this.commandService.executeCommand("workbench.action.openWindsurfSettingsWithId","devin.marketplaceExtensionGalleryServiceURL")';
  source = replaceExactly(source, 'c.textContent="here"' + action,
    'c.textContent=' + JSON.stringify(labels['Change marketplace']) + action);
  return replaceExactly(source,
    'e.appendChild(c),e.appendChild(document.createTextNode("). "))}let a=document.createElement("a");a.textContent="(click to dismiss)"',
    'e.appendChild(c),e.appendChild(document.createTextNode("）。"))}let a=document.createElement("a");a.textContent=' +
      JSON.stringify(labels['(click to dismiss)']));
}

export function buildPatch(original, dictionary, labels) {
  const patches = {};
  const counts = {};
  for (const [name, marker] of [['chat', 'var iB=JSON.parse('], ['sessions', 'var xT=JSON.parse(']]) {
    const result = patchEmbeddedCatalog(original[name].toString('utf8'), marker, dictionary);
    if (result.count < 10_000) throw new Error('匹配到的中文词条太少，补丁没有写入。');
    patches[name] = patchWelcome(result.source, labels);
    counts[name] = result.count;
  }
  patches.host = patchHostCatalog(original.host.toString('utf8'), dictionary);
  patches.editor = patchEditor(original.editor.toString('utf8'), labels);
  for (const name of ['sessions', 'editor']) {
    patches[name] = replaceExactly(patches[name], '8548,"New Agent Window"',
      '8548,' + JSON.stringify(labels['New Agent Window']));
  }
  let status = original.status.toString('utf8');
  for (const [prefix, text] of [
    ['GENERIC_WINDSURF_STATUS_BAR_TEXT=', 'Devin - Settings'],
    ['this.planInfoItem.text=', 'Free - Upgrade Now'],
  ]) {
    status = replaceExactly(status, prefix + JSON.stringify(text), prefix + JSON.stringify(labels[text]));
  }
  patches.status = status;

  // 只更新应用已经登记的三个资源校验值，其余产品配置原样保留。
  let productText = original.product.toString('utf8');
  const product = JSON.parse(productText);
  for (const name of ['chat', 'sessions', 'editor']) {
    const key = files[name].path.slice('out/'.length);
    const existing = product.checksums[key];
    if (existing !== integrity(original[name])) throw new Error('原应用资源校验失败：' + key);
    productText = replaceExactly(productText, JSON.stringify(existing), JSON.stringify(integrity(patches[name])));
  }
  patches.product = productText;
  return { patches: Object.fromEntries(Object.entries(patches).map(([name, text]) => [name, Buffer.from(text)])), counts };
}
