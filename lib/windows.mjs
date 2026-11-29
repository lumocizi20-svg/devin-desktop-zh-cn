import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

function registryLocations() {
  const query = [
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    '$paths = @(',
    "'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')",
    'Get-ItemProperty $paths -ErrorAction SilentlyContinue |',
    "Where-Object { $_.DisplayName -match '^Devin(?: Desktop)?(?: \\(.+\\))?$' } |",
    'ForEach-Object { $_.InstallLocation }',
  ].join('\n');
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], {
      encoding: 'utf8', timeout: 5_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function findInstallation(explicit) {
  const configured = explicit || process.env.DEVIN_INSTALL;
  const defaults = [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'Devin'),
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Devin'),
    process.env.ProgramW6432 && join(process.env.ProgramW6432, 'Devin'),
  ];
  const candidates = configured ? [configured] : [...defaults, ...registryLocations()];
  const found = new Map();
  for (const candidate of candidates.filter(Boolean)) {
    const directory = resolve(candidate);
    if (!existsSync(join(directory, 'Devin.exe')) || !existsSync(join(directory, 'resources', 'app', 'product.json'))) continue;
    const real = realpathSync(directory);
    found.set(real.toLowerCase(), real);
  }
  if (found.size !== 1) {
    throw new Error(found.size > 1
      ? '找到多个 Devin 安装，请用 --install-dir 指定要操作的安装目录。'
      : '找不到 Devin 安装，请用 --install-dir 指定包含 Devin.exe 的目录。');
  }
  return [...found.values()][0];
}

export function ensureDevinClosed() {
  const query = [
    "$running = @(Get-Process -ErrorAction Stop | Where-Object { $_.ProcessName -eq 'Devin' })",
    "if ($running.Count) { 'running' } else { 'stopped' }",
  ].join('\n');
  let state;
  try {
    state = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new Error('无法确认 Devin 是否已退出，未开始修改。');
  }
  if (state === 'running') throw new Error('请先保存工作并完全退出 Devin。');
  if (state !== 'stopped') throw new Error('无法确认 Devin 是否已退出，未开始修改。');
}
