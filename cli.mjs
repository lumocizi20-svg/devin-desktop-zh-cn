import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { upstreamDictionarySha256, version } from './lib/build.mjs';
import { apply, openInstallation, preview, restore, status } from './lib/install.mjs';
import { hash } from './lib/patch.mjs';
import { ensureDevinClosed, findInstallation } from './lib/windows.mjs';

const usage = [
  'Devin Desktop 社区简体中文补丁',
  '',
  'node cli.mjs [preview|status|apply|restore] [--install-dir 路径] [--backup-dir 路径]',
  '',
  'preview   检查版本、原版指纹和生成结果（默认命令）',
  'status    查看是否已应用及有无备份',
  'apply     备份原文件并应用汉化',
  'restore   从此安装对应的原版备份恢复',
  '',
  'apply 和 restore 前请保存工作并完全退出 Devin。',
].join('\n');

const displayState = {
  original: '原版文件',
  localized: '已应用本项目汉化',
  partial: '部分文件已汉化，可以重新应用或恢复',
  unknown: '存在未识别的本地改动',
};

function loadTranslations() {
  const source = readFileSync(new URL('./translations/upstream-v1.3.1.json', import.meta.url));
  if (hash(source) !== upstreamDictionarySha256) throw new Error('上游词表的 SHA-256 不匹配。');
  return [
    JSON.parse(source),
    JSON.parse(readFileSync(new URL('./translations/labels.json', import.meta.url), 'utf8')),
  ];
}

function printState(state) {
  console.log('当前状态：' + displayState[state]);
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'install-dir': { type: 'string' },
      'backup-dir': { type: 'string' },
    },
  });
  if (values.help) return console.log(usage);
  const [command = 'preview'] = positionals;
  if (positionals.length > 1 || !['preview', 'status', 'apply', 'restore'].includes(command)) {
    throw new Error('未知命令，使用 --help 查看帮助。');
  }
  if (process.platform !== 'win32') throw new Error('首版只支持 Windows。');
  const install = findInstallation(values['install-dir']);
  const backupRoot = values['backup-dir'] || join(process.env.LOCALAPPDATA || homedir(), 'DevinZhCn', 'backups');
  const context = openInstallation(install, backupRoot);
  console.log('支持的版本：' + version);
  console.log('安装目录：' + context.install);
  if (command === 'status') {
    const result = status(context);
    printState(result.state);
    if (result.hasBackup) console.log('原版备份：' + context.backup);
    return;
  }
  if (command === 'preview') {
    const result = preview(context, ...loadTranslations());
    printState(result.state);
    console.log('预览通过：' + result.fileCount + ' 个目标文件。聊天和会话译文分别匹配 ' +
      result.counts.chat + '、' + result.counts.sessions + ' 条。');
    return;
  }
  ensureDevinClosed();
  const result = command === 'apply'
    ? apply(context, ...loadTranslations(), ensureDevinClosed)
    : restore(context, ensureDevinClosed);
  printState(result.state);
  console.log('原版备份：' + context.backup);
  if (result.changed) console.log('文件校验通过，可以重新打开 Devin。');
}

try {
  main();
} catch (error) {
  console.error('操作未完成：' + error.message);
  process.exitCode = 1;
}
