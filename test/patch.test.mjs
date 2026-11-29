import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { files, upstreamDictionarySha256 } from '../lib/build.mjs';
import { apply, identifyState, openInstallation, restore, status } from '../lib/install.mjs';
import { hash, mergeCatalog, patchEmbeddedCatalog, patchHostCatalog, replaceExactly } from '../lib/patch.mjs';

test('译文只替换已有文本并保留插值、链接和标签', () => {
  const catalog = { panel: {
    title: 'Project',
    hint: 'Hello {{name}}',
    help: 'Open https://example.com/help',
    markup: '<strong>Read</strong>',
    details: { done: 'Done' },
  } };
  const count = mergeCatalog(catalog, { panel: {
    title: '项目',
    hint: '你好',
    help: '打开 https://different.example.com/help',
    markup: '阅读',
    'details.done': '完成',
    absent: '额外内容',
  } });
  assert.equal(count, 2);
  assert.deepEqual(catalog, { panel: {
    title: '项目',
    hint: 'Hello {{name}}',
    help: 'Open https://example.com/help',
    markup: '<strong>Read</strong>',
    details: { done: '完成' },
  } });
});

test('嵌入翻译表保留字符串外的程序，并拒绝模板插值', () => {
  const original = "let demo=JSON.parse('{\"panel\":{\"title\":\"Project\",\"untouched\":\"Original\"}}');\nfinish(demo);";
  const result = patchEmbeddedCatalog(original, 'let demo=JSON.parse(', { panel: { title: '项目' } });
  assert.equal(result.count, 1);
  assert.ok(result.source.endsWith('finish(demo);'));
  let actual;
  runInNewContext(result.source, { finish: value => { actual = JSON.stringify(value); } });
  assert.deepEqual(JSON.parse(actual), { panel: { title: '项目', untouched: 'Original' } });
  const template = String.fromCharCode(96);
  assert.throws(() => patchEmbeddedCatalog('let demo=JSON.parse(' + template + '$' + '{unknown}' + template + ')',
    'let demo=JSON.parse(', {}), /动态表达式/);
});

test('页面加载翻译前合并已有词条，位置异常时停止', () => {
  const example = [
    "const Fu={panel:{title:'Project',untouched:'Original'}};",
    'const Iu={};',
    'const at={isInitialized:false};',
    'function gf(t){globalThis.registered={translation:t?JSON.parse(JSON.stringify(Fu)):Fu,review:Iu};at.isInitialized=true;}',
    'at.isInitialized||gf();',
  ].join('\n');
  const patched = patchHostCatalog(example, { panel: { title: '项目', missing: '额外内容' } });
  const context = {};
  runInNewContext(patched, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.registered.translation)), {
    panel: { title: '项目', untouched: 'Original' },
  });
  assert.throws(() => patchHostCatalog(example.replace('||gf()', '||another()'), {}), /位置已变化/);
  assert.throws(() => patchHostCatalog(example + '\nat.isInitialized||gf();', {}), /多个匹配/);
});

test('精确替换会检查次数，保留替换文本里的美元符号', () => {
  assert.equal(replaceExactly('ANormalBNormalC', 'Normal', '$1', 2), 'A$1B$1C');
  assert.throws(() => replaceExactly('NormalNormal', 'Normal', '标准'), /多个匹配/);
  assert.throws(() => replaceExactly('Lite', 'Normal', '标准'), /位置已变化/);
});

test('原版标志不会由陌生文件冒充，完整补丁和未知变更可区分', () => {
  const known = Object.fromEntries(Object.keys(files).map(name => [name, Buffer.from('patched ' + name)]));
  const trusted = { manifest: { translated: Object.fromEntries(Object.entries(known).map(([name, bytes]) => [name, hash(bytes)])) } };
  assert.equal(identifyState(known, null), 'unknown');
  assert.equal(identifyState(known, trusted), 'localized');
  assert.equal(identifyState({ ...known, chat: Buffer.from('a different patch') }, trusted), 'unknown');
});

test('打包的上游词表字节与发布包一致', () => {
  const data = readFileSync(new URL('../translations/upstream-v1.3.1.json', import.meta.url));
  assert.equal(hash(data), upstreamDictionarySha256);
  assert.equal(JSON.parse(data).nav.newSession, '新建会话');
});

test('版本不符时不写应用，备份位置与应用重叠时拒绝', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'devin-zh-fixture-'));
  const install = join(root, 'fake-install');
  const app = join(install, 'resources', 'app');
  const backupRoot = join(root, 'backups');
  const paths = Object.values(files).map(file => join(app, file.path));
  mkdirSync(app, { recursive: true });
  for (const file of paths) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from('{}'));
  }
  let context;
  t.after(() => {
    const cleanup = new Set([root, install, join(install, 'resources'), app, backupRoot]);
    for (const file of paths) {
      unlinkSync(file);
      let parent = dirname(file);
      while (parent !== app) {
        cleanup.add(parent);
        parent = dirname(parent);
      }
    }
    if (context) cleanup.add(context.backup);
    for (const directory of [...cleanup].sort((left, right) => right.length - left.length)) {
      if (existsSync(directory)) rmdirSync(directory);
    }
  });
  assert.throws(() => openInstallation(install, join(app, 'backups')), /分开/);
  context = openInstallation(install, backupRoot);
  assert.throws(() => status(context), /只支持/);
  assert.throws(() => apply(context, {}, {}, () => assert.fail('unsupported build would be modified')), /只支持/);
  assert.throws(() => restore(context, () => assert.fail('missing backup would be used')), /找不到/);
  for (const file of paths) assert.equal(readFileSync(file, 'utf8'), '{}');
  assert.ok(!existsSync(context.backup));
  assert.ok(!existsSync(join(install, '.devin-zh-cn.operation.lock')));
  const lock = join(install, '.devin-zh-cn.operation.lock');
  writeFileSync(lock, 'another process');
  try {
    const otherBackup = openInstallation(install, join(root, 'another-backup'));
    assert.throws(() => apply(otherBackup, {}, {}, () => {}), /已有补丁操作锁/);
    assert.equal(readFileSync(lock, 'utf8'), 'another process');
    assert.ok(!existsSync(otherBackup.backup));
  } finally {
    unlinkSync(lock);
  }
});
