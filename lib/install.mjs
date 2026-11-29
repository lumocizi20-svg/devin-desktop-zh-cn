import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { commit, files, version } from './build.mjs';
import { buildPatch, hash } from './patch.mjs';

const names = Object.keys(files);
const manifestName = 'manifest.json';
const lockName = '.devin-zh-cn.operation.lock';
const samePath = (left, right) => process.platform === 'win32'
  ? left.toLowerCase() === right.toLowerCase() : left === right;

function inside(parent, child) {
  const difference = relative(parent, child);
  return !difference || (!isAbsolute(difference) && difference !== '..' && !difference.startsWith('..' + sep));
}

export function openInstallation(root, backupRoot) {
  const install = realpathSync(root);
  const app = realpathSync(join(install, 'resources', 'app'));
  if (!inside(install, app)) throw new Error('应用资源目录在安装路径之外。');
  const installationId = hash(process.platform === 'win32' ? install.toLowerCase() : install).slice(0, 12);
  const backup = resolve(backupRoot, version + '-' + installationId);
  if (inside(app, backup) || inside(backup, app)) throw new Error('备份目录需要与应用资源目录分开。');
  return { install, app, backup };
}

function readResource(context, name) {
  const expected = join(context.app, files[name].path);
  const actual = realpathSync(expected);
  if (!samePath(expected, actual) || !lstatSync(actual).isFile()) {
    throw new Error('应用文件被重定向：' + files[name].path);
  }
  return readFileSync(actual);
}

function readBuild(context) {
  const productData = readResource(context, 'product');
  const product = JSON.parse(productData);
  if (product.windsurfVersion !== version || product.commit !== commit) {
    throw new Error('只支持 Devin Desktop ' + version + ' 的指定构建。当前版本：' + (product.windsurfVersion || '未知'));
  }
  return Object.fromEntries(names.map(name => [name, name === 'product' ? productData : readResource(context, name)]));
}

function readBackup(context) {
  if (!existsSync(context.backup)) return null;
  const actual = realpathSync(context.backup);
  if (inside(context.app, actual) || inside(actual, context.app) || lstatSync(context.backup).isSymbolicLink()) {
    throw new Error('备份目录被重定向或与应用目录重叠。');
  }
  const manifestPath = join(context.backup, manifestName);
  if (!existsSync(manifestPath)) return null;
  if (!lstatSync(manifestPath).isFile()) throw new Error('备份清单不是普通文件。');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.format !== 1 || manifest.version !== version || manifest.commit !== commit ||
      typeof manifest.install !== 'string' || !samePath(manifest.install, context.install)) {
    throw new Error('备份清单与这个安装或版本不匹配。');
  }
  const original = {};
  for (const name of names) {
    const archived = join(context.backup, name + '.original');
    if (!lstatSync(archived).isFile() || !/^[a-f0-9]{64}$/.test(manifest.translated?.[name] || '')) {
      throw new Error('备份清单或文件不完整：' + name);
    }
    original[name] = readFileSync(archived);
    if (hash(original[name]) !== files[name].sha256) throw new Error('原版备份的哈希不匹配：' + name);
  }
  return { manifest, original };
}

export function identifyState(current, backup) {
  const matches = names.map(name => {
    const digest = hash(current[name]);
    if (digest === files[name].sha256) return 'original';
    if (digest === backup?.manifest.translated[name]) return 'localized';
    return 'unknown';
  });
  if (matches.includes('unknown')) return 'unknown';
  if (matches.every(state => state === 'original')) return 'original';
  if (matches.every(state => state === 'localized')) return 'localized';
  return 'partial';
}

export function status(context) {
  const current = readBuild(context);
  const backup = readBackup(context);
  return { state: identifyState(current, backup), hasBackup: !!backup };
}

function checkSyntax(patches) {
  const staging = mkdtempSync(join(tmpdir(), 'devin-zh-cn-check-'));
  try {
    for (const name of names.filter(name => name !== 'product')) {
      const candidate = join(staging, name + (name === 'status' ? '.cjs' : '.mjs'));
      try {
        writeFileSync(candidate, patches[name], { flag: 'wx' });
        execFileSync(process.execPath, ['--check', candidate], {
          stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 30_000,
        });
      } catch {
        throw new Error('汉化后的脚本语法检查未通过：' + files[name].path);
      } finally {
        if (existsSync(candidate)) unlinkSync(candidate);
      }
    }
  } finally {
    rmdirSync(staging);
  }
}

