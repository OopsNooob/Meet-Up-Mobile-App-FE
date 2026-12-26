#!/usr/bin/env node
/**
 * Tự động chạy `adb reverse` cho mọi thiết bị Android / Emulator đang kết nối
 * trước khi khởi động Metro (`pnpm start` / `pnpm start --dev-client`), hoặc
 * chạy riêng bằng `pnpm adb:reverse` sau khi rút/cắm lại cáp USB.
 *
 * Không bao giờ làm dừng `expo start` nếu thiếu `adb` hoặc chưa cắm thiết bị.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_PORTS = [8081, 3000];

function resolvePorts() {
  const raw = process.env.ADB_REVERSE_PORTS;
  if (!raw) return DEFAULT_PORTS;
  const parsed = raw
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((port) => Number.isInteger(port) && port > 0 && port < 65536);
  return parsed.length > 0 ? parsed : DEFAULT_PORTS;
}

function resolveAdbBinary() {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const candidates = [];

  if (process.env.ANDROID_HOME) {
    candidates.push(path.join(process.env.ANDROID_HOME, 'platform-tools', exe));
  }
  if (process.env.ANDROID_SDK_ROOT) {
    candidates.push(path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', exe));
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', exe));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(os.homedir(), 'Library', 'Android', 'sdk', 'platform-tools', exe));
  } else {
    candidates.push(path.join(os.homedir(), 'Android', 'Sdk', 'platform-tools', exe));
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'adb';
}

function main() {
  const adb = resolveAdbBinary();
  const ports = resolvePorts();

  let output;
  try {
    output = execFileSync(adb, ['devices'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      console.log('[adb-reverse] adb not found — skipping.');
    } else {
      console.log('[adb-reverse] Could not query Android devices — skipping.');
    }
    return;
  }

  const ready = [];
  const issues = [];
  for (const line of output.split(/\r?\n/)) {
    const readyMatch = /^(\S+)\s+device(?:\s|$)/.exec(line.trim());
    if (readyMatch) {
      ready.push(readyMatch[1]);
      continue;
    }
    const issueMatch = /^(\S+)\s+(unauthorized|offline)(?:\s|$)/.exec(line.trim());
    if (issueMatch) {
      issues.push(`${issueMatch[1]} (${issueMatch[2]})`);
    }
  }

  if (issues.length > 0) {
    console.warn(`[adb-reverse] Device not ready: ${issues.join(', ')}`);
  }
  if (ready.length === 0) {
    console.log('[adb-reverse] No Android devices connected — skipping.');
    return;
  }

  for (const serial of ready) {
    const mapped = [];
    for (const port of ports) {
      try {
        execFileSync(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], {
          timeout: 5000,
          stdio: 'pipe',
        });
        mapped.push(`tcp:${port}`);
      } catch {
        console.warn(`[adb-reverse] ${serial}: failed to map tcp:${port}`);
      }
    }
    if (mapped.length > 0) {
      console.log(`[adb-reverse] ${serial}: ${mapped.join(', ')}`);
    }
  }
}

try {
  main();
} catch {
  // Never block Metro startup
}

