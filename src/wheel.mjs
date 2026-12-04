import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const WHEEL = /\x1b\[<(\d+);(\d+);(\d+)M/g;
const XTERM_JS = '\x1bP>|xterm.js';
const BASE = 3;
const CHECK = 1000;

function versionOf(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(text || '');
  return m ? Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]) : null;
}

export function speedSet(value) {
  if (value === undefined || value === null || value === '') return false;
  const n = parseFloat(String(value));
  return !Number.isNaN(n) && n > 0;
}

function readJson(file) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function stampOf(files) {
  return files.map((file) => {
    try {
      const st = statSync(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return '-';
    }
  }).join('|');
}

export function settingsFiles(env, cwd, platform = process.platform) {
  const home = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const managed = platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json' : '/etc/claude-code/managed-settings.json';
  return [join(home, 'settings.json'), join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json'), managed];
}

export function vscodeWheel(env) {
  if (env.TERM_PROGRAM !== 'vscode') return false;
  if (env.CURSOR_TRACE_ID !== undefined || String(env.VSCODE_GIT_ASKPASS_MAIN || '').includes('cursor')) return false;
  const v = versionOf(env.TERM_PROGRAM_VERSION);
  return v !== null && !(v >= 1092000 && v < 1105000);
}

export function wheelFor(env = process.env, cwd = process.cwd(), platform = process.platform) {
  if (!vscodeWheel(env) || speedSet(env.CLAUDE_CODE_SCROLL_SPEED)) return null;
  return new Wheel(settingsFiles(env, cwd, platform));
}

export class Wheel {
  constructor(files = []) {
    this.files = files;
    this.off = false;
    this.accel = true;
    this.ready = false;
    this.tail = '';
    this.time = -Infinity;
    this.dir = 0;
    this.mult = BASE;
    this.frac = 0;
    this.sent = -Infinity;
    this.checked = -Infinity;
    this.stamp = null;
    this._settings();
  }

  _settings() {
    this.stamp = stampOf(this.files);
    let off = false;
    let accel = true;
    for (const file of this.files) {
      const s = readJson(file);
      if (!s) continue;
      if (s.env && typeof s.env === 'object' && speedSet(s.env.CLAUDE_CODE_SCROLL_SPEED)) off = true;
      if (typeof s.wheelScrollAccelerationEnabled === 'boolean') accel = s.wheelScrollAccelerationEnabled;
    }
    this.off = off;
    this.accel = accel;
  }

  _check(now) {
    if (now - this.checked < CHECK) return;
    this.checked = now;
    if (stampOf(this.files) !== this.stamp) this._settings();
  }

  rows(dir, now) {
    const gap = now - this.time;
    const same = dir === this.dir;
    this.time = now;
    this.dir = dir;
    if (same && gap < 5) return 1;
    if (!this.accel) return BASE;
    if (!same || gap > 500) {
      this.mult = Math.max(2, BASE);
      this.frac = 0;
    } else {
      const d = 0.5 ** (gap / 150);
      this.mult = Math.min(gap >= 80 ? 3 : 36, 1 + (this.mult - 1) * d + 7 * d);
    }
    const v = this.mult + this.frac;
    const n = Math.floor(v);
    this.frac = v - n;
    return n;
  }

  copies(dir, now) {
    const want = this.rows(dir, now);
    const first = now - this.sent > 40 ? 3 : 1;
    this.sent = now;
    return Math.max(1, want - first + 1);
  }

  input(buf, free = () => true, now = performance.now()) {
    const s = buf.toString('latin1');
    if (!this.ready) {
      this.tail = (this.tail + s).slice(-64);
      if (!this.tail.includes(XTERM_JS)) return buf;
      this.ready = true;
      this.tail = '';
    }
    if (!s.includes('\x1b[<')) return buf;
    let on = null;
    const out = s.replace(WHEEL, (m, b) => {
      const k = Number(b) & 67;
      if (k !== 64 && k !== 65) return m;
      if (on === null) {
        this._check(now);
        on = !this.off && free();
      }
      return on ? m.repeat(this.copies(k === 64 ? -1 : 1, now)) : m;
    });
    return out === s ? buf : Buffer.from(out, 'latin1');
  }
}