function planChanges(context, dictionary, labels) {
  const current = readBuild(context);
  const backup = readBackup(context);
  const state = identifyState(current, backup);
  if (state === 'unknown') {
    throw new Error('应用包含本工具未识别的改动。请先还原旧补丁或使用相同版本的原版安装。');
  }
  const original = backup?.original || current;
  const result = buildPatch(original, dictionary, labels);
  const translated = Object.fromEntries(names.map(name => [name, hash(result.patches[name])]));
  if (backup && names.some(name => translated[name] !== backup.manifest.translated[name])) {
    throw new Error('备份来自另一版补丁。请先用原备份还原，再单独保存那份备份。');
  }
  return { ...result, current, original, backup, state, translated };
}

export function preview(context, dictionary, labels) {
  const plan = planChanges(context, dictionary, labels);
  checkSyntax(plan.patches);
  return { state: plan.state, counts: plan.counts, fileCount: names.length };
}

function atomicReplace(destination, data) {
  const temporary = destination + '.devin-zh-cn-' + randomUUID() + '.tmp';
  writeFileSync(temporary, data, { flag: 'wx' });
  try {
    renameSync(temporary, destination);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

function withLock(context, action) {
  // 锁属于安装目录。更换备份目录后，两个进程仍然不能同时改同一份 Devin。
  const lock = join(context.install, lockName);
  let descriptor;
  try {
    descriptor = openSync(lock, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('此安装已有补丁操作锁：' + lock);
    throw error;
  }
  try {
    writeFileSync(descriptor, String(process.pid) + '\n');
    return action();
  } finally {
    closeSync(descriptor);
    unlinkSync(lock);
  }
}

function saveBackup(context, plan) {
  if (plan.backup) return;
  mkdirSync(context.backup, { recursive: true });
  const actual = realpathSync(context.backup);
  if (inside(context.app, actual) || inside(actual, context.app) || lstatSync(context.backup).isSymbolicLink()) {
    throw new Error('实际备份目录与应用目录重叠或已被重定向。');
  }
  for (const name of names) {
    const archived = join(context.backup, name + '.original');
    if (!existsSync(archived)) writeFileSync(archived, plan.original[name], { flag: 'wx' });
    if (!lstatSync(archived).isFile() || hash(readFileSync(archived)) !== files[name].sha256) {
      throw new Error('原版备份的校验失败：' + name);
    }
  }
  const manifest = { format: 1, version, commit, install: context.install, translated: plan.translated };
  atomicReplace(join(context.backup, manifestName), JSON.stringify(manifest, null, 2) + '\n');
}

function writeFiles(context, from, to) {
  const changed = [];
  try {
    for (const name of names) {
      const destination = join(context.app, files[name].path);
      if (!readFileSync(destination).equals(from[name])) throw new Error('操作期间应用文件发生变化：' + files[name].path);
      if (from[name].equals(to[name])) continue;
      atomicReplace(destination, to[name]);
      changed.push(name);
    }
    const current = readBuild(context);
    if (names.some(name => !current[name].equals(to[name]))) throw new Error('写入后的文件校验失败。');
  } catch (error) {
    const conflicts = [];
    for (const name of changed.reverse()) {
      const destination = join(context.app, files[name].path);
      try {
        if (!readFileSync(destination).equals(to[name])) throw new Error('文件已变化');
        atomicReplace(destination, from[name]);
      } catch {
        conflicts.push(files[name].path);
      }
    }
    if (conflicts.length) {
      throw new Error(error.message + ' 回滚时遇到冲突：' + conflicts.join('、') + '。原版备份位于 ' + context.backup);
    }
    throw error;
  }
}

export function apply(context, dictionary, labels, beforeWrite) {
  return withLock(context, () => {
    const plan = planChanges(context, dictionary, labels);
    if (plan.state === 'localized') return { state: 'localized', changed: false };
    checkSyntax(plan.patches);
    saveBackup(context, plan);
    beforeWrite();
    writeFiles(context, plan.current, plan.patches);
    return { state: 'localized', changed: true, counts: plan.counts };
  });
}

export function restore(context, beforeWrite) {
  if (!existsSync(join(context.backup, manifestName))) throw new Error('找不到此安装的补丁备份。');
  return withLock(context, () => {
    const current = readBuild(context);
    const backup = readBackup(context);
    if (!backup) throw new Error('找不到此安装的原版备份。');
    const state = identifyState(current, backup);
    if (state === 'unknown') throw new Error('应用含有此补丁以外的改动，未用旧备份覆盖。');
    if (state === 'original') return { state, changed: false };
    beforeWrite();
    writeFiles(context, current, backup.original);
    return { state: 'original', changed: true };
  });
}
