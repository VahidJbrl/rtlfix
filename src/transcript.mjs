import { readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const TAIL = 4 * 1024 * 1024;
const STEP = 8 * 1024 * 1024;
const KEEP = 3 * 1024 * 1024;
const SHORTEST = 8;
const SCAN = 2000;
const SLACK = 2000;

export function signature(text) {
  return String(text).replace(/\]\([^)\s]*\)/g, ']').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
}

export function shape(text) {
  return String(text)
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/[\s\p{M}\p{Cf}*_`#|>~\[\]\u2500-\u259f\ufe00-\ufe0f\ufffd\u{1f3fb}-\u{1f3ff}]+/gu, '')
    .toLowerCase();
}

function collect(value, out, depth = 0) {
  if (typeof value === 'string') {
    if (value) out.push(value);
  } else if (Array.isArray(value)) {
    if (depth < 8) for (const v of value) collect(v, out, depth + 1);
  } else if (value && typeof value === 'object' && depth < 8) {
    for (const v of Object.values(value)) collect(v, out, depth + 1);
  }
}

export function textsOf(entry) {
  const out = [];
  if (!entry || typeof entry !== 'object') return out;
  if (typeof entry.summary === 'string') out.push(entry.summary);
  const content = entry.message && entry.message.content;
  if (typeof content === 'string') {
    out.push(content);
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text') collect(block.text, out);
      else if (block.type === 'thinking') collect(block.thinking, out);
      else if (block.type === 'tool_use') collect(block.input, out);
      else if (block.type === 'tool_result') {
        if (typeof block.content === 'string') out.push(block.content);
        else if (Array.isArray(block.content)) for (const part of block.content) if (part && part.type === 'text') collect(part.text, out);
      }
    }
  }
  return out;
}

const trim = (s) => {
  if (s.length <= KEEP) return s;
  const cut = s.indexOf('\n', s.length - KEEP);
  return cut >= 0 ? s.slice(cut) : s.slice(-KEEP);
};

const samePath = (a, b, platform) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const norm = (p) => {
    const s = p.replace(/[\\/]+$/, '');
    return platform === 'win32' ? s.replace(/\//g, '\\').toLowerCase() : s;
  };
  return norm(a) === norm(b);
};

export class Transcript {
  constructor({ cwd = process.cwd(), env = process.env, since = Date.now(), clock = Date.now, platform = process.platform } = {}) {
    this.home = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    this.cwd = cwd;
    this.dir = join(this.home, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
    this.since = since;
    this.clock = clock;
    this.platform = platform;
    this.files = new Map();
    this.version = 0;
    this.memo = new Map();
    this.scanned = -Infinity;
  }

  _ids() {
    const ids = [];
    const dir = join(this.home, 'sessions');
    let names = [];
    try { names = readdirSync(dir); } catch { return ids; }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      let info;
      try { info = JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { continue; }
      if (!info || typeof info.sessionId !== 'string' || !/^[\w-]+$/.test(info.sessionId)) continue;
      if (!samePath(info.cwd, this.cwd, this.platform) || !(Number(info.startedAt) >= this.since - 10000)) continue;
      ids.push(info.sessionId);
    }
    return ids;
  }

  _track(file) {
    if (this.files.has(file)) return;
    let size;
    try { size = statSync(file).size; } catch { return; }
    const offset = Math.max(0, size - TAIL);
    this.files.set(file, { offset, rest: Buffer.alloc(0), skip: offset > 0, sig: '', form: '' });
  }

  _scan() {
    const now = this.clock();
    if (now - this.scanned < SCAN) return;
    this.scanned = now;
    const ids = this._ids();
    for (const id of ids) this._track(join(this.dir, `${id}.jsonl`));
    if (ids.length) return;
    let names = [];
    try { names = readdirSync(this.dir); } catch { return; }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const file = join(this.dir, name);
      if (this.files.has(file)) continue;
      try { if (statSync(file).mtimeMs >= this.since - SLACK) this._track(file); } catch { }
    }
  }

  _read(file, f) {
    let size;
    try { size = statSync(file).size; } catch { return false; }
    if (size < f.offset) {
      f.offset = 0;
      f.rest = Buffer.alloc(0);
      f.skip = false;
      f.sig = '';
      f.form = '';
    }
    if (size === f.offset) return false;
    const len = Math.min(size - f.offset, STEP);
    const buf = Buffer.alloc(len);
    let fd;
    try {
      fd = openSync(file, 'r');
      readSync(fd, buf, 0, len, f.offset);
    } catch {
      return false;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    f.offset += len;
    let data = Buffer.concat([f.rest, buf]);
    if (f.skip) {
      const nl = data.indexOf(10);
      if (nl < 0) {
        f.rest = Buffer.alloc(0);
        return false;
      }
      data = data.subarray(nl + 1);
      f.skip = false;
    }
    const last = data.lastIndexOf(10);
    f.rest = Buffer.from(data.subarray(last + 1));
    if (last < 0) return false;
    let added = false;
    for (const line of data.subarray(0, last).toString('utf8').split('\n')) {
      if (!line) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      for (const text of textsOf(entry)) {
        const s = signature(text);
        if (s.length < SHORTEST) continue;
        f.sig += `\n${s}`;
        f.form += `\n${shape(text)}`;
        added = true;
      }
    }
    f.sig = trim(f.sig);
    f.form = trim(f.form);
    return added;
  }

  refresh() {
    this._scan();
    let added = false;
    for (const [file, f] of this.files) if (this._read(file, f)) added = true;
    if (added) {
      this.version++;
      this.memo.clear();
    }
    return added;
  }

  knows(text) {
    const s = signature(text);
    if (s.length < SHORTEST) return null;
    const form = shape(text);
    const key = `${s}\n${form}`;
    let found = this.memo.get(key);
    if (found === undefined) {
      found = 0;
      for (const f of this.files.values()) {
        if (!f.sig.includes(s)) continue;
        found = Math.max(found, f.form.includes(form) ? 2 : 1);
        if (found === 2) break;
      }
      this.memo.set(key, found);
    }
    return found;
  }
}
