import { readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { WordBook } from './zwnj.mjs';

const TAIL = 4 * 1024 * 1024;
const STEP = 8 * 1024 * 1024;
const KEEP = 3 * 1024 * 1024;
const BACK = 4 * 1024 * 1024;
const LONG = 2 * 1024 * 1024;
const PAST = 3 * 1024 * 1024;
const CAP = 4000;
const SHORTEST = 8;
const SCAN = 2000;
const SLACK = 2000;
const QUIET = 1000;
const RTL_BYTES = [0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xdb];
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const GRAM = 8;
const BITS = 1 << 25;
const MEMO = 20000;

export function signature(text) {
  return String(text).replace(/\]\([^)\s]*\)/g, ']').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
}

export function shape(text) {
  return String(text)
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/[\s\p{M}\p{Cf}*_`#|>~\[\]\u2500-\u259f\ufe00-\ufe0f\ufffd\u{1f3fb}-\u{1f3ff}]+/gu, '')
    .toLowerCase();
}

const MIXED = /[A-Za-z0-9]/;
const LINE_HEAD = /^\s*(?:(?:[-*+>\u2022]|\d{1,3}[.)]|#{1,6})\s+)*/;

function shortLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const body = line.replace(LINE_HEAD, '');
    if (body.length > 1 && body.length < 40 && MIXED.test(body) && RTL.test(body) && signature(body).length < SHORTEST) out.push(shape(body));
  }
  return out;
}

const COUNTED = /[\p{L}\p{N}]/u;

export function breaks(text) {
  const parts = String(text).replace(/\]\([^)\s]*\)/g, ']').replace(/[^\p{L}\p{N}\u200c]+/gu, '').toLowerCase().split(/\u200c+/);
  return parts.map((part, k) => (part && k < parts.length - 1 ? `${'0'.repeat(part.length - 1)}1` : '0'.repeat(part.length))).join('');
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

export function textsOf(entry, cap = Infinity) {
  const out = [];
  if (!entry || typeof entry !== 'object') return out;
  if (typeof entry.summary === 'string') out.push(entry.summary);
  if (typeof entry.display === 'string') out.push(entry.display);
  if (entry.pluginRow && entry.pluginRow.data) collect(entry.pluginRow.data.value, out);
  const content = entry.message && entry.message.content;
  if (typeof content === 'string') {
    out.push(content);
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const from = out.length;
      if (block.type === 'text') collect(block.text, out);
      else if (block.type === 'thinking') collect(block.thinking, out);
      else if (block.type === 'tool_use') collect(block.input, out);
      else if (block.type === 'tool_result') {
        if (typeof block.content === 'string') out.push(block.content);
        else if (Array.isArray(block.content)) for (const part of block.content) if (part && part.type === 'text') collect(part.text, out);
      }
      if (block.type !== 'text') for (let k = from; k < out.length; k++) if (out[k].length > cap) out[k] = out[k].slice(0, cap);
    }
  }
  return out;
}

const hashOf = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

const rtlBytes = (line) => RTL_BYTES.some((b) => line.includes(b));

const mix = (h) => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

class Grams {
  constructor() {
    this.bits = null;
    this.top = 1;
    for (let k = 1; k < GRAM; k++) this.top = Math.imul(this.top, 31);
  }

  _each(s, visit) {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
      if (i >= GRAM) h = (h - Math.imul(s.charCodeAt(i - GRAM), this.top)) | 0;
      h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
      if (i >= GRAM - 1 && !visit(mix(h), mix(h ^ 0x9e3779b9))) return false;
    }
    return true;
  }

  add(s) {
    if (!this.bits) this.bits = new Uint32Array(BITS >>> 5);
    const bits = this.bits;
    this._each(s, (a, b) => {
      a &= BITS - 1;
      b &= BITS - 1;
      bits[a >>> 5] |= 1 << (a & 31);
      bits[b >>> 5] |= 1 << (b & 31);
      return true;
    });
  }

  has(s) {
    const bits = this.bits;
    if (!bits) return false;
    return this._each(s, (a, b) => {
      a &= BITS - 1;
      b &= BITS - 1;
      return (bits[a >>> 5] & (1 << (a & 31))) !== 0 && (bits[b >>> 5] & (1 << (b & 31))) !== 0;
    });
  }
}

const surplus = (s) => {
  if (s.length <= KEEP) return 0;
  const cut = s.indexOf('\n', s.length - KEEP);
  return cut >= 0 ? cut : s.length - KEEP;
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
    this.pending = false;
    this.told = -Infinity;
    this.grams = new Grams();
    this.words = new WordBook();
    this.split = new Map();
    this.short = new Set();
  }

  _short(text) {
    if (this.short.size > MEMO) this.short.clear();
    for (const line of shortLines(text)) this.short.add(line);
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
    this.files.set(file, { offset, rest: Buffer.alloc(0), skip: offset > 0, sig: '', form: '', mask: '', ...this._fresh() });
  }

  _fresh() {
    return { back: 0, hrest: Buffer.alloc(0), hbig: false, hsig: '', hform: '', hmask: '', seen: new Set() };
  }

  _scan() {
    const now = this.clock();
    if (now - this.scanned < SCAN) return;
    this.scanned = now;
    this._track(join(this.home, 'history.jsonl'));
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
      f.mask = '';
      Object.assign(f, this._fresh());
    }
    if (size === f.offset) return false;
    let buf = Buffer.alloc(Math.min(size - f.offset, STEP));
    let fd;
    let got = 0;
    try {
      fd = openSync(file, 'r');
      got = readSync(fd, buf, 0, buf.length, f.offset);
    } catch {
      return false;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    while (got > 0 && buf[got - 1] === 0) got--;
    if (got <= 0) return false;
    buf = buf.subarray(0, got);
    const at = f.offset;
    f.offset += got;
    let data = Buffer.concat([f.rest, buf.includes(0) ? Buffer.from(buf.filter((x) => x !== 0)) : buf]);
    if (f.skip) {
      const nl = data.indexOf(10);
      if (nl < 0) {
        f.rest = Buffer.alloc(0);
        return false;
      }
      data = data.subarray(nl + 1);
      f.skip = false;
      f.back = at + nl + 1;
    }
    const last = data.lastIndexOf(10);
    f.rest = Buffer.from(data.subarray(last + 1));
    if (last < 0) return false;
    let added = false;
    for (let a = 0; a < last;) {
      let b = data.indexOf(10, a);
      if (b < 0 || b > last) b = last;
      const line = data.subarray(a, b);
      a = b + 1;
      if (!rtlBytes(line)) continue;
      let entry;
      try { entry = JSON.parse(line.toString('utf8')); } catch { continue; }
      for (const text of textsOf(entry)) {
        if (!RTL.test(text)) continue;
        const s = signature(text);
        this._short(text);
        added = true;
        if (s.length < SHORTEST) continue;
        f.sig += `\n${s}`;
        f.mask += `\n${this._mask(entry, text, s)}`;
        f.form += `\n${shape(text)}`;
        this.grams.add(s);
      }
    }
    const old = surplus(f.sig);
    f.sig = f.sig.slice(old);
    f.mask = f.mask.slice(old);
    f.form = f.form.slice(surplus(f.form));
    return added;
  }

  _mask(entry, text, s) {
    if (entry.pluginRow) return '?'.repeat(s.length);
    if (!text.includes('\u200c')) return '0'.repeat(s.length);
    if (entry.type === 'assistant') this.words.learn(text);
    return breaks(text);
  }

  _past(file, f) {
    const start = Math.max(0, f.back - BACK);
    let buf = Buffer.alloc(f.back - start);
    let fd;
    try {
      fd = openSync(file, 'r');
      const got = readSync(fd, buf, 0, buf.length, start);
      if (got < buf.length) buf = buf.subarray(0, got);
    } catch {
      f.back = 0;
      return false;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    f.back = start;
    const data = f.hbig ? buf : Buffer.concat([buf, f.hrest]);
    let end = data.length;
    if (f.hbig) {
      end = data.lastIndexOf(10) + 1;
      if (end === 0) return false;
      f.hbig = false;
    }
    let from = 0;
    f.hrest = Buffer.alloc(0);
    if (start > 0) {
      from = data.indexOf(10) + 1;
      if (from === 0) from = end;
      if (from > LONG) f.hbig = true;
      else f.hrest = Buffer.from(data.subarray(0, from));
    }
    let added = false;
    for (let a = from; a < end && f.hsig.length < PAST;) {
      let b = data.indexOf(10, a);
      if (b < 0 || b > end) b = end;
      const line = data.subarray(a, b);
      a = b + 1;
      if (line.length > LONG || !rtlBytes(line)) continue;
      let entry;
      try { entry = JSON.parse(line.toString('utf8')); } catch { continue; }
      for (const text of textsOf(entry, CAP)) {
        if (!RTL.test(text)) continue;
        const s = signature(text);
        const h = hashOf(s);
        if (f.seen.has(h)) continue;
        this._short(text);
        if (s.length < SHORTEST) continue;
        f.seen.add(h);
        f.hsig += `\n${s}`;
        f.hmask += `\n${this._mask(entry, text, s)}`;
        f.hform += `\n${shape(text)}`;
        this.grams.add(s);
        added = true;
      }
    }
    if (f.hsig.length >= PAST) f.back = 0;
    return added;
  }

  refresh() {
    this._scan();
    let added = false;
    for (const [file, f] of this.files) if (this._read(file, f)) added = true;
    let busy = false;
    for (const [file, f] of this.files) {
      if (f.back <= 0) continue;
      if (this._past(file, f)) this.pending = true;
      busy = f.back > 0;
      break;
    }
    const now = this.clock();
    if (this.pending && (added || !busy || now - this.told >= QUIET)) {
      this.pending = false;
      this.told = now;
      added = true;
    }
    if (added) {
      this.version++;
      if (this.memo.size > MEMO) this.memo.clear();
      for (const [key, found] of this.memo) if (found !== 2) this.memo.delete(key);
      if (this.split.size > MEMO) this.split.clear();
      for (const [key, found] of this.split) if (found === null) this.split.delete(key);
    }
    return added;
  }

  knows(text) {
    const s = signature(text);
    if (s.length < SHORTEST) return this.short.has(shape(text)) ? 2 : null;
    const form = shape(text);
    const key = `${s}\n${form}`;
    let found = this.memo.get(key);
    if (found === undefined) {
      found = 0;
      if (this.grams.has(s)) for (const f of this.files.values()) {
        if (f.sig.includes(s)) found = Math.max(found, f.form.includes(form) ? 2 : 1);
        if (found < 2 && f.hsig.includes(s)) found = Math.max(found, f.hform.includes(form) ? 2 : 1);
        if (found === 2) break;
      }
      this.memo.set(key, found);
    }
    return found;
  }
  _written(s) {
    let found = this.split.get(s);
    if (found !== undefined) return found;
    found = null;
    if (this.grams.has(s)) for (const f of this.files.values()) {
      for (const [sig, mask] of [[f.sig, f.mask], [f.hsig, f.hmask]]) {
        for (let at = sig.lastIndexOf(s), n = 0; at >= 0 && n < 8 && found === null; at = at > 0 ? sig.lastIndexOf(s, at - 1) : -1, n++) {
          const part = mask.slice(at, at + s.length);
          if (!part.includes('?')) found = part;
        }
      }
      if (found !== null) break;
    }
    this.split.set(s, found);
    return found;
  }

  halves(text) {
    const s = signature(text);
    return placeHalves(text, s, s.length < SHORTEST ? null : this._written(s));
  }
}

export function placeHalves(text, s, found) {
  if (found === null) return null;
  const out = [];
  let n = 0;
  let i = 0;
  for (const c of text) {
    i += c.length;
    if (!COUNTED.test(c)) continue;
    n += c.toLowerCase().length;
    if (found[n - 1] === '1') out.push(i - 1);
  }
  return n === s.length ? out : null;
}
