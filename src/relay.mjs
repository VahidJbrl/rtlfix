import {
  bidiClass, isRtlLetter, needsLtrMark, resolveLevels, visualOrder, mirrorOf, paragraphLevel, bracketType, fromVisual, leansRtl, aloneEnding,
  L, R, AL, EN, ET, ES, AN, ON,
} from './bidi.mjs';
import { shapeCps, isArabic } from './shaping.mjs';
import { halfSpaces, WordBook } from './zwnj.mjs';
import { Typed } from './typed.mjs';
import { cpWidth } from './width.mjs';
import { withBaseKey } from './keys.mjs';
import { eraseSelection, wordAt } from './erase.mjs';
import { isBox, isJunction, isColumnRule, isEdge, isSpace } from './cells.mjs';
import { isPiTitle, layersOf, isBorder, quoteOf, framed, pointerAt, gapsIn, nameAt, titleParts } from './pi.mjs';

const DEC_SPECIAL = '◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';
const CHARSETS = {
  0: (cp) => (cp >= 0x60 && cp <= 0x7e ? DEC_SPECIAL[cp - 0x60] : null),
  A: (cp) => (cp === 0x23 ? '£' : null),
};
const charsetName = (cs) => Object.keys(CHARSETS).find((k) => CHARSETS[k] === cs) || 'B';

function charsetRestore(relay, cs) {
  const g = relay.g;
  let s = `\x1b(${g[0]}`;
  const gl = relay.gl;
  if (gl !== 0) s += gl === 1 ? '\x0e' : gl === 2 ? '\x1bn' : '\x1bo';
  if ((CHARSETS[g[gl]] || null) !== cs) {
    const name = charsetName(cs);
    s += `\x1b${'()*+'[gl]}${name}`;
    g[gl] = name;
  }
  relay.cs = cs;
  return s;
}

const isFormatChar = (cp) =>
  (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) ||
  (cp >= 0x2060 && cp <= 0x206f) || cp === 0xfeff || cp === 0x061c;

const isRtlText = (cp) => cp >= 0x0590 && cp !== 0x200f && cp !== 0x061c && isRtlLetter(cp);

const MARKS = /^(?:[\p{S}*]\u{fe0f}?){1,2} +/u;
const DIRECTED = /[\u202a-\u202e\u2066-\u2069]/;

export function titleText(text) {
  if (DIRECTED.test(text)) return text;
  const parts = titleParts(text);
  return parts ? parts.map((part, k) => (k % 2 ? turnedTitle(part) : part)).join('') : turnedTitle(text);
}

function turnedTitle(text) {
  const lead = (MARKS.exec(text) || [''])[0];
  const rest = text.slice(lead.length);
  const cps = Array.from(rest, (c) => c.codePointAt(0));
  if (!cps.some(isRtlText)) return text;
  if (paragraphLevel(cps) !== 1 && !leansRtl(cps)) return text;
  return `${lead}\u2067${rest}\u2069`;
}

const mayTitle = (st) => st.kind === ']' && st.buf !== null && (st.buf.length < 2 ? /^[012]?$/.test(st.buf) : /^[012];/.test(st.buf));

function titled(st, raw) {
  const body = st.buf;
  if (st.kind !== ']' || body === null || !/^[012];/.test(body)) return null;
  const intro = raw.charCodeAt(0) === 0x1b ? 2 : 1;
  if (raw.slice(intro, intro + body.length) !== body) return null;
  const text = body.slice(2);
  const fixed = titleText(text);
  return fixed === text ? null : raw.slice(0, intro + 2) + fixed + raw.slice(intro + body.length);
}

let ATTRS = new Map();
const SGR_STEP = new Map();

function makeAttr(st, link = null) {
  const parts = [];
  if (st.b) parts.push('1');
  if (st.d) parts.push('2');
  if (st.i) parts.push('3');
  if (st.u) parts.push(st.u);
  if (st.k) parts.push(st.k);
  if (st.v) parts.push('7');
  if (st.h) parts.push('8');
  if (st.s) parts.push('9');
  if (st.o) parts.push('53');
  if (st.fg) parts.push(st.fg);
  if (st.bg) parts.push(st.bg);
  if (st.uc) parts.push(st.uc);
  const sgr = parts.join(';');
  const key = link ? `${sgr}\u0001${link}` : sgr;
  let a = ATTRS.get(key);
  if (!a) {
    if (ATTRS.size > 50000) ATTRS = new Map([['', DEFAULT_ATTR]]);
    a = {
      key,
      st,
      seq: sgr ? `\x1b[${sgr}m` : '',
      visible: Boolean(st.bg || st.v),
      bce: null,
      link,
      plain: null,
      up: null,
    };
    ATTRS.set(key, a);
  }
  return a;
}

export const DEFAULT_ATTR = makeAttr({});

function bceOf(a) {
  if (!a.bce) a.bce = a.st.bg ? makeAttr({ bg: a.st.bg }) : DEFAULT_ATTR;
  return a.bce;
}

function uprightOf(a) {
  if (!a.up) {
    const st = { ...a.st };
    delete st.i;
    a.up = makeAttr(st, a.link);
  }
  return a.up;
}

function withLink(a, link) {
  return link ? makeAttr(a.st, link) : a;
}

function applySgr(attr, params) {
  const k = attr.key + '|' + params;
  let next = SGR_STEP.get(k);
  if (next) return next;
  const st = { ...attr.st };
  const p = params === '' ? ['0'] : params.split(';');
  for (let i = 0; i < p.length; i++) {
    const tok = p[i];
    const n = tok.includes(':') ? -1 : Number(tok);
    if (tok === '' || n === 0) { for (const f of Object.keys(st)) delete st[f]; continue; }
    if (tok.startsWith('4:')) { st.u = tok === '4:0' ? undefined : tok; continue; }
    if (tok.startsWith('38:')) { st.fg = tok; continue; }
    if (tok.startsWith('48:')) { st.bg = tok; continue; }
    if (tok.startsWith('58:')) { st.uc = tok; continue; }
    if (n === 38 || n === 48 || n === 58) {
      const mode = p[i + 1];
      const len = mode === '5' ? 2 : mode === '2' ? 4 : 0;
      const v = p.slice(i, i + 1 + len).join(';');
      i += len;
      if (n === 38) st.fg = v; else if (n === 48) st.bg = v; else st.uc = v;
      continue;
    }
    switch (n) {
      case 1: st.b = true; break;
      case 2: st.d = true; break;
      case 3: st.i = true; break;
      case 4: case 21: st.u = tok; break;
      case 5: case 6: st.k = tok; break;
      case 7: st.v = true; break;
      case 8: st.h = true; break;
      case 9: st.s = true; break;
      case 22: st.b = st.d = undefined; break;
      case 23: st.i = undefined; break;
      case 24: st.u = undefined; break;
      case 25: st.k = undefined; break;
      case 27: st.v = undefined; break;
      case 28: st.h = undefined; break;
      case 29: st.s = undefined; break;
      case 39: st.fg = undefined; break;
      case 49: st.bg = undefined; break;
      case 53: st.o = true; break;
      case 55: st.o = undefined; break;
      case 59: st.uc = undefined; break;
      default:
        if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) st.fg = tok;
        else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) st.bg = tok;
    }
  }
  for (const f of Object.keys(st)) if (st[f] === undefined) delete st[f];
  next = makeAttr(st);
  if (SGR_STEP.size > 20000) SGR_STEP.clear();
  SGR_STEP.set(k, next);
  return next;
}

const REBACKED = new WeakMap();
function withBg(at, was, bg) {
  if (at.st.bg !== was) return at;
  let next = REBACKED.get(at);
  if (!next) REBACKED.set(at, next = new Map());
  let out = next.get(bg);
  if (!out) {
    const st = { ...at.st, bg };
    if (bg === undefined) delete st.bg;
    next.set(bg, out = makeAttr(st, at.link));
  }
  return out;
}

class Row {
  constructor(cols, attr = DEFAULT_ATTR, wrapped = false) {
    this.ch = new Array(cols).fill(' ');
    this.at = new Array(cols).fill(attr);
    this.rtl = false;
    this.ctx = 0;
    this.shown = false;
    this.dirty = false;
    this.dir = 0;
    this.b0 = -1;
    this.cmap = null;
    this.cmapX = -1;
    this.wrapped = wrapped;
    this.tlen = 0;
    this.segs = null;
    this.seen = -1;
    this.prior = null;
    this.was = null;
    this.halves = null;
    this.rails = null;
    this.view = '';
    this.stale = false;
    this.subs = null;
    this.out = null;
    this.cuts = null;
    this.under = null;
    this.base = null;
    this.rooms = null;
  }

  resize(cols, keep = false) {
    const n = this.ch.length;
    if (cols < n) {
      if (keep) {
        this.tailCh = this.ch.slice(cols).concat(this.tailCh || []);
        this.tailAt = this.at.slice(cols).concat(this.tailAt || []);
      } else {
        this.tailCh = this.tailAt = null;
        if (cols > 0 && this.ch[cols - 1] !== '' && cpWidth(this.ch[cols - 1].codePointAt(0)) === 2) this.ch[cols - 1] = ' ';
      }
      this.ch.length = cols;
      this.at.length = cols;
    } else {
      for (let x = n; x < cols; x++) {
        if (this.tailCh && this.tailCh.length) {
          this.ch.push(this.tailCh.shift());
          this.at.push(this.tailAt.shift());
        } else {
          this.ch.push(' ');
          this.at.push(DEFAULT_ATTR);
        }
      }
    }
    this.tlen = Math.min(this.tlen, cols);
    this.cmap = null;
    this.vmap = null;
    this.lmap = null;
    this.lch = null;
    this.segs = null;
    this.prior = null;
    this.was = null;
    this.halves = null;
    this.rails = null;
    this.view = '';
    this.stale = false;
    this.subs = null;
    this.out = null;
    this.cuts = null;
    this.under = null;
    this.base = null;
    this.rooms = null;
  }
}

const blankRows = (rows, cols, attr) => Array.from({ length: rows }, () => new Row(cols, attr));
const held = (row) => row.rtl || row.shown;

function defaultTabs(cols) {
  const tabs = new Set();
  for (let i = 0; i < cols; i += 8) tabs.add(i);
  return tabs;
}

function growTabs(tabs, cols) {
  let i = cols;
  if (!tabs.has(i)) {
    do i--; while (i > 0 && !tabs.has(i));
    i = Math.max(0, Math.min(i, cols - 1));
  }
  for (; i < cols; i += 8) tabs.add(i);
  return tabs;
}

const cup = (y, x) => `\x1b[${y + 1};${x + 1}H`;

const FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class Utf8Decoder {
  constructor() {
    this.part = null;
  }

  write(buf) {
    let bytes = buf;
    if (this.part) {
      bytes = Buffer.concat([this.part, buf]);
      this.part = null;
    }
    const n = bytes.length;
    let end = n;
    for (let k = 1; k <= 3 && k <= n; k++) {
      const b = bytes[n - k];
      if ((b & 0xc0) === 0x80) continue;
      const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
      if (need > k) end = n - k;
      break;
    }
    let s;
    try {
      s = FATAL.decode(bytes.subarray(0, end));
      if (end < n) this.part = Buffer.from(bytes.subarray(end));
    } catch {
      s = this._slow(bytes);
    }
    return s.includes('\ufeff') ? s.replaceAll('\ufeff', '') : s;
  }

  _slow(bytes) {
    const n = bytes.length;
    const out = [];
    let s = '';
    const push = (cp) => {
      out.push(cp);
      if (out.length >= 4096) { s += String.fromCodePoint(...out); out.length = 0; }
    };
    const cont = (b) => (b & 0xc0) === 0x80;
    let i = 0;
    while (i < n) {
      const start = i;
      const b1 = bytes[i++];
      if (b1 < 0x80) { push(b1); continue; }
      const need = (b1 & 0xe0) === 0xc0 ? 2 : (b1 & 0xf0) === 0xe0 ? 3 : (b1 & 0xf8) === 0xf0 ? 4 : 0;
      if (!need) continue;
      let cp = b1 & (need === 2 ? 0x1f : need === 3 ? 0x0f : 0x07);
      let bad = false;
      for (let k = 1; k < need; k++) {
        if (i >= n) { this.part = Buffer.from(bytes.subarray(start)); return s + String.fromCodePoint(...out); }
        const b = bytes[i++];
        if (!cont(b)) { i--; bad = true; break; }
        cp = (cp << 6) | (b & 0x3f);
      }
      if (bad) continue;
      if (need === 2 && cp < 0x80) { i--; continue; }
      if (need === 3 && (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0xfeff)) continue;
      if (need === 4 && (cp < 0x10000 || cp > 0x10ffff)) continue;
      push(cp);
    }
    return s + String.fromCodePoint(...out);
  }
}

const INPUT_SEQ = /\x1b(\[|O)(\d*(?:;\d*(?::\d+)?)?)([CD])|\x1b\[<(\d+);(\d+);(\d+)([Mm])|\x1b\[M([\s\S])([\s\S])([\s\S])|\x1b\[(\d+)(?::(\d*))?(;\d+(?::\d+)?)u/g;
const PASS = true;
const DROP = false;

export class Relay {
  constructor({ cols = 80, rows = 24, cursor, visual = false, markCells = false, ltrMarks = false, truth = null, pi = null } = {}) {
    this.pi = pi === true;
    this.guess = pi === null;
    this.tok = 0;
    this.nil = -1;
    this.caret = true;
    this.veiled = false;
    this.frames = null;
    this.keyFlags = [];
    this.pastes = false;
    this.visual = visual;
    this.truth = visual ? truth : null;
    this.markCells = markCells;
    this.ltrMarks = ltrMarks;
    this.cols = cols;
    this.rows = rows;
    this.decoder = new Utf8Decoder();
    this.pend = '';
    this.main = blankRows(rows, cols);
    this.alt = null;
    this.scr = this.main;
    this.saved = { main: null, alt: null };
    this.x = 0;
    this.y = 0;
    this.lost = false;
    this.mainLost = false;
    if (cursor === null) {
      this.lost = true;
    } else if (Array.isArray(cursor)) {
      this.y = Math.max(0, Math.min(rows - 1, cursor[0] | 0));
      this.x = Math.max(0, Math.min(cols - 1, cursor[1] | 0));
    }
    this.ty = this.y;
    this.mainY = this.y;
    this.wrap = false;
    this.tw = false;
    this.autowrap = true;
    this.origin = false;
    this.insert = false;
    this.top = 0;
    this.bot = rows - 1;
    this.attr = DEFAULT_ATTR;
    this.link = null;
    this.cell = DEFAULT_ATTR;
    this.g = ['B', 'B', 'B', 'B'];
    this.gl = 0;
    this.cs = null;
    this.tabs = defaultTabs(cols);
    this.frame = false;
    this.dirty = false;
    this.desync = false;
    this.join = 0;
    this.tjoin = false;
    this.lastRow = null;
    this.lastX = 0;
    this.inj = '';
    this.str = null;
    this.sb = Infinity;
    this.gone = null;
    this.drawing = false;
    this.parked = -1;
    this.margins = null;
    this.mainTabs = null;
    this.over = false;
    this.run = false;
    this.history = [];
    this.epoch = 0;
    this.drawn = -1;
    this.moved = false;
    this.memo = null;
    this.box = null;
    this.hold = 0;
    this.known = new Map();
    this.views = new Map();
    this.typing = null;
    this.words = new WordBook();
    this.keys = new Typed();
    this.lore = visual ? new Lore(this) : null;
    this.bare = false;
    this.inside = false;
    this.field = false;
    this.brim = 2;
    this.past = '';
    this.echo = null;
    this.side = null;
  }

  push(buf) {
    const s = this.pend + this.decoder.write(buf);
    this.pend = '';
    const out = [];
    this._parse(s, out);
    if (!this.frame && !this.str) {
      const f = this._flush();
      if (f) { out.push(f); this.tjoin = false; }
    }
    return Buffer.from(out.join(''), 'utf8');
  }

  tick() {
    const f = this.str ? '' : this._flush();
    if (f) this.tjoin = false;
    return Buffer.from(f, 'utf8');
  }

  select(from, to, logical = false) {
    const old = this.sel;
    this.sel = from && to ? { from, to, logical } : null;
    for (const s of [old, this.sel]) {
      if (!s) continue;
      for (let y = Math.max(0, Math.min(s.from[0], s.to[0])); y <= Math.min(this.rows - 1, Math.max(s.from[0], s.to[0])); y++) this.scr[y].dirty = true;
      this.dirty = true;
    }
  }

  _logical([y, x]) {
    const row = this.scr[y];
    return [y, row && row.shown && row.lmap && x >= 0 && x < this.cols ? row.lmap[x] : x];
  }

  _span() {
    let a = this.sel.logical ? this.sel.from : this._logical(this.sel.from);
    let b = this.sel.logical ? this.sel.to : this._logical(this.sel.to);
    if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) [a, b] = [b, a];
    return [a, b];
  }

  pick([y, x], clicks) {
    if (!this.visual || clicks < 2 || !this._typesIn(this._typingRows(), y, x)) return null;
    const row = this.scr[y];
    if (!row || !row.shown || !row.lmap || !row.lch || x < 0 || x >= this.cols) return null;
    if (clicks > 2) return [[y, -1], [y, this.cols]];
    const ch = row.lch;
    const kind = (k) => {
      while (k > 0 && ch[k] === '') k--;
      return wordKind(ch[k]);
    };
    const l = Math.min(this.cols - 1, Math.max(0, row.lmap[x]));
    const want = kind(l);
    let a = l;
    let b = l;
    while (a > 0 && kind(a - 1) === want) a--;
    while (b < this.cols - 1 && kind(b + 1) === want) b++;
    return [[y, a], [y, b]];
  }

  handoff() {
    if (!this.visual || !this.sel) return '';
    const typing = this._typingRows();
    const [[y1, l1], [y2, l2]] = this._span();
    if (!this._typesIn(typing, y1, l1) || !this._typesIn(typing, y2, l2)) return '';
    const c1 = this._column(this.scr[y1], l1);
    const c2 = this._column(this.scr[y2], l2);
    const sgr = (b, c, y, end) => `\x1b[<${b};${c + 1};${y + 1}${end}`;
    let s = sgr(0, c1, y1, 'M');
    if (y1 === y2 && c1 === c2) s += sgr(32, c1 + 1 < this.cols ? c1 + 1 : c1 - 1, y1, 'M');
    this.keys.cut(this.selectedText());
    return s + sgr(32, c2, y2, 'M') + sgr(0, c2, y2, 'm');
  }

  _column(row, l) {
    if (l >= this.cols) return this.cols - 1;
    if (l >= 0) return l;
    let start = this.cols - 1;
    if (row && row.shown && row.lmap) for (const v of row.lmap) if (v >= 0 && v < start) start = v;
    return start;
  }

  _mark(y, at, lmap) {
    const [[y1, l1], [y2, l2]] = this._span();
    if (y < y1 || y > y2) return;
    const was = at.slice();
    const lit = (x) => x >= 0 && x < this.cols && Boolean(was[x].st.v);
    for (let x = 0; x < this.cols; x++) {
      const l = lmap ? lmap[x] : x;
      if ((y > y1 || l >= l1) && (y < y2 || l <= l2)) at[x] = makeAttr({ ...was[x].st, v: !lit(x) || (!lit(x - 1) && !lit(x + 1)) }, was[x].link);
    }
  }

  selectedText() {
    if (!this.sel) return '';
    const [[y1, l1], [y2, l2]] = this._span();
    let text = '';
    let glued = false;
    for (let y = y1; y <= y2; y++) {
      const row = this.scr[y];
      if (!row) continue;
      const ch = row.shown && row.lch ? row.lch : row.ch;
      let line = '';
      for (let x = Math.max(0, y === y1 ? l1 : 0); x <= Math.min(this.cols - 1, y === y2 ? l2 : this.cols - 1); x++) if (ch[x] !== '') line += row.halves && ch === row.lch && row.halves.has(x) ? `${ch[x]}\u200c` : ch[x];
      text += glued ? line.trim() : line.trimEnd();
      glued = y < y2 && row.shown && row.x0 >= 0 && continues(this.scr[y + 1], row.x0, this.cols);
      if (y < y2) text += glued ? ' ' : '\n';
    }
    return text;
  }

  spaced(text) {
    if (!this.truth) return text;
    return text.split('\n').map((line) => {
      const at = new Set(this.truth.halves(line));
      return at.size ? line.split('').map((c, i) => (at.has(i) ? `${c}\u200c` : c)).join('') : line;
    }).join('\n');
  }

  input(buf) {
    this.keys.feed(buf);
    if (!buf.includes(0x1b)) return buf;
    const row = this.scr[this.y];
    const seg = row && row.shown && row.segs ? row.segs.find((g) => this.x >= g.a && this.x < g.b) : null;
    const flip = Boolean(row && row.shown && (seg ? seg.dir : row.dir) === 1 && (seg || (this.x >= row.b0 && rowHasRtl(row))) && (!this.pi || this._typesAt(row)));
    let typing = null;
    const column = (x, y) => {
      const r = y >= 0 && y < this.rows ? this.scr[y] : null;
      if (!r || !r.shown || !r.vmap || x < 0 || x >= this.cols) return x;
      if (this.visual && r.lmap) {
        typing ??= this._typingRows();
        if (this._typesIn(typing, y, x)) return this._column(r, r.lmap[x]);
      }
      return r.vmap[x];
    };
    const text = buf.toString('latin1').replace(INPUT_SEQ, (m, intro, params, key, b, x, y, end, cb, cx, cy, code, shifted, rest) => {
      if (code !== undefined) {
        const flags = this.keyFlags[this.keyFlags.length - 1];
        return flags ? withBaseKey(m, code, shifted, rest, Boolean(flags & 4)) : m;
      }
      if (key) return flip ? `\x1b${intro}${params}${key === 'C' ? 'D' : 'C'}` : m;
      if (this.pi && (b & 99) === 35 && Number(x) === this.cols) return m;
      if (b !== undefined) return `\x1b[<${b};${column(Number(x) - 1, Number(y) - 1) + 1};${y}${end}`;
      const nx = column(cx.charCodeAt(0) - 33, cy.charCodeAt(0) - 33) + 33;
      return nx < 256 ? `\x1b[M${cb}${String.fromCharCode(nx)}${cy}` : m;
    });
    return Buffer.from(text, 'latin1');
  }

  _typed(from) {
    this.frames = null;
    const frame = this._frame(this.y);
    if (!this.pi || !frame || !frame.tight || !this._typesAt(this.scr[this.y])) return null;
    return from[0] > frame.top && from[0] < frame.end ? { top: frame.top + 1, end: frame.end - 1 } : null;
  }

  erased({ from, to, clicks }) {
    const box = this._typed(from);
    if (!box) return '';
    const { cols, scr } = this;
    const [low, high] = [box.top * cols, (box.end + 1) * cols - 1];
    const lit = (k) => k >= low && k <= high && Boolean(scr[Math.floor(k / cols)].at[k % cols].st.v);
    const place = ([y, x]) => Math.max(low, Math.min(high, y * cols + Math.max(0, Math.min(cols - 1, x))));
    const caret = place([this.y, this._caretAt(scr[this.y])]);
    const [p, q] = [place(from), place(to)].sort((m, n) => m - n);
    let a = [p, q].find((k) => lit(k) && k !== caret) ?? -1;
    for (let k = low; k <= high && a < 0; k++) if (lit(k) && k !== caret) a = k;
    if (a < 0) a = clicks > 1 && lit(caret) ? caret : -1;
    if (a < 0) return '';
    let z = a;
    const beside = (k, step) => {
      if (lit(k + step)) return k + step;
      let far = k + step;
      while (far >= low && far <= high && !lit(far) && scr[Math.floor(far / cols)].ch[far % cols] === ' ' && Math.abs(far - k) < 9) far += step;
      return lit(far) && Math.abs(Math.floor(far / cols) - Math.floor(k / cols)) === 1 ? far : -1;
    };
    for (let k = beside(a, -1); k >= 0; k = beside(a, -1)) a = k;
    for (let k = beside(z, 1); k >= 0; k = beside(z, 1)) z = k;
    if (clicks < 2 && a === caret && p > caret) a++;
    if (clicks < 2 && z === caret && q < caret) z--;
    const at = (k) => [Math.floor(k / cols) - box.top, k % cols];
    const found = eraseSelection(scr.slice(box.top, box.end + 1).map((r) => r.ch), at(a), at(z), caret % cols);
    if (!found) return '';
    return this._clickOnce(box, clicks, found.at[0] + box.top, found.at[1]) + '\x1b[3~'.repeat(found.ahead) + '\x7f'.repeat(found.back);
  }

  unselected({ from, clicks }) {
    const box = this._typed(from);
    return box ? this._clickOnce(box, clicks, this.y, this.x) : '';
  }

  word([y, x]) {
    return this.scr[y] ? wordAt(this.scr[y].ch, x) : [x, x + 1];
  }

  released(at, clicks) {
    const x = at[1];
    if (clicks < 2 || !this._typed(at)) return x;
    const [a, z] = clicks === 2 ? this.word(at) : [0, this.cols];
    return x === a && z > a + 1 ? x + 1 : x;
  }

  _clickOnce(box, clicks, y, x) {
    return (clicks > 1 ? this._clickAt(box.top - 1, 0) : '') + this._clickAt(y, x);
  }

  _clickAt(y, x) {
    const at = `\x1b[<0;${Math.min(this.cols, x + 1)};${y + 1}`;
    return `${at}M${at}m`;
  }

  _caretAt(row) {
    if (this.pi) for (const d of [0, -1, 1, -2, 2, -3, 3]) if (row.at[this.x + d] && row.at[this.x + d].st.v) return this.x + d;
    return this.x;
  }

  _typesAt(row) {
    return this.caret || Boolean(row.at[this._caretAt(row)].st.v);
  }

  panelShown() {
    return this.scr.some((r) => isRule(r, this.cols, '\u2594'));
  }

  _typingRows() {
    const rows = new Set([this.y]);
    for (const k of this._between(this.y) || []) rows.add(k);
    if (this.visual) for (const k of this._findPrompt()) rows.add(k);
    if (this.side) for (let k = this.side.top; k < this.side.end; k++) rows.add(k);
    return rows;
  }

  _typesIn(rows, y, x) {
    if (!rows.has(y)) return false;
    const { side } = this;
    return !side || y < side.top || y >= side.end || (x >= side.from - 1 && x < side.to);
  }

  _ruled(k) {
    return isRule(this.scr[k], this.cols) || Boolean(titleIn(this.scr[k].ch, this.cols));
  }

  _between(y) {
    const rule = (k) => this._ruled(k);
    let top = y - 1;
    while (top >= 0 && y - top < 40 && !rule(top)) top--;
    let bot = y + 1;
    while (bot < this.rows && bot - y < 40 && !rule(bot)) bot++;
    if (top < 0 || bot >= this.rows || !rule(top) || !rule(bot)) return null;
    return Array.from({ length: bot - top - 1 }, (_, k) => top + 1 + k);
  }

  _findPrompt() {
    if (this.pi) return [];
    const here = this._between(this.y);
    if (here && this._prompted(here)) return here;
    let rules = 0;
    for (let k = this.rows - 1; k > 1 && rules < 3; k--) {
      if (!this._ruled(k) || this._ruled(k - 1)) continue;
      rules++;
      const rows = this._between(k - 1);
      if (rows && ' !\u276f'.includes(this.scr[rows[0]].ch[0]) && this._prompted(rows)) return rows;
    }
    return [];
  }

  _rowAt(k) {
    if (k >= 0) return this.scr[k] || null;
    if (this.scr !== this.main) return null;
    return this.history[this.history.length - this.hold + k] || null;
  }

  _info(row) {
    const ch = textOf(row);
    if (!this.memo) return this.pi ? this._piInfo(row, ch) : rowInfo(ch);
    let info = this.memo.get(ch);
    if (!info) {
      info = this.pi ? this._piInfo(row, ch) : rowInfo(ch);
      this.memo.set(ch, info);
    }
    return info;
  }

  _piInfo(row, ch) {
    const own = this._uncovered(row, ch);
    const quote = quoteOf(own, own.length);
    if (!quote) return rowInfo(own);
    const inside = own === ch ? own.slice() : own;
    for (const x of quote.bars) inside[x] = ' ';
    return { ...rowInfo(inside), quote };
  }

  _uncovered(row, ch) {
    const { tops, bar } = layersOf(row.ch, row.cuts);
    const hidden = ch === row.ch ? tops : [];
    if (!hidden.length && bar < 0) return ch;
    const own = ch.slice();
    if (bar >= 0) own[ch === row.ch ? bar : this.cols - 1] = ' ';
    for (const [a, b] of hidden) own.fill(' ', a, b);
    return own;
  }

  _frame(y) {
    this.frames ??= new Map();
    if (this.frames.has(y)) return this.frames.get(y);
    const line = (k) => isBorder(this.scr[k].ch);
    let top = y;
    while (top >= 0 && !line(top)) top--;
    let end = y;
    while (end < this.rows && !line(end)) end++;
    let frame = null;
    if (top >= 0 && top < end) {
      let last = true;
      for (let k = end + 1; k < this.rows && last; k++) last = !line(k);
      const foot = end === this.rows;
      const tight = !foot && (this._info(this.scr[top + 1]).kind !== 'blank' || (this.y > top && this.y < end && this._typesAt(this.scr[this.y]) && !isField(this.scr[this.y].ch)));
      frame = { top, end, foot, tight, ask: last && !tight && !foot ? this._choices(top, end) : foot ? this._menu(top) : null };
    }
    for (let k = top + 1; k < end; k++) this.frames.set(k, frame);
    this.frames.set(y, frame);
    return frame;
  }

  _menu(top) {
    let z = top;
    let points = false;
    while (z + 1 < this.rows) {
      const { ch } = this.scr[z + 1];
      const point = pointerAt(ch) >= 0;
      if (!point && (ch[0] === '' || !isSpace(ch[0]) || !isSpace(ch[1]) || ch.every(isSpace))) break;
      points = points || point;
      z++;
    }
    return points ? { a: top + 1, z } : null;
  }

  _choices(top, end) {
    const filled = (k) => k > top && k < end && this._info(this.scr[k]).kind !== 'blank';
    for (let k = top + 1; k < end; k++) {
      if (pointerAt(this.scr[k].ch) < 0) continue;
      let [a, z] = [k, k];
      while (filled(a - 1)) a--;
      while (filled(z + 1)) z++;
      return { a, z };
    }
    for (let k = top + 1; k < end; k++) {
      const { ch, at } = this.scr[k];
      if (isField(ch) && at.some((c) => c.st.v)) return { a: k, z: k };
    }
    return null;
  }

  _piWant(y, me) {
    if (me.quote && me.kind === 'blank') return this._quoteWant(y, me.quote);
    const frame = this._frame(y);
    if (!frame) return null;
    if (frame.tight || frame.foot) return 0;
    const { ask } = frame;
    if (!ask || y < ask.a || y > ask.z) return null;
    for (let k = frame.top + 1; k < ask.a; k++) if (rowDir(this.scr[k]) === 1) return 1;
    return null;
  }

  _quoteWant(y, quote) {
    if (this._walled(y, quote)) return 0;
    const near = (k) => (k >= 0 && k < this.rows ? this._info(this.scr[k]) : BLANK_ROW);
    if (near(y - 1).quote) return near(y - 1).kind === 'blank' ? this.scr[y - 1].ctx : rowDir(this.scr[y - 1]);
    let k = y + 1;
    while (near(k).quote && near(k).kind === 'blank') k++;
    return near(k).quote && readsRtl(textOf(this.scr[k])) ? 1 : 0;
  }

  _walled(y, quote) {
    return framed((k) => {
      const r = this._rowAt(k);
      return r && r.ch;
    }, y, quote.bars[0]);
  }

  _textCol(k) {
    const r = this._rowAt(k);
    if (!r) return -1;
    const q = this._info(r);
    return q.kind === 'list' ? q.t : q.kind === 'text' ? q.c : -1;
  }

  _prompt() {
    this.box ??= new Set(this.field ? this.scr.keys() : this._findPrompt());
    return this.box;
  }

  _want(y) {
    const row = this.scr[y];
    const me = this._info(row);
    const own = this.pi ? this._piWant(y, me) : null;
    if (own !== null) return own;
    let want = 0;
    if (me.kind === 'list') want = this._listWant(y, me);
    else if (me.kind === 'text' && !me.rtl && !me.head) want = this._wrapWant(y, me);
    else if (me.kind === 'text' && !me.head) want = this._lost(y) ? -1 : 0;
    if (want < 0) want = this.known.get(this._key(row)) || 0;
    else if (want || (this.pi && me.kind === 'list')) this._remember(row, want);
    return want && this._prompt().has(y) ? 0 : want;
  }

  _prompted(rows) {
    const above = this.scr[rows[0] - 1].ch;
    const title = titleIn(above, this.cols);
    if (title && above[title[0] + 1] === MORE) return rows.every((k) => isSpace(this.scr[k].ch[0]) && isSpace(this.scr[k].ch[1]));
    for (const k of rows) {
      const r = this.scr[k];
      if (this._info(r).kind === 'blank') continue;
      const x = r.ch.findIndex((c) => !isSpace(c));
      return (x === 0 ? r.ch[0] !== '' && isMarker(r.ch[0].codePointAt(0)) : x < 3 && r.ch[x] === '>') && isSpace(r.ch[x + 1]) && !chipBar(r.ch, r.at, this.cols, this.visual);
    }
    return false;
  }

  _remember(row, want = 1) {
    if (this.known.size > 4000) this.known.clear();
    this.known.set(this._key(row), want);
  }

  _key(row) {
    return (this.pi ? this._uncovered(row, row.ch) : row.ch).join('');
  }

  _para(k) {
    const col = this._textCol(k);
    const rows = [];
    for (let i = k; i > k - 200; i--) {
      const r = this._rowAt(i);
      if (!r) break;
      const q = this._info(r);
      if (q.kind !== 'list' && q.kind !== 'text') break;
      rows.push([r, q]);
      if (q.kind === 'list' || q.head || this._textCol(i - 1) !== col) break;
    }
    if (!rows.length) return null;
    const first = rows[rows.length - 1][0];
    if (rowDir(first) !== 1) return null;
    const st = { q: false };
    const w = wordStats([], 0, st);
    for (let i = rows.length - 1; i >= 0; i--) w.add(wordStats(textOf(rows[i][0]), rows[i][1].kind === 'list' ? rows[i][1].t : rows[i][1].c, st));
    return { w, st, first };
  }

  _listWant(y, me) {
    if (me.head) return 0;
    let at = null;
    let sib = null;
    let blanks = 0;
    let top = false;
    for (let k = y - 1; k >= y - 400; k--) {
      const r = this._rowAt(k);
      if (!r) {
        top = true;
        break;
      }
      const q = this._info(r);
      if (q.kind === 'blank') {
        if (++blanks > 1) break;
        continue;
      }
      blanks = 0;
      if (q.kind === 'box') break;
      if (q.lead) {
        top = true;
        break;
      }
      if (q.kind === 'list' && q.m === me.m) {
        sib ??= k;
        if (q.head) break;
        continue;
      }
      if ((q.kind === 'list' ? q.m : q.c) > me.m) continue;
      at = k;
      break;
    }
    if ((at ?? sib) === null) {
      if (!top) return 0;
      const before = this.pi ? this.known.get(this._key(this.scr[y])) : undefined;
      if (before !== undefined) return before;
      if (!this._below(y, me)) return -1;
    } else {
      const p = this._para(at ?? sib);
      if (!p || !(p.first.ctx || p.w.r > p.w.l)) return 0;
    }
    const w = wordStats(textOf(this.scr[y]), me.t);
    for (let k = y + 1; k < this.rows && k <= y + 12; k++) {
      const q = this._info(this.scr[k]);
      if (q.kind !== 'text' || q.head || q.c !== me.t) break;
      w.add(wordStats(textOf(this.scr[k]), q.c));
    }
    return w.fa || w.n <= 8 ? 1 : 0;
  }

  _lost(y) {
    const a = this._rowAt(y - 1);
    return !a || this._info(a).lead;
  }

  _below(y, me) {
    let fa = 0;
    let other = 0;
    let blanks = 0;
    for (let k = y; k < this.rows && k < y + 60; k++) {
      const q = this._info(this.scr[k]);
      if (q.kind === 'blank') {
        if (++blanks > 1) break;
        continue;
      }
      blanks = 0;
      if (q.kind === 'box' || q.head) break;
      const col = q.kind === 'list' ? q.m : q.c;
      if (col < me.m || (col === me.m && q.kind !== 'list')) break;
      const w = wordStats(textOf(this.scr[k]), q.kind === 'list' ? q.t : q.c);
      if (w.fa && (!this.pi || w.r >= w.l || w.n <= 8)) fa++;
      else if (w.n) other++;
    }
    return fa > other;
  }

  _wrapWant(y, me) {
    const a = this._rowAt(y - 1);
    if (this._lost(y)) return -1;
    if (!a.shown || a.dir !== 1 || this._textCol(y - 1) !== me.c) return 0;
    if (this._info(a).end + 1 + me.word <= a.ch.length - (this.pi ? 1 : 0)) return 0;
    const p = this._para(y - 1);
    if (!p) return 0;
    const own = wordStats(textOf(this.scr[y]), me.c, p.st);
    return p.first.ctx || p.w.r + own.r > p.w.l + own.l ? 1 : 0;
  }

  resize(cols, rows) {
    if (!(cols > 0 && rows > 0) || (cols === this.cols && rows === this.rows)) return;
    const onAlt = this.scr !== this.main;
    const px = this.wrap ? this.cols : this.x;
    if (rows !== this.rows) {
      this.unsure = false;
      const m = this._resizeRows(this.main, onAlt ? this.mainY : this.y, rows, true, this.saved.main);
      if (this.unsure) { if (onAlt) this.mainLost = true; else this.lost = true; }
      if (onAlt) this.mainY = m; else this.y = m;
      if (this.alt) this.y = this._resizeRows(this.alt, this.y, rows, false, this.saved.alt);
    }
    if (cols !== this.cols) {
      const reflow = this.main.some((r) => r.wrapped || r.tlen > cols);
      for (const row of this.main) row.resize(cols);
      if (this.alt) for (const row of this.alt) row.resize(cols, true);

      if (reflow) {
        for (const row of this.main) Object.assign(row, { rtl: false, ctx: 0, shown: false, dirty: false, cmap: null, wrapped: false });
        this.history = [];
        this.sb = Infinity;
        if (onAlt) this.mainLost = true; else this.lost = true;
      }
    }
    this.cols = cols;
    this.rows = rows;
    this.views.clear();
    this.moved = true;
    growTabs(this.tabs, cols);
    if (this.mainTabs) growTabs(this.mainTabs, cols);
    for (const s of [this.saved.main, this.saved.alt]) if (s) s.x = Math.min(s.x, cols - 1);
    for (const buf of [this.main, this.alt]) {
      if (!buf) continue;
      for (const row of buf) if (held(row)) { row.dirty = true; this.dirty = true; }
    }
    this.top = 0;
    this.bot = rows - 1;
    this.x = Math.min(px, cols - 1);
    this.y = Math.min(this.y, rows - 1);
    this.mainY = Math.min(this.mainY, rows - 1);
    this.wrap = false;
    this.over = false;
    this.run = false;
    this.tw = false;
    this.desync = true;
    this.ty = this.y;
  }

  _resizeRows(buf, y, rows, isMain, saved) {
    while (buf.length < rows) {
      if (isMain && this.sb > 0 && y === buf.length - 1 && this.history.length) {
        const back = this.history.pop();
        back.resize(this.cols);
        buf.unshift(back);
        y++;
        this.sb--;
        if (saved) saved.y += 1;
      } else {
        if (isMain && this.sb > 0 && y === buf.length - 1) this.unsure = true;
        buf.push(new Row(this.cols));
      }
    }
    while (buf.length > rows) {
      if (y < buf.length - 1) {
        buf.pop();
      } else {
        const gone = buf.shift();
        y--;
        if (isMain) this._keep(gone);
        if (isMain && this.sb !== Infinity) this.sb++;
        if (saved) saved.y -= 1;
      }
    }
    return Math.max(0, Math.min(rows - 1, y));
  }

  _parse(s, out) {
    const n = s.length;
    let keep = 0;
    let i = 0;
    if (this.str) {
      const st = this.str;
      i = this._strScan(s, 0);
      if (this.str) {
        const upto = this.pend ? n - this.pend.length : n;
        if (st.hold !== null) {
          st.hold += s.slice(0, upto);
          if (!mayTitle(st)) {
            out.push(st.hold);
            st.hold = null;
          }
          return;
        }
        out.push(s.slice(0, upto));
        return;
      }
      if (st.hold !== null) {
        const raw = st.hold + s.slice(0, i);
        out.push(titled(st, raw) ?? raw);
        keep = i;
      }
    }
    while (i < n) {
      this.tok++;
      const c = s.charCodeAt(i);
      let len = 1;
      let pass = PASS;
      let swap = null;
      const c1 = c >= 0x80 && c < 0xa0;
      if (c === 0x1b || (c1 && C1_INTRO.has(c))) {
        const kind = c === 0x1b ? s[i + 1] : String.fromCharCode(c - 0x40);
        if (kind === undefined) {
          if (i > keep) out.push(s.slice(keep, i));
          this.pend = s.slice(i);
          return;
        }
        if (kind === ']' || kind === 'P' || kind === '_' || kind === '^' || kind === 'X') {
          this.join = 0;
          this.run = false;
          const st = { kind, buf: kind === ']' ? '' : null, hold: null };
          this.str = st;
          const j = this._strScan(s, i + (c === 0x1b ? 2 : 1));
          if (this.str) {
            const upto = this.pend ? n - this.pend.length : n;
            if (mayTitle(st)) {
              if (i > keep) out.push(s.slice(keep, i));
              st.hold = s.slice(i, upto);
              return;
            }
            if (upto > keep) out.push(s.slice(keep, upto));
            return;
          }
          len = j - i;
          swap = titled(st, s.slice(i, j));
        } else {
          const end = c === 0x1b ? seqEnd(s, i) : csiEnd(s, i, i + 1);
          if (end < 0) {
            if (i > keep) out.push(s.slice(keep, i));
            this.pend = s.slice(i);
            return;
          }
          len = end - i;
          const seq = c === 0x1b ? s.slice(i, end) : `\x1b${kind}${s.slice(i + 1, end)}`;
          pass = this._escape(seq);
        }
      } else if (c < 0x20 || c === 0x7f || c1) {
        if (this._control(c) === DROP) pass = DROP;
      } else {
        let cp = c;
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < n) {
          cp = s.codePointAt(i);
          if (cp > 0xffff) len = 2;
        }
        pass = this._print(cp, len === 1 ? s[i] : s.slice(i, i + 2));
      }
      if (this.inj) {
        if (i > keep) out.push(s.slice(keep, i));
        out.push(this.inj);
        this.inj = '';
        keep = i;
      }
      if (swap !== null) {
        if (i > keep) out.push(s.slice(keep, i));
        out.push(swap);
        keep = i + len;
      }
      if (pass === DROP) {
        if (i > keep) out.push(s.slice(keep, i));
        keep = i + len;
      } else {
        this.parked = -1;
      }
      i += len;
    }
    if (n > keep) out.push(s.slice(keep));
  }

  _strScan(s, from) {
    const n = s.length;
    const st = this.str;
    for (let j = from; j < n; j++) {
      const c = s.charCodeAt(j);
      let end = -1;
      let next = -1;
      if (c === 0x07 && st.kind === ']') { end = j; next = j + 1; }
      else if (c === 0x9c) { end = j; next = j + 1; }
      else if (c === 0x18 || c === 0x1a) { end = j; next = j + 1; st.buf = null; }
      else if (c === 0x1b) {
        if (j + 1 >= n) {
          this._strKeep(s, from, j);
          this.pend = '\x1b';
          return n;
        }
        end = j;
        next = s[j + 1] === '\\' ? j + 2 : j;
      }
      if (end >= 0) {
        this._strKeep(s, from, end);
        this.str = null;
        if (st.buf !== null && st.kind === ']') this._osc(st.buf);
        return next;
      }
    }
    this._strKeep(s, from, n);
    return n;
  }

  _strKeep(s, a, b) {
    const st = this.str;
    if (st.buf === null) return;
    if (st.buf.length + (b - a) > 8192) st.buf = null;
    else st.buf += s.slice(a, b);
  }

  _osc(body) {
    if (this.guess && isPiTitle(body)) this._asPi();
    if (!body.startsWith('8;')) return;
    const k = body.indexOf(';', 2);
    if (k < 0) return;
    const uri = body.slice(k + 1);
    this.link = uri ? `${body.slice(2, k)};${uri}` : null;
    this.cell = withLink(this.attr, this.link);
    if (this.pi && !uri && this.nil === this.tok - 1) (this.scr[this.y].cuts ??= []).push(this.wrap ? this.cols : this.x);
  }

  _asPi() {
    this.pi = true;
    this.guess = false;
    this.dirty = true;
    for (const row of this.scr) if (held(row)) row.dirty = true;
  }

  _goto(y, x) {
    let s;
    if (this.lost) {
      const dy = y - this.ty;
      s = (dy < 0 ? `\x1b[${-dy}A` : dy > 0 ? `\x1b[${dy}B` : '') + `\x1b[${x + 1}G`;
    } else if (this.origin && !this.drawing) {
      s = cup(Math.max(0, y - this.top), x);
    } else {
      s = cup(y, x);
    }
    this.ty = y;
    return s;
  }

  _sync() {
    if (this.desync) {
      this.inj += this._place(this.x);
      this.desync = false;
    }
  }

  _place(cx) {
    const row = this.scr[this.y];
    if (!(this.wrap && cx === this.x && !held(row))) {
      this.tw = false;
      return this._goto(this.y, cx);
    }
    const cols = this.cols;
    let x = cols - 1;
    if (row.ch[x] === '' && x > 0) {
      x--;
    } else if (x > 0 && row.ch[x - 1] !== '' && row.ch[x - 1] !== ' ' && row.at[x - 1] === row.at[x] &&
      cpWidth(row.ch[x - 1].codePointAt(0)) === 2) {
      x--;
    }
    const a = row.at[x];
    let pre = '';
    let post = '';
    if (this.insert) { pre += '\x1b[4l'; post += '\x1b[4h'; }
    if (this.cs) {
      pre += '\x1b(B\x0f';
      post += charsetRestore(this, this.cs);
    }
    if (a.link !== this.link) {
      pre += `\x1b]8;${a.link || ';'}\x1b\\`;
      post += `\x1b]8;${this.link || ';'}\x1b\\`;
    }
    let s = this._goto(this.y, x) + pre + '\x1b[0m' + a.seq;
    for (let k = x; k < cols; k++) {
      const c = row.ch[k];
      if (c !== '') s += c;
    }
    s += post + '\x1b[0m' + this.attr.seq;
    if (this.over) s += '\u200b';
    this.tw = true;
    return s;
  }

  _open() {
    this.drawing = true;
    let s = this.frame ? '' : '\x1b[?2026h';
    if (this.insert) s += '\x1b[4l';
    if (this.origin && !this.lost) s += '\x1b[?6l';
    if (this.link) s += '\x1b]8;;\x1b\\';
    if (this.cs) s += this.gl !== 0 ? '\x1b(B\x0f' : '\x1b(B';
    return s;
  }

  _close() {
    this.drawing = false;
    let s = '\x1b[0m' + this.attr.seq;
    if (this.cs) s += charsetRestore(this, this.cs);
    if (this.link) s += `\x1b]8;${this.link}\x1b\\`;
    if (this.origin && !this.lost) { s += '\x1b[?6h'; this.ty = this.top; }
    if (this.insert) s += '\x1b[4h';
    return s;
  }

  _print(cp, ch) {
    if (cp < 0x7f && this.cs) {
      const m = this.cs(cp);
      if (m) { ch = m; cp = m.codePointAt(0); }
    }
    const w0 = cpWidth(cp);
    let w = w0;
    const cols = this.cols;
    let row = this.scr[this.y];
    if (w === 0) {
      if (this.join > 0) {
        let px = this.wrap ? this.x : this.x - 1;
        if (px > 0 && row.ch[px] === '') px -= 1;
        if (px < 0) return PASS;
        row.ch[px] += ch;
        if (held(row) || !this.tjoin || this.desync) { this._touch(row); return DROP; }
        return PASS;
      }
      if (this.wrap && !this.over) {
        this.over = true;
        if (!this.desync && !held(row)) return PASS;
        this.desync = true;
        return DROP;
      }
      w = 1;
    }
    const joinWidth = w0 === 0 ? 0 : w;
    if (this.wrap || (w === 2 && this.x === cols - 1)) {
      if (this.autowrap) {
        if (w === 2 && !this.wrap) {
          if (row.ch[cols - 1] === '' && cols > 1) row.ch[cols - 2] = ' ';
          row.ch[cols - 1] = ' ';
          row.at[cols - 1] = this.cell;
          if (held(row)) this._touch(row);
        }
        const next = this.y === this.bot ? null : this.scr[Math.min(this.y + 1, this.rows - 1)];
        const native = this.tw && !this.desync && !held(row) && !(next && held(next)) && !isRtlText(cp) &&
          !(this.y === this.bot && this.top === 0 && this.scr === this.main && this._needsDraw(this.scr[0]));
        if (!native) {
          if (this.desync) this.inj += this._goto(this.y, this.x);
          if (w === 2 && !this.wrap) this.inj += '\x1b[K';
          this._lineFeed(false);
          this.inj += '\r\n';
          this.ty = this.y;
        } else {
          this._lineFeed(true);
          this.ty = this.y;
        }
        this.x = 0;
        this.desync = false;
        this.tw = false;
        row = this.scr[this.y];
      } else if (w === 2) {
        this.wrap = false;
        this.x = cols - 1;
        if (!this.desync && !held(row)) return PASS;
        this.desync = true;
        return DROP;
      } else {
        this.run = true;
      }
      this.wrap = false;
    }
    this.over = false;
    const x = this.x;
    this._put(row, x, ch, w, w0 === 0 ? 0 : w);
    this.run = true;
    this.join = joinWidth;
    this.lastRow = row;
    this.lastX = x;
    if (!row.rtl && isRtlText(cp)) row.rtl = true;
    this.x += w;
    if (this.x >= cols) { this.x = cols - 1; this.wrap = true; }
    if (held(row)) {
      this._touch(row);
      this.desync = true;
      this.tw = false;
      this.tjoin = false;
      return DROP;
    }
    if (this.desync) {
      this.inj += this._goto(this.y, x);
      this.desync = false;
    }
    this.tw = this.wrap;
    this.tjoin = true;
    return PASS;
  }

  _before(row) {
    this.moved = true;
    if (row.seen === this.epoch) return;
    row.seen = this.epoch;
    row.prior = row.shown ? row.lch : row.ch.slice();
  }

  _put(row, x, ch, w, iw = w) {
    this._before(row);
    const cols = this.cols;
    if (row.cuts && x < row.cuts[row.cuts.length - 1]) row.cuts = row.base = null;
    if (row.ch[x] === '' && x > 0 && (!this.run || (this.insert && iw))) row.ch[x - 1] = ' ';
    if (this.insert && iw) {
      row.ch.splice(x, 0, ...new Array(iw).fill(' '));
      row.at.splice(x, 0, ...new Array(iw).fill(this.cell));
      row.ch.length = cols;
      row.at.length = cols;
      if (row.ch[cols - 1] !== '' && cols > 1 && row.ch[cols - 1] !== ' ' && cpWidth(row.ch[cols - 1].codePointAt(0)) === 2) row.ch[cols - 1] = ' ';
      row.tlen = Math.min(cols, row.tlen + iw);
    }
    if (w === 2) {
      if (x + 2 < cols && row.ch[x + 2] === '') row.ch[x + 2] = ' ';
      row.ch[x + 1] = '';
      row.at[x + 1] = this.cell;
    } else if (x + 1 < cols && row.ch[x + 1] === '') {
      row.ch[x + 1] = ' ';
    }
    row.ch[x] = ch;
    row.at[x] = this.cell;
    if (x + w > row.tlen) row.tlen = x + w;
  }

  _touch(row) {
    row.dirty = true;
    this.dirty = true;
  }

  _needsDraw(row) {
    return row.dirty && held(row);
  }

  _erase(row, a, b, reset = false) {
    this._before(row);
    const blank = bceOf(this.attr);
    const cols = this.cols;
    if (reset) row.tailCh = row.tailAt = null;
    if (a <= 0 && b >= cols) {
      row.ch.fill(' ');
      row.at.fill(blank);
      row.rtl = false;
      row.ctx = 0;
      row.shown = false;
      row.dirty = false;
      row.cmap = null;
      row.tlen = 0;
      row.wrapped = false;
      row.cuts = row.base = null;
      return;
    }
    a = Math.max(0, a);
    b = Math.min(b, cols);
    if (a > 0 && row.ch[a] === '') row.ch[a - 1] = ' ';
    if (b < cols && (row.ch[b] === '' || (b > 0 && row.ch[b - 1] !== '' && cpWidth(row.ch[b - 1].codePointAt(0)) === 2))) row.ch[b] = ' ';
    for (let x = a; x < b; x++) {
      row.ch[x] = ' ';
      row.at[x] = blank;
    }
    if (b >= row.tlen) row.tlen = Math.min(row.tlen, a);
    if (held(row)) this._touch(row);
  }

  _lineFeed(wrapped) {
    if (this.y === this.bot) {
      this._scrollUp(this.top, this.bot, 1, wrapped, true);
    } else if (this.y < this.rows - 1) {
      this.y += 1;
      this.scr[this.y].wrapped = wrapped;
    }
  }

  _keep(row) {
    this.history.push(row);
    if (this.history.length > 1000) this.history.shift();
  }

  _savedSlot() {
    return this.scr === this.main ? 'main' : 'alt';
  }

  _scrollUp(top, bot, n, wrapped = false, feed = false) {
    n = Math.min(n, bot - top + 1);
    const blank = bceOf(this.attr);
    if (feed && top === 0) {
      for (let k = 0; k < n; k++) {
        const row = this.scr[k];
        if (this.scr === this.main) {
          this.memo = new Map();
          this.box = this.frames = null;
          if (this._needsDraw(row) || this._want(k) !== row.ctx) {
            this.inj += this._open() + this._drawRow(row, k, this.gone) + this._close() + this._goto(this.y, this.x) + (this.frame ? '' : '\x1b[?2026l');
            this.tw = false;
            this.desync = false;
          }
          this.memo = null;
          this.gone = row;
          this._keep(row);
          this.hold = k + 1;
          if (this.sb !== Infinity) this.sb++;
        }
        const sv = this.saved.main;
        if (sv && this.scr === this.main) sv.y -= 1;
      }
    }
    this.hold = 0;
    this.moved = true;
    this.scr.splice(top, n);
    for (let k = 0; k < n; k++) this.scr.splice(bot - n + 1 + k, 0, new Row(this.cols, blank, wrapped));
  }

  _scrollDown(top, bot, n, attr) {
    n = Math.min(n, bot - top + 1);
    this.moved = true;
    this.scr.splice(bot - n + 1, n);
    for (let k = 0; k < n; k++) this.scr.splice(top, 0, new Row(this.cols, attr));
  }

  _control(c) {
    this.join = 0;
    this.run = false;
    switch (c) {
      case 0x08:
        this._sync();
        this.over = false;
        if (this.x > 0 && !this.wrap) this.x -= 1;
        else if (this.wrap) this.x = Math.max(0, this.cols - 2);
        this.wrap = false;
        break;
      case 0x09:
        if (this.wrap) return DROP;
        this._sync();
        this.x = this._nextTab(this.x);
        break;
      case 0x0a: case 0x0b: case 0x0c: {
        const over = this.over;
        this._sync();
        this._lineFeed(false);
        this.wrap = over;
        this.over = false;
        this.tw = over;
        this.ty = this.y;
        break;
      }
      case 0x0d:
        this._sync();
        this.over = false;
        this.x = 0;
        this.wrap = false;
        this.tw = false;
        break;
      case 0x0e:
        this._setGl(1);
        break;
      case 0x0f:
        this._setGl(0);
        break;
      case 0x84:
        this._escape('\x1bD');
        break;
      case 0x85:
        this._escape('\x1bE');
        break;
      case 0x88:
        this._escape('\x1bH');
        break;
      case 0x8d:
        this._escape('\x1bM');
        break;
      default:
        break;
    }
  }

  _nextTab(x) {
    for (x++; x < this.cols && !this.tabs.has(x); x++);
    return Math.min(x, this.cols - 1);
  }

  _prevTab(x) {
    for (x--; x > 0 && !this.tabs.has(x); x--);
    return Math.max(0, x);
  }

  _setGl(n) {
    this.gl = n;
    this.cs = CHARSETS[this.g[n]] || null;
  }

  _saveCursor() {
    this.saved[this._savedSlot()] = { x: this.x, y: this.y, attr: this.attr, cs: this.cs };
  }

  _restoreCursor() {
    const s = this.saved[this._savedSlot()];
    if (s) {
      this.x = Math.min(s.x, this.cols - 1);
      this.y = Math.max(0, Math.min(s.y, this.rows - 1));
      this.attr = s.attr;
      this.cs = s.cs;
    } else {
      this.x = 0;
      this.y = 0;
      this.attr = DEFAULT_ATTR;
      this.cs = null;
    }
    if (this.origin) this.y = Math.max(this.top, Math.min(this.bot, this.y));
    this.cell = withLink(this.attr, this.link);
    this.wrap = false;
    this.over = false;
    this.tw = false;
    this.desync = false;
    this.ty = this.y;
  }

  _home() {
    this.over = false;
    this.x = 0;
    this.y = this.origin ? this.top : 0;
    this.wrap = false;
    this.tw = false;
    this.desync = false;
    this._absolute();
  }

  _absolute() {
    if (this.lost && this.scr === this.main) this.mainLost = false;
    this.lost = false;
    this.ty = this.y;
  }

  _escape(seq) {
    const join = this.join;
    this.join = 0;
    this.run = false;
    const c1 = seq[1];
    if (c1 === '[') return this._csi(seq, join);
    switch (c1) {
      case '7':
        this._sync();
        this._saveCursor();
        return PASS;
      case '8':
        this._restoreCursor();
        return PASS;
      case 'D':
        this._sync();
        this.over = false;
        this._lineFeed(false);
        this.wrap = false;
        this.tw = false;
        this.ty = this.y;
        return PASS;
      case 'E':
        this._sync();
        this.over = false;
        this.x = 0;
        this._lineFeed(false);
        this.wrap = false;
        this.tw = false;
        this.ty = this.y;
        return PASS;
      case 'M':
        this._sync();
        this.over = false;
        if (this.y === this.top) this._scrollDown(this.top, this.bot, 1, bceOf(this.attr));
        else if (this.y > 0) this.y -= 1;
        this.wrap = false;
        this.tw = false;
        this.ty = this.y;
        return PASS;
      case 'H':
        this._sync();
        if (!this.wrap) this.tabs.add(this.x);
        return PASS;
      case 'c':
        this._reset();
        return PASS;
      case 'n':
        this._setGl(2);
        return PASS;
      case 'o':
        this._setGl(3);
        return PASS;
      case '(': case ')': case '*': case '+': case '-': case '.': case '/': {
        const slot = { '(': 0, ')': 1, '*': 2, '+': 3, '-': 1, '.': 2, '/': 3 }[c1];
        this.g[slot] = seq[2];
        if (slot === this.gl) this.cs = CHARSETS[seq[2]] || null;
        return PASS;
      }
      case '#':
        if (seq[2] === '8') {
          const e = this.cell;
          for (const row of this.scr) {
            row.tailCh = row.tailAt = null;
            row.ch.fill('E');
            row.at.fill(e);
            row.rtl = false;
            row.dirty = false;
            row.shown = false;
            row.cmap = null;
            row.tlen = this.cols;
            row.wrapped = false;
          }
          this._home();
        }
        return PASS;
      default:
        return PASS;
    }
  }

  _reset() {
    this.main = blankRows(this.rows, this.cols);
    this.alt = null;
    this.scr = this.main;
    this.saved = { main: null, alt: null };
    this.x = 0;
    this.y = 0;
    this.wrap = false;
    this.tw = false;
    this.autowrap = true;
    this.origin = false;
    this.insert = false;
    this.top = 0;
    this.bot = this.rows - 1;
    this.attr = DEFAULT_ATTR;
    this.link = null;
    this.cell = DEFAULT_ATTR;
    this.g = ['B', 'B', 'B', 'B'];
    this._setGl(0);
    this.tabs = defaultTabs(this.cols);
    this.frame = false;
    this.dirty = false;
    this.desync = false;
    this.sb = 0;
    this.history = [];
    this.mainLost = false;
    this._absolute();
  }

  _softReset() {
    this.top = 0;
    this.bot = this.rows - 1;
    this.attr = DEFAULT_ATTR;
    this.cell = withLink(this.attr, this.link);
    this.autowrap = true;
    this.origin = false;
    this.insert = false;
    this.g = ['B', 'B', 'B', 'B'];
    this._setGl(0);
    this.saved[this._savedSlot()] = { x: 0, y: 0, attr: DEFAULT_ATTR, cs: null };
  }

  _csi(seq, join = 0) {
    const final = seq[seq.length - 1];
    let body = seq.slice(2, -1);
    let priv = '';
    if (body && '<=>?'.includes(body[0])) { priv = body[0]; body = body.slice(1); }
    if (/[ -/]/.test(body)) {
      if (body === '!' && final === 'p' && !priv) this._softReset();
      return PASS;
    }
    if (priv === '?') {
      if (final === 'h' || final === 'l') return this._mode(body, final === 'h');
      if (final === 'J' || final === 'K') return this._csi(`\x1b[${body}${final}`);
      if (final === 'n') this._sync();
      return PASS;
    }
    if (priv) {
      if (final === 'u') this._keyMode(priv, body);
      return PASS;
    }
    if (final !== 'm' && final !== 'h' && final !== 'l' && final !== 'n' && final !== 'q' && final !== 't') this.over = false;
    if (final === 'm') {
      if (body === '' || body === '0') this.nil = this.tok;
      this.attr = applySgr(this.attr, body);
      this.cell = withLink(this.attr, this.link);
      return PASS;
    }
    const p = body === '' ? [] : body.split(';').map((v) => parseInt(v, 10) || 0);
    const n1 = p[0] || 1;
    const rows = this.rows;
    const cols = this.cols;
    switch (final) {
      case 'H': case 'f': {
        const top = this.origin ? this.top : 0;
        const bot = this.origin ? this.bot : rows - 1;
        this.y = Math.min(bot, Math.max(top, top + (p[0] || 1) - 1));
        this.x = Math.min(cols - 1, Math.max(0, (p[1] || 1) - 1));
        this.wrap = false;
        this.tw = false;
        this.desync = false;
        this._absolute();
        return PASS;
      }
      case 'A':
        this._sync();
        this.y = Math.max(this.y >= this.top ? this.top : 0, this.y - n1);
        this._moved();
        return PASS;
      case 'B': case 'e':
        this._sync();
        this.y = Math.min(this.y <= this.bot ? this.bot : rows - 1, this.y + n1);
        this._moved();
        return PASS;
      case 'C': case 'a':
        this._sync();
        this.x = Math.min(cols - 1, this.x + n1);
        this._moved();
        return PASS;
      case 'D':
        this._sync();
        this.x = Math.max(0, Math.min(this.x, cols - 1) - n1);
        this._moved();
        return PASS;
      case 'E':
        this._sync();
        this.y = Math.min(this.y <= this.bot ? this.bot : rows - 1, this.y + n1);
        this.x = 0;
        this._moved();
        return PASS;
      case 'F':
        this._sync();
        this.y = Math.max(this.y >= this.top ? this.top : 0, this.y - n1);
        this.x = 0;
        this._moved();
        return PASS;
      case 'G': case '`':
        this._sync();
        this.x = Math.min(cols - 1, n1 - 1);
        this._moved();
        return PASS;
      case 'd': {
        this._sync();
        const top = this.origin ? this.top : 0;
        const bot = this.origin ? this.bot : rows - 1;
        this.y = Math.min(bot, top + n1 - 1);
        this._moved(false);
        this._absolute();
        return PASS;
      }
      case 'I':
        if (this.wrap) return DROP;
        this._sync();
        for (let k = 0; k < n1; k++) this.x = this._nextTab(this.x);
        return PASS;
      case 'Z':
        if (this.wrap) return DROP;
        this._sync();
        for (let k = 0; k < n1; k++) this.x = this._prevTab(this.x);
        return PASS;
      case 'g':
        this._sync();
        if ((p[0] || 0) === 0) { if (!this.wrap) this.tabs.delete(this.x); } else if (p[0] === 3) this.tabs.clear();
        return PASS;
      case 'J': {
        this._sync();
        const m = p[0] || 0;
        const row = this.scr[this.y];
        const x = this.wrap ? cols : this.x;
        if (m === 0) {
          this._erase(row, x, cols);
          if (x === 0) row.wrapped = false;
          for (let y = this.y + 1; y < rows; y++) this._erase(this.scr[y], 0, cols, true);
        } else if (m === 1) {
          for (let y = 0; y < this.y; y++) this._erase(this.scr[y], 0, cols, true);
          this._erase(row, 0, x + 1);
        } else if (m === 2) {
          for (let y = 0; y < rows; y++) this._erase(this.scr[y], 0, cols, true);
        } else if (m === 3 && this.scr === this.main) {
          this.sb = 0;
          this.history = [];
        }
        return PASS;
      }
      case 'K': {
        this._sync();
        const m = p[0] || 0;
        const row = this.scr[this.y];
        const x = this.wrap ? cols : this.x;
        if (m === 0) this._erase(row, x, cols);
        else if (m === 1) this._erase(row, 0, x + 1);
        else if (m === 2) this._erase(row, 0, cols);
        return PASS;
      }
      case 'X':
        this._sync();
        this._erase(this.scr[this.y], this.x, this.x + n1);
        this.wrap = false;
        return PASS;
      case '@': case 'P': {
        this._sync();
        const row = this.scr[this.y];
        this._before(row);
        const blank = bceOf(this.attr);
        if (this.x > 0 && row.ch[this.x] === '') { row.ch[this.x - 1] = ' '; row.ch[this.x] = ' '; }
        const tail = row.tailCh ? row.tailCh.length : 0;
        const ch = tail ? row.ch.concat(row.tailCh) : row.ch;
        const at = tail ? row.at.concat(row.tailAt) : row.at;
        const len = ch.length;
        const k = Math.min(n1, len - this.x);
        if (final === '@') {
          ch.splice(this.x, 0, ...new Array(k).fill(' '));
          at.splice(this.x, 0, ...new Array(k).fill(blank));
          ch.length = len;
          at.length = len;
          if (ch[len - 1] !== '' && ch[len - 1] !== ' ' && cpWidth(ch[len - 1].codePointAt(0)) === 2) ch[len - 1] = ' ';
          row.tlen = Math.min(cols, row.tlen + k);
        } else {
          ch.splice(this.x, k);
          at.splice(this.x, k);
          for (let j = 0; j < k; j++) { ch.push(' '); at.push(blank); }
          row.tlen = Math.max(this.x, row.tlen - k);
        }
        if (tail) {
          row.ch = ch.slice(0, cols);
          row.at = at.slice(0, cols);
          row.tailCh = ch.slice(cols);
          row.tailAt = at.slice(cols);
        }
        if (row.ch[this.x] === '') row.ch[this.x] = ' ';
        this.wrap = false;
        if (held(row)) this._touch(row);
        return PASS;
      }
      case 'L': case 'M':
        this._sync();
        if (this.y >= this.top && this.y <= this.bot) {
          if (final === 'L') this._scrollDown(this.y, this.bot, n1, bceOf(this.attr));
          else this._scrollUp(this.y, this.bot, n1);
          this.x = 0;
        }
        this.wrap = false;
        this.tw = false;
        return PASS;
      case 'S':
        this._scrollUp(this.top, this.bot, n1);
        return PASS;
      case 'T':
        if (p.length <= 1) this._scrollDown(this.top, this.bot, n1, DEFAULT_ATTR);
        return PASS;
      case 'r': {
        const t = (p[0] || 1) - 1;
        let b = (p.length < 2 || p[1] > rows || p[1] === 0) ? rows : p[1];
        b -= 1;
        if (b > t) {
          this.top = t;
          this.bot = b;
          this._home();
        }
        return PASS;
      }
      case 's':
        if (body === '') { this._sync(); this._saveCursor(); }
        return PASS;
      case 'u':
        if (body === '') this._restoreCursor();
        return PASS;
      case 'b': {
        if (!join || !this.lastRow) return PASS;
        const ch = this.lastRow.ch[this.lastX] || ' ';
        let rep = '';
        const count = Math.min(n1, cols * rows);
        const cp = ch.codePointAt(0);
        for (let k = 0; k < count; k++) {
          const before = this.inj;
          this.inj = '';
          const saved = this.cs;
          this.cs = null;
          const ok = this._print(cp, ch);
          this.cs = saved;
          rep += before + this.inj + (ok ? ch : '');
          this.inj = '';
        }
        this.inj = rep;
        return DROP;
      }
      case 'h': case 'l':
        if (p.includes(4)) this.insert = final === 'h';
        return PASS;
      case 'n':
        this._sync();
        return PASS;
      default:
        return PASS;
    }
  }

  _keyMode(priv, body) {
    const [flags, how] = body.split(';').map((v) => parseInt(v, 10) || 0);
    const stack = this.keyFlags;
    if (priv === '<') stack.length = Math.max(0, stack.length - (flags || 1));
    else if (priv === '>') stack.push(flags);
    else {
      const now = stack.pop() || 0;
      stack.push(how === 2 ? now | flags : how === 3 ? now & ~flags : flags);
    }
    if (stack.length > 32) stack.shift();
  }

  _moved(shift = true) {
    if (shift && this.origin) this.y = Math.min(this.bot, Math.max(this.top, this.top + this.y));
    this.wrap = false;
    this.over = false;
    this.tw = false;
    this.ty = this.y;
  }

  _mode(body, on) {
    if (body === '9001') return DROP;
    for (const m of body.split(';')) {
      switch (m) {
        case '6':
          this.origin = on;
          this._home();
          break;
        case '7':
          this.autowrap = on;
          break;
        case '25':
          this.caret = on;
          break;
        case '2004':
          this.pastes = on;
          break;
        case '2026':
          this.inj += this._flush();
          this.frame = on;
          break;
        case '1048':
          if (on) { this._sync(); this._saveCursor(); } else this._restoreCursor();
          break;
        case '1049': case '1047': case '47':
          this.inj += this._flush();
          this._sync();
          if (on) {
            if (m === '1049') this._saveCursor();
            if (this.scr === this.main) {
              this.mainY = this.y;
              this.mainTabs = this.tabs;
              this.tabs = defaultTabs(this.cols);
              this.margins = [this.top, this.bot];
              this.top = 0;
              this.bot = this.rows - 1;
              this.alt = blankRows(this.rows, this.cols, bceOf(this.attr));
              this.scr = this.alt;
            }
          } else {
            if (this.scr !== this.main) {
              this.scr = this.main;
              this.alt = null;
              if (this.margins) [this.top, this.bot] = this.margins;
              this.margins = null;
              if (this.mainTabs) this.tabs = this.mainTabs;
              this.mainTabs = null;
              if (this.mainLost) { this.lost = true; this.mainLost = false; }
            }
            if (m === '1049') this._restoreCursor();
          }
          break;
        default:
          break;
      }
    }
    return PASS;
  }

  _flush() {
    this.drawn = this.epoch++;
    const scr = this.scr;
    const cur = scr[this.y];
    if (cur.shown && cur.cmapX !== this.x) { cur.dirty = true; this.dirty = true; }
    if (this.typing && this.typing !== cur) {
      this._touch(this.typing);
      this.typing = null;
    }
    let body = '';
    if (this.dirty || this.moved) {
      this.dirty = false;
      this.moved = false;
      this.memo = new Map();
      this.box = this.frames = null;
      const ty = this.ty;
      const open = this._open();
      if (this.visual) this._ripple();
      const views = this._openViews();
      for (let y = 0; y < this.rows; y++) {
        const row = scr[y];
        const over = views.filter((v) => y >= v.top && y < v.end && v.holds(row));
        const key = over.map((v) => v.id).join(' ');
        if (!row.dirty && row.view === key && (key ? !row.stale : this._want(y) === row.ctx && !this._railMoved(row, y))) continue;
        row.view = key;
        row.stale = false;
        body += this._drawRow(row, y, y > 0 ? scr[y - 1] : this.gone, over);
      }
      this.memo = null;
      this._remind();
      if (body) body = open + body + this._close();
      else { this.drawing = false; this.ty = ty; }
    }
    let cx = this.x;
    if (cur.shown && cur.cmap) cx = cur.cmap[this._caretAt(cur)];
    if (!body && ((!this.desync && cx === this.x) || this.parked === this.y * 65536 + cx)) return '';
    let s = body;
    s += this._place(cx);
    if (body && !this.frame) s += '\x1b[?2026l';
    this.desync = cx !== this.x || (this.wrap && !this.tw);
    this.parked = this.y * 65536 + cx;
    return s;
  }

  _ripple() {
    let col = -1;
    for (let y = this.rows - 2; y >= 0; y--) {
      const [row, next] = [this.scr[y], this.scr[y + 1]];
      if (!row.shown) {
        col = -1;
        continue;
      }
      if (row.dep && next.dirty) row.dirty = true;
      if (col < 0 && next.dirty) col = startsAt(next, this.cols);
      if (col >= 0 && row.x0 === col + 1 && row.vb === row.x0) row.dirty = true;
      else col = -1;
    }
  }

  _mend(y, a, b) {
    if (!this.visual && !this.bare) return null;
    const written = (text) => this.keys.halves(text) || (this.truth && this.truth.halves(text)) || [];
    if (this.visual && this._prompt().has(y)) return written;
    const row = this.scr[y];
    let typed = y === this.y;
    if (typed) this.typing = row;
    if (this.inside) typed = Boolean(row.at[b - 1].st.bg) || (y === 0 && row.at.some((at) => at.st.v));
    for (let x = a; x < b && !typed && !this.inside; x++) typed = row.ch[x] !== '' && isRtlText(row.ch[x].codePointAt(0)) && Boolean(row.at[x].st.bg);
    if (!typed && !this.inside) {
      let m = a;
      while (m < b && isSpace(row.ch[m])) m++;
      typed = asideAt(row.ch, m);
    }
    if (typed) return this.visual ? written : null;
    const truth = this.truth;
    return (text) => (truth && truth.halves(text)) || halfSpaces(text, truth ? truth.words : this.words);
  }

  refreshTruth() {
    if (!this.truth || !this.truth.refresh()) return false;
    for (const { scr } of [this, ...this.views.values()]) for (const row of scr) row.dirty = true;
    this.dirty = true;
    return true;
  }

  _drawRow(row, y, above, views = []) {
    const outer = TRUTH;
    TRUTH = this.truth || this.keys.text ? this.lore : null;
    try {
      return views.length ? this._paintViews(row, y, views) : this._paintRow(row, y, above);
    } finally {
      TRUTH = outer;
    }
  }

  _openViews() {
    const views = [];
    if (this.pi) return views;
    for (let y = 0; y < this.rows; y++) {
      const x = this.scr[y].ch.lastIndexOf('\u2715');
      if (x > 3) views.push(...this._windowAt(y, x));
    }
    this.side = views.find((view) => view.field) || null;
    try {
      for (const view of views) this._fillView(view);
      return views;
    } catch {
      this.views.clear();
      this.side = null;
      return [];
    }
  }

  _windowAt(y, x) {
    const cols = this.cols;
    const ch = this.scr[y].ch;
    const rest = ch.slice(x + 1).join('').trimEnd();
    const framed = /^\u2500*\u256e$/.test(rest);
    const left = framed ? ch.lastIndexOf('\u256d', x) : rest ? -1 : ch.lastIndexOf('\u2502', x);
    if (left < 0) return [];
    const right = framed ? ch.indexOf('\u256e', x) : cols;
    const walls = (k) => k < this.rows && isColumnRule(this.scr[k].ch[left]) && (!framed || isColumnRule(this.scr[k].ch[right]));
    const top = y + 1;
    let foot = top;
    while (walls(foot)) foot++;
    if (foot - top < 3) return [];
    const inner = (k) => this.scr[k].ch.slice(left + 1, right);
    let end = -1;
    for (let k = top; k + 1 < foot; k++) {
      const line = inner(k).join('').trim();
      if (line.length > 9 && /^\u2500+$/.test(line) && /^\s*\u276f/.test(inner(k + 1).join(''))) end = k;
    }
    const views = [];
    if (!framed && y === 0) views.push({ id: `0:${left}`, top: 0, end: foot, from: 0, to: left, shift: 1, paper: -1, bare: false, holds: () => true });
    if (end > top) {
      const to = right - (framed ? 3 : 2);
      let bare = true;
      for (let k = top; k < end && bare; k++) bare = !inner(k).some((c) => c.includes('\u200c'));
      views.push({ id: `${left}:${to}`, top, end, from: left + 2, to, shift: 1, paper: left + 1, bare, holds: (row) => row.ch.slice(to, right).every((c) => c === '' || isSpace(c) || isEdge(c) || isArrow(c)) });
      views.push({ id: `${left}>`, top: end + 1, end: this._fieldEnd(end + 1, foot, left + 2, right), from: left + 2, to: right, shift: 1, paper: left + 1, bare: false, field: true, brim: framed ? 5 : 4, holds: () => true });
    }
    return views;
  }

  _fieldEnd(top, foot, from, to) {
    const inkAt = (k, x0) => {
      const { ch } = this.scr[k];
      let x = x0;
      while (x < to && (ch[x] === '' || isSpace(ch[x]))) x++;
      return x;
    };
    const { ch, at } = this.scr[top];
    const enter = ch.lastIndexOf(ENTER, to - 1);
    let end = top + 1;
    if (enter < from) return end;
    const first = inkAt(top, from + 1);
    let ink = first < enter ? at[first] : null;
    for (let k = end; k < foot; k++) {
      const row = this.scr[k];
      const x = inkAt(k, from);
      if (x < to) {
        if (x < from + 2 || sameInk(row.at[x], at[enter]) || (ink ? !sameInk(row.at[x], ink) : isBox(row.ch[x]))) break;
        ink = row.at[x];
      }
      if (x < to || k === this.y) end = k + 1;
    }
    return end;
  }

  _fillView(view) {
    const { id, top, end, from, to, paper, bare } = view;
    const cols = to - from;
    let sub = this.views.get(id);
    if (!sub) {
      sub = new Relay({ cols, rows: 1, visual: this.visual, markCells: this.markCells, truth: this.truth });
      sub.words = this.words;
      sub.keys = this.keys;
      sub.inside = paper >= 0;
      this.views.set(id, sub);
    }
    const all = sub.bare !== bare || sub.rows !== end - top;
    sub.bare = bare;
    sub.rows = end - top;
    sub.field = Boolean(view.field);
    if (sub.field) sub.brim = view.brim;
    const typing = sub.field && this.y >= top && this.y < end && this.x >= from && this.x < to;
    sub.y = typing ? this.y - top : -1;
    sub.x = typing ? this.x - from : 0;
    sub.main = sub.scr = [];
    for (let k = top; k < end; k++) {
      const row = this.scr[k];
      const sheet = paper < 0 ? undefined : row.at[paper].st.bg;
      row.subs ??= new Map();
      let own = row.subs.get(id);
      if (!own) row.subs.set(id, own = new Row(cols));
      let fresh = all;
      for (let x = 0; x < cols; x++) {
        const ch = row.ch[from + x];
        const at = sheet ? withBg(row.at[from + x], sheet, undefined) : row.at[from + x];
        if (own.ch[x] === ch && own.at[x] === at) continue;
        if (!fresh) sub._before(own);
        fresh = true;
        own.ch[x] = ch;
        own.at[x] = at;
      }
      if (fresh || (sub.field && own.cmapX !== (sub.y === k - top ? sub.x : -1))) own.dirty = true;
      sub.scr.push(own);
    }
    for (const k of sub._relayout()) this.scr[top + k].stale = true;
    view.sub = sub;
  }

  _relayout() {
    const outer = TRUTH;
    TRUTH = this.truth || this.keys.text ? this.lore : null;
    const scr = this.scr;
    const done = [];
    this.drawn = this.epoch++;
    this.memo = new Map();
    this.box = null;
    try {
      if (this.visual) this._ripple();
      for (let y = 0; y < this.rows; y++) {
        const row = scr[y];
        if (!row.dirty && this._want(y) === row.ctx && !this._railMoved(row, y)) continue;
        row.out = this._layRow(row, y, y > 0 ? scr[y - 1] : null);
        done.push(y);
      }
    } finally {
      TRUTH = outer;
      this.memo = null;
    }
    this._remind();
    return done;
  }

  _remind() {
    if (!this.visual || !this.box || !this.box.size) return;
    const rows = [...this.box].sort((a, b) => a - b).map((y) => {
      const row = this.scr[y];
      const text = (row.shown && row.lch ? row.lch : row.ch).slice(2).map((c) => (c === '' ? '' : String.fromCodePoint(c.codePointAt(0)))).join('').trimEnd();
      return (this.field && text.endsWith(ENTER) ? text.slice(0, -1) : text).trim();
    });
    this.past = rows.join(' ');
  }

  _paintViews(row, y, views) {
    const cols = this.cols;
    const dch = row.ch.slice();
    const dat = row.at.slice();
    const cmap = new Int16Array(cols + 1);
    const vmap = new Int16Array(cols);
    const lmap = new Int16Array(cols);
    for (let x = 0; x <= cols; x++) cmap[x] = x;
    for (let x = 0; x < cols; x++) vmap[x] = lmap[x] = x;
    const lch = row.ch.slice();
    const segs = [];
    let halves = null;
    for (const { sub, top, from, to, shift, paper } of views) {
      const own = sub.scr[y - top];
      if (!own.shown || !own.out) continue;
      const sheet = paper < 0 ? undefined : row.at[paper].st.bg;
      const [och, oat] = own.out;
      const at = from - (own.dir === 1 && (from >= shift || blankCell(och[0], oat[0])) ? shift : 0);
      for (let x = from; x < to; x++) {
        dch[x] = ' ';
        dat[x] = bceOf(row.at[paper < 0 ? to - 1 : paper]);
        lch[x] = own.lch[x - from];
      }
      for (let k = Math.max(0, -at); k < to - from; k++) {
        dch[at + k] = och[k];
        dat[at + k] = sheet ? withBg(oat[k], undefined, sheet) : oat[k];
        vmap[at + k] = from + own.vmap[k];
        lmap[at + k] = own.lmap[k] < 0 ? from - 1 : from + own.lmap[k];
      }
      for (let k = 0; k <= to - from; k++) cmap[from + k] = Math.max(0, at + own.cmap[k]);
      if (own.halves) for (const k of own.halves) (halves ??= new Set()).add(from + k);
      segs.push({ a: from, b: to, dir: own.dir });
    }
    row.dirty = false;
    row.ctx = 0;
    row.dir = 0;
    row.b0 = -1;
    row.x0 = -1;
    row.dep = false;
    row.soft = false;
    row.was = null;
    row.rails = null;
    row.shown = segs.length > 0;
    row.rtl = row.shown;
    row.cmap = row.shown ? cmap : null;
    row.vmap = vmap;
    row.lmap = lmap;
    row.lch = lch;
    row.halves = halves;
    row.segs = row.shown ? segs : null;
    row.cmapX = this.y === y ? this.x : -1;
    return this._emit(row, y, dch, dat);
  }

  _emit(row, y, dch, dat) {
    if (this.sel) {
      dat = dat.slice();
      this._mark(y, dat, row.shown ? row.lmap : null);
    }
    const [cells, end] = emitCells(dch, dat, this.cols, this.ltrMarks);
    row.tlen = end;
    return this._goto(y, 0) + cells;
  }

  _paintRow(row, y, above) {
    return this._emit(row, y, ...this._layRow(row, y, above));
  }

  _layRow(row, y, above) {
    const { tops, bar } = this.pi ? layersOf(row.ch, row.cuts) : UNCOVERED;
    if (bar >= 0 && bar < this.cols - 1 && rowHasRtl(row)) return this._layBarred(row, y, above, bar);
    if (tops.length) return this._layUnder(row, y, above, tops);
    row.base = null;
    if (this.pi && rowHasRtl(row)) {
      row.under = [row.ch.slice(), row.at.slice()];
      if (bar >= 0) row.under[0][bar] = ' ';
    }
    return this._layAlone(row, y, above);
  }

  _layBarred(row, y, above, bar) {
    const { ch, at, cuts } = row;
    const end = this.cols - 1;
    row.ch = ch.slice();
    row.at = at.slice();
    [row.ch[bar], row.ch[end]] = [' ', ch[bar]];
    [row.at[bar], row.at[end]] = [at[end], at[bar]];
    row.cuts = cuts.filter((x) => x < bar).concat(end, end + 1);
    try {
      return this._layRow(row, y, above);
    } finally {
      row.ch = ch;
      row.at = at;
      row.cuts = cuts;
    }
  }

  _layUnder(row, y, above, tops) {
    const { ch, at } = row;
    const cols = this.cols;
    const covered = (x) => tops.some(([a, b]) => x >= a && x < b);
    const under = row.under && ch.every((c, x) => covered(x) || x === cols - 1 || c === row.under[0][x]) ? row.under : null;
    const own = ch.slice();
    const look = at.slice();
    const rooms = [];
    for (const [a, b] of tops) {
      const solid = isBox(ch[a]);
      const fill = bceOf(at[a > 0 ? a - 1 : Math.min(b, cols - 1)]);
      for (let x = a; x < b; x++) {
        own[x] = under && !solid ? under[0][x] : ' ';
        look[x] = under && !solid ? under[1][x] : fill;
      }
      if (solid) rooms.push([a, b]);
    }
    wholeGlyphs(own);
    const inside = this.y === y && this.scr[y] === row && covered(this.x);
    row.ch = own;
    row.at = look;
    row.rooms = rooms.length ? rooms : null;
    this.veiled = inside;
    let out;
    try {
      out = this._layAlone(row, y, above);
    } finally {
      row.ch = ch;
      row.at = at;
      row.rooms = null;
      this.veiled = false;
    }
    row.base = own;
    const laid = tops.map(([a, b]) => (hasRtlText(ch, a, b) ? this._layOver(row, y, a, b) : null));
    if (!row.shown && !laid.some(Boolean)) return [ch, at];
    const dch = out[0].slice();
    const dat = out[1].slice();
    if (!row.shown) {
      row.shown = row.rtl = true;
      row.dir = 0;
      row.b0 = -1;
      row.segs = [];
      row.lch = own;
      row.halves = null;
      row.cmap = Int16Array.from({ length: cols + 1 }, (_, x) => x);
      row.vmap = Int16Array.from({ length: cols }, (_, x) => x);
      row.lmap = row.vmap.slice();
    }
    tops.forEach(([a, b], k) => {
      const top = laid[k];
      for (let x = a; x < b; x++) {
        dch[x] = top ? top.ch[x - a] : ch[x];
        dat[x] = top ? top.at[x - a] : at[x];
        row.vmap[x] = top ? a + top.row.vmap[x - a] : x;
        row.lmap[x] = x;
      }
      if (!top) row.segs.unshift({ a, b, dir: 0 });
      else if (top.row.segs.length) row.segs.unshift(...top.row.segs.map((g) => ({ a: a + g.a, b: a + g.b, dir: g.dir })));
      else row.segs.unshift({ a, b, dir: top.row.dir });
      if (inside && this.x >= a && this.x < b) row.cmap[this.x] = top ? a + top.row.cmap[this.x - a] : this.x;
    });
    wholeGlyphs(dch);
    row.cmapX = this.y === y ? this.x : -1;
    return [dch, dat];
  }

  _layOver(row, y, a, b) {
    const sub = new Relay({ cols: b - a, rows: 1, markCells: this.markCells, pi: false });
    const own = sub.scr[0];
    for (let x = a; x < b; x++) {
      own.ch[x - a] = row.ch[x];
      own.at[x - a] = row.at[x];
    }
    const here = this.y === y && this.x >= a && this.x < b;
    sub.y = here ? 0 : -1;
    sub.x = here ? this.x - a : 0;
    const [ch, at] = sub._layRow(own, 0, null);
    return own.shown ? { ch, at, row: own } : null;
  }

  _layAlone(row, y, above) {
    const ctx = this.scr[y] === row ? this._want(y) : 0;
    row.dirty = false;
    row.ctx = ctx;
    row.rtl = ctx === 1 || rowHasRtl(row);
    if (row.rtl) {
      try {
        const out = this._drawRtl(row, y, above);
        row.shown = true;
        if (row.dir === 1 && this.scr[y] === row) this._remember(row);
        return out;
      } catch {
        row.rtl = false;
      }
    }
    row.shown = false;
    row.cmap = null;
    row.segs = null;
    return [row.ch, row.at];
  }

  _paragraph(y, a, b, whole) {
    const cols = this.cols;
    const start = (row) => {
      if (!whole && !isColumnRule(row.ch[a - 1])) return [-1, false];
      if (whole) {
        const [m0, , b0] = leadOf(row.ch, row.at, 0, cols, true);
        return m0 < cols && !isDash(row.ch[m0]) ? [b0, b0 > m0 && !isEdge(row.ch[m0])] : [-1, false];
      }
      let x = a;
      while (x < b && (row.ch[x] === '' || isSpace(row.ch[x]))) x++;
      return x < b ? [x, false] : [-1, false];
    };
    const end = (row) => {
      let x = b;
      while (x > a && (row.ch[x - 1] === '' || isSpace(row.ch[x - 1]))) x--;
      return x;
    };
    const [vb, lead] = start(this.scr[y]);
    if (vb < 0) return null;
    const near = (x) => x >= vb - 1 && x <= vb + 1;
    const up = [];
    for (let k = y - 1; k >= 0 && y - k < 60 && !lead; k--) {
      const [x, head] = start(this.scr[k]);
      if (x < 0 || !near(x)) break;
      up.push({ row: this.scr[k], x, head });
      if (head) break;
    }
    const down = [];
    for (let k = y + 1; k < this.rows && k - y < 60; k++) {
      const [x, head] = start(this.scr[k]);
      if (x < 0 || head || !near(x)) break;
      down.push({ row: this.scr[k], x });
    }
    if (!down.length) return null;
    const all = up.concat(down);
    const low = Math.min(...all.map((r) => r.x));
    return {
      edited: this.y >= y - up.length && this.y <= y + down.length && this.x >= Math.min(low, vb),
      next: down[0].row,
      last: down[down.length - 1].x,
      low,
      top: Math.max(...all.map((r) => end(r.row))),
      a,
      b,
    };
  }

  _slidFrom(y) {
    const cols = this.cols;
    const [, , vb] = leadOf(this.scr[y].ch, this.scr[y].at, 0, cols, true);
    for (let k = y - 1, seen = 0; vb > 0 && k >= 0 && seen < 12; k--) {
      const row = this.scr[k];
      const [m0, , b0] = leadOf(row.ch, row.at, 0, cols, true);
      if (m0 >= cols) continue;
      if (isBox(row.ch[m0])) break;
      seen++;
      const text = row.shown && row.x0 >= 0 ? row.x0 : b0;
      if (text === vb) break;
      if (text === vb - 1 || (b0 > m0 && m0 === vb - 1)) return vb - 1;
    }
    return -1;
  }

  _grid(y, r0, r1) {
    const edges = (ch) => {
      if (!isJunction(ch[r0]) || !isJunction(ch[r1 - 1])) return null;
      const set = new Set();
      for (let x = r0; x < r1; x++) {
        if (!isBox(ch[x])) return null;
        if (isJunction(ch[x])) set.add(x);
      }
      return set;
    };
    for (const step of [-1, 1]) {
      for (let k = y + step; k >= 0 && k < this.rows && Math.abs(k - y) < 60; k += step) {
        const ch = this.scr[k].ch;
        const set = edges(ch);
        if (set) return set;
        if (!isColumnRule(ch[r0])) break;
      }
    }
    return null;
  }

  _boxed(y, r0, r1) {
    for (const [step, left, right] of [[-1, '╭', '╮'], [1, '╰', '╯']]) {
      for (let k = y + step; k >= 0 && k < this.rows && Math.abs(k - y) < 60; k += step) {
        const ch = this.scr[k].ch;
        if (ch[r0] === left && ch[r1 - 1] === right) return true;
        if (!isColumnRule(ch[r0]) || !isColumnRule(ch[r1 - 1])) break;
      }
    }
    return false;
  }

  _railMoved(row, y) {
    if (row.rails === null || !held(row) || row.rails.every(([x, was]) => this._scrollbar(y, x) === was)) return false;
    row.lch = row.prior = row.was = null;
    return true;
  }

  _scrollbar(y, x) {
    const at = (k) => (k >= 0 && k < this.rows ? this.scr[k].ch[x] : '');
    const here = at(y);
    if (isUp(here)) return isEdge(at(y + 1)) || isDown(at(y + 1));
    if (isDown(here)) return isEdge(at(y - 1)) || isUp(at(y - 1));
    if (!isEdge(here)) return false;
    let k = y;
    while (isEdge(at(k))) k--;
    if (isUp(at(k))) return true;
    k = y;
    while (isEdge(at(k))) k++;
    return isDown(at(k));
  }

  _table(row, y) {
    const cols = this.cols;
    const ch = row.ch;
    let r0 = 0;
    while (r0 < cols && isSpace(ch[r0])) r0++;
    let r1 = cols;
    while (r1 > r0 && isSpace(ch[r1 - 1])) r1--;
    if (r1 - r0 > 2 && isColumnRule(ch[r0]) && isColumnRule(ch[r1 - 1]) && this._boxed(y, r0, r1)) {
      r0++;
      r1--;
      while (r0 < r1 && isSpace(ch[r0])) r0++;
      while (r1 > r0 && isSpace(ch[r1 - 1])) r1--;
      if (r1 - r0 > 2 && this._scrollbar(y, r1 - 1)) {
        r1--;
        while (r1 > r0 && isSpace(ch[r1 - 1])) r1--;
      }
    }
    if (r1 - r0 < 3 || !isColumnRule(ch[r0]) || !isColumnRule(ch[r1 - 1])) return null;
    if (strongEnds(ch, r0, r1)[0] < 0) return null;
    const grid = this._grid(y, r0, r1);
    const cells = cellsOf(ch, row.at, r0, r1, cols);
    const fits = (levels) => {
      if (!grid) return true;
      let x = r0;
      for (const k of visualOrder(levels)) {
        if (isColumnRule(cells[k].ch) !== grid.has(x)) return false;
        x += cells[k].w;
      }
      return true;
    };
    const cps = cpsOf(cells);
    const key = grid ? [...grid].map((x) => x - r0).sort((a, b) => a - b).join(',') : '';
    const c = [undo(cps, 0, null, grid ? fits : null, key), undo(cps, 1, null, grid ? fits : null, key)];
    const ok = c.map((x) => x.ok && fits(x.levels));
    if (!ok[0] && !ok[1]) return null;
    const known = c[0].known !== c[1].known ? (c[0].known > c[1].known ? 0 : 1) : -1;
    const plain = c.map((x, k) => ok[k] && !x.searched);
    const lean = ok[0] && ok[1] ? c.map((x) => leftAligned(cells, x.levels)) : [0, 0];
    const level = known >= 0 && fits(c[known].levels) ? known : ok[0] !== ok[1] ? (ok[1] ? 1 : 0) : plain[0] !== plain[1] ? (plain[1] ? 1 : 0) : c[0].pen !== c[1].pen ? (c[0].pen < c[1].pen ? 0 : 1) : lean[1] > lean[0] ? 1 : 0;
    const [nch, nat, org] = toLogical(ch, row.at, r0, cells, c[level].levels, cols);
    return { ch: nch, at: nat, org, turned: turnedAt(cells, c[level]) };
  }

  _apart(row, y) {
    const { ch, at } = row;
    const cols = this.cols;
    return this._table(row, y) || (titleIn(ch, cols) ? titleSource(ch, at, cols) : null) || this._typedApart(row, y) || textSource(ch, at, cols);
  }

  _typedApart(row, y) {
    if (!this._prompt().has(y)) return null;
    const { ch, at } = row;
    const cols = this.cols;
    const x0 = 2;
    let x1 = cols;
    while (x1 > x0 && isSpace(ch[x1 - 1])) x1--;
    const enter = this.field && ch[x1 - 1] === ENTER ? x1 - 1 : -1;
    if (enter > 0) do x1--; while (x1 > x0 && isSpace(ch[x1 - 1]));
    const runs = inkRuns(ch, at, x0, x1);
    if (!runs.some((r) => r.rtl)) return null;
    const prev = row.seen === this.drawn ? row.prior : row.shown ? row.lch : null;
    const before = prev && prev.length === cols ? prev : null;
    const over = this._prompt().has(y - 1) ? this.scr[y - 1] : null;
    const here = this.y === y;
    const lits = [];
    if (here) for (let x = x0; x < cols; x++) if (at[x].st.v) lits.push(x);
    const lit = lits.length === 1 ? lits[0] : -1;
    const cells = cellsOf(ch, at, x0, x1, cols);
    const out = [];
    let k = 0;
    runs.forEach((run, i) => {
      if (!run.rtl) return;
      const part = { a: i ? runs[i - 1].b : x0, b: i + 1 < runs.length ? runs[i + 1].a : x1, prev: i - 1, last: i + 1 === runs.length };
      while (k < cells.length && cells[k].x < part.a) out.push(cells[k++]);
      const from = k;
      while (k < cells.length && cells[k].x < part.b) k++;
      const own = cells.slice(from, k);
      const { read, lost } = readPart(own, part, {
        lit,
        caret: here ? this.x : -1,
        plain: this.field,
        spare: enter > 0 && this._widest(y, x1) ? Math.min(enter - 1 - x1, 3) : 0,
        hint: before ? hintIn(before, part.a, part.last ? cols : part.b) : null,
        past: this._memory(),
        gap: (text) => this._gapAfter(wordBefore(ch, runs, i), text, before ? before.slice(part.a) : []),
        fits: i || !over ? undefined : (word) => this._wrapped(over, word),
        vote: sidesVote(ch, part.a, part.b),
        lean: over && !i ? rowDir(over) : 1,
        cols,
      });
      for (let n = lost - 1; n >= 0; n--) out.push({ ch: ' ', at: at[part.b + n], w: 1, x: part.b + n });
      out.push(...read);
    });
    while (k < cells.length) out.push(cells[k++]);
    const [nch, nat, org] = inOrder(ch, at, x0, out, out.map((_, i) => i), cols);
    return { ch: nch, at: nat, org, x0 };
  }

  _memory() {
    if (!this.past) return null;
    const { version } = this.keys;
    if (!this.echo || this.echo.past !== this.past || this.echo.version !== version) this.echo = { id: ++echoes, past: this.past, version, text: `${this.past}\n${this.keys.plain}` };
    return this.echo;
  }

  _widest(y, end) {
    return this.scr.every((row, k) => {
      if (k === y) return true;
      let x = this.cols;
      while (x > 0 && isSpace(row.ch[x - 1])) x--;
      return (k === this.y ? Math.max(x, this.x + 1) : x) < end;
    });
  }

  _wrapped(above, word) {
    const ch = above.shown && above.lch ? above.lch : above.ch;
    let end = this.cols;
    while (end > 0 && (isSpace(ch[end - 1]) || (this.field && ch[end - 1] === ENTER))) end--;
    return end + 1 + word.reduce((n, c) => n + c.w, 0) > this.cols - this.brim;
  }

  _gapAfter(word, cells, before) {
    const first = firstWord(cells);
    if (!first.length) return 1;
    const next = first.map((c) => c.ch).join('');
    const was = before.findIndex((c) => !isSpace(c));
    if (was >= 0 && was < 4 && before.slice(was, was + first.length).join('') === next) return was;
    if (TIGHT.has(first[0].ch)) return 0;
    const typed = this.keys.text.replace(/\u200c/g, '');
    for (const n of [1, 0, 2, 3]) if (typed.includes(word + ' '.repeat(n) + next)) return n;
    return aloneEnding(cpsOf(first), 0) ? 0 : 1;
  }

  _drawRtl(row, y, above) {
    const cols = this.cols;
    const bar = this.pi || this.field ? null : chipBar(row.ch, row.at, cols, this.visual);
    const src = bar && this.visual ? chipSource(row.ch, row.at, cols, bar) : this.visual && this.scr[y] === row ? this._apart(row, y) : null;
    const lay = src || row;
    const dch = lay.ch.slice();
    const dat = lay.at.slice();
    const cmap = new Int16Array(cols + 1);
    for (let x = 0; x <= cols; x++) cmap[x] = x;
    const vmap = new Int16Array(cols);
    const lmap = new Int16Array(cols);
    for (let x = 0; x < cols; x++) {
      vmap[x] = src ? src.org[x] : x;
      lmap[x] = x;
    }
    const maps = { cmap, vmap, lmap, lch: lay.ch.slice(), segs: [], halves: null };
    const cursorX = this.y === y && this.scr[this.y] === row && !this.veiled ? this._caretAt(row) : -1;
    const below = this.visual && this.scr[y] === row && y + 1 < this.rows ? this.scr[y + 1] : null;
    const keep = this.visual && row.was && row.was.length === cols && row.x0 > 0 && lettersOf(row.was) === lettersOf(row.ch) ? row.x0 : -1;
    row.was = this.visual ? row.ch.slice() : null;
    row.dir = 0;
    row.b0 = -1;
    row.x0 = -1;
    row.dep = false;
    row.soft = false;
    const here = this.scr[y] === row;
    row.rails = null;
    if (here && !this.pi) for (let x = 0; x < cols; x++) if (isRail(row.ch[x])) (row.rails ??= []).push([x, this._scrollbar(y, x)]);
    if (!this.visual && !this.pi && here && row.ch.some((c) => c.length > 1 && c.includes('\u200c'))) this.words.learn(row.ch.join(''));
    const blank = (x) => blankCell(lay.ch[x], lay.at[x]);
    const barred = this.pi && layersOf(row.ch, row.cuts).bar === cols - 1;
    const edge = barred || (!src && !bar && cols > 2 && blank(cols - 2) && (isEdge(lay.ch[cols - 1]) || (isArrow(lay.ch[cols - 1]) && blank(cols - 3))));
    const extra = this.pi && here ? this._piLook(row, y, edge ? cols - 1 : cols) : null;
    if (extra && extra.quote && extra.quote.from < 0) return this._loneBars(row, extra.quote, edge, dch, dat, maps, cursorX);
    const bars = extra && extra.quote ? extra.quote.bars : [];
    const title = bar ? null : titleIn(lay.ch, cols);
    if (title) layoutSegment(row, title[0], title[1], false, dch, dat, maps, cursorX, null, null, cols, this.visual, this.markCells, src, this.drawn);
    else if (bar) for (const c of bar) layoutSegment(row, c.a, c.b, false, dch, dat, maps, cursorX, null, null, cols, this.visual, this.markCells, src, this.drawn, false, 0, true);
    else for (const [from, to] of roomsBeside(row.rooms, cols)) for (let x = from, a = from; x <= to; x++) {
      if (x < to && (!isColumnRule(lay.ch[x]) || bars.includes(x)) && !(edge && x === cols - 1) && !(here && !this.pi && isRail(lay.ch[x]) && this._scrollbar(y, x))) continue;
      if (x > a) {
        const whole = a === 0 && (x === to || (edge && x === cols - 1));
        const cell = !whole && above && above.shown && above.segs ? above.segs.find((g) => g.a === a && g.b === x) : null;
        const railed = here && !this.pi && x < cols && this._scrollbar(y, x);
        let wall = x;
        if (railed) do wall++; while (wall < cols && isSpace(lay.ch[wall]));
        const walled = !whole && a > 0 && isColumnRule(lay.ch[a - 1]);
        const inner = this.visual && !src && !whole && a > 0 && here && (wall < cols ? this._boxed(y, a - 1, wall + 1) : a === 1);
        const bar = walled && (wall === cols || (edge && wall === cols - 1));
        const para = this.visual && !src && (whole || bar) && here ? this._paragraph(y, a, x, whole) : null;
        layoutSegment(row, a, x, whole, dch, dat, maps, cursorX, whole ? above : cell, whole ? below : null, whole && x < cols - 1 ? x : cols, this.visual, this.markCells, src, this.drawn, inner, whole ? row.ctx : 0, false, whole ? keep : -1, para, here ? this._mend(y, a, x) : null, extra, whole && this.visual && !src && here ? this._slidFrom(y) : -1);
      }
      a = x + 1;
    }
    if (src && src.x0 >= 0) {
      row.x0 = src.x0;
      row.vb = src.x0;
      while (row.vb < cols - 1 && isSpace(row.ch[row.vb])) row.vb++;
    }
    if (edge) {
      dch[cols - 1] = lay.ch[cols - 1];
      dat[cols - 1] = lay.at[cols - 1];
      cmap[cols - 1] = cols - 1;
      vmap[cols - 1] = cols - 1;
      lmap[cols - 1] = cols - 1;
    }
    return this._kept(row, dch, dat, maps, cursorX);
  }

  _kept(row, dch, dat, maps, cursorX) {
    row.segs = maps.segs;
    row.cmap = maps.cmap;
    row.vmap = maps.vmap;
    row.lmap = maps.lmap;
    row.lch = maps.lch;
    row.halves = maps.halves;
    row.cmapX = cursorX < 0 ? -1 : this.x;
    return [dch, dat];
  }

  _loneBars(row, quote, edge, dch, dat, maps, cursorX) {
    const last = this.cols - 1 - (edge && quote.bars[0] === 0 ? 1 : 0);
    if (row.ctx === 1) {
      const looks = quote.bars.map((x) => row.at[x]);
      for (const x of quote.bars) {
        dch[x] = ' ';
        dat[x] = row.at[last - x];
      }
      quote.bars.forEach((x, k) => {
        dch[last - x] = row.ch[x];
        dat[last - x] = looks[k];
        maps.vmap[last - x] = x;
        maps.vmap[x] = last - x;
      });
      row.dir = 1;
    }
    return this._kept(row, dch, dat, maps, cursorX);
  }

  _piLook(row, y, end) {
    const quote = quoteOf(row.ch, end);
    const frame = this._frame(y);
    const { ask = null, foot = false } = frame || {};
    const listed = Boolean(ask) && y >= ask.a && y <= ask.z;
    return {
      quote: quote && !this._walled(y, quote) ? quote : null,
      told: (y > 0 && isBorder(this.scr[y - 1].ch)) || this._opensMessage(y),
      turn: listed && pointerAt(row.ch) >= 0,
      gap: listed ? 2 : 3,
      name: foot ? nameAt(row.ch, end) : -1,
    };
  }

  _opensMessage(y) {
    const paper = (k) => (k >= 0 ? this.scr[k].at[0].st.bg : undefined);
    return Boolean(paper(y)) && paper(y - 1) === paper(y) && paper(y - 2) !== paper(y) && this._info(this.scr[y - 1]).kind === 'blank';
  }
}

const UNCOVERED = { tops: [], bar: -1 };

const isField = (ch) => ch[0] === '>' && isSpace(ch[1]);

function roomsBeside(taken, cols) {
  if (!taken) return [[0, cols]];
  const rooms = [];
  let from = 0;
  for (const [a, b] of taken) {
    if (a > from) rooms.push([from, a]);
    from = b;
  }
  if (from < cols) rooms.push([from, cols]);
  return rooms;
}

function wholeGlyphs(ch) {
  for (let x = 0; x < ch.length; x++) {
    const wide = ch[x] !== '' && cpWidth(ch[x].codePointAt(0)) === 2;
    if (wide && ch[x + 1] !== '') ch[x] = ' ';
    else if (wide) x++;
    else if (ch[x] === '') ch[x] = ' ';
  }
}

function readsRtl(ch) {
  const cps = [];
  for (const c of ch) if (c !== '') cps.push(c.codePointAt(0));
  return cps.some(isRtlText) && (paragraphLevel(cps) === 1 || leansRtl(cps));
}

const C1_INTRO = new Set([0x9b, 0x9d, 0x90, 0x98, 0x9e, 0x9f]);

const RULE = '\u2500';

function isRule(row, cols, mark = RULE) {
  if (!row) return false;
  let n = 0;
  for (const c of row.ch) {
    if (c === mark) n++;
    else if (c !== ' ' && c !== '') return false;
  }
  return 2 * n > cols;
}

function titleIn(ch, cols) {
  let from = 0;
  while (from < cols && isSpace(ch[from])) from++;
  let to = cols;
  while (to > from && isSpace(ch[to - 1])) to--;
  let a = from;
  while (a < to && ch[a] === RULE) a++;
  let b = to;
  while (b > a && ch[b - 1] === RULE) b--;
  return a > from && b < to && a < b && 2 * (a - from + to - b) > cols && isSpace(ch[a]) && isSpace(ch[b - 1]) ? [a, b] : null;
}

function rowHasRtl(row) {
  for (const ch of row.ch) {
    if (ch === '' || ch === ' ') continue;
    if (isRtlText(ch.codePointAt(0))) return true;
  }
  return false;
}

const rowDir = (row) => (row.shown && row.dir === 1 ? 1 : 0);
const textOf = (row) => (row.dirty ? row.ch : row.shown && row.lch && row.lch.length === row.ch.length ? row.lch : row.base || row.ch);

const LIST_MARK = /^(?:[-*+\u2022\u25e6\u25aa\u2023\u2043]|\d{1,4}[.)]|[a-z][.)]|[ivxl]{2,6}[.)])$/;
const SPIN_WORD = /^\p{Lu}/u;
const QUOTES = new Set([0x22, 0xab, 0xbb, 0x201c, 0x201d]);
const ARABIC_SIGNS = new Set([0x60c, 0x61b, 0x61f]);
const BULLETS = new Set(['\u25cf', '\u23fa', '\u2726']);
const BLANK_ROW = { kind: 'blank' };
const BOX_ROW = { kind: 'box' };

function rowInfo(ch) {
  const toks = [];
  let cur = null;
  let rtl = false;
  let n = ch.length;
  if (n > 2 && isEdge(ch[n - 1]) && isSpace(ch[n - 2])) n--;
  for (let k = 0; k < n; k++) {
    const c = ch[k];
    if (c === '') {
      if (cur) cur.e = k + 1;
      continue;
    }
    if (isSpace(c)) {
      cur = null;
      continue;
    }
    if (isBox(c)) return BOX_ROW;
    if (!rtl && isRtlText(c.codePointAt(0))) rtl = true;
    if (!cur) {
      cur = { x: k, e: k + 1, s: '' };
      toks.push(cur);
    }
    cur.s += c;
    cur.e = k + 1;
  }
  if (!toks.length) return BLANK_ROW;
  const end = toks[toks.length - 1].e;
  const spin = toks.length > 1 && toks[0].s === '*' && !rtl && SPIN_WORD.test(toks[1].s) && toks.some((t) => t.s.includes('\u2026') || t.s === '\u00b7');
  const p = toks.length > 1 && [...toks[0].s].length === 1 && isMarker(toks[0].s.codePointAt(0)) && (spin || !LIST_MARK.test(toks[0].s)) ? 1 : 0;
  const pointed = p === 1 && toks.length > 2 && LIST_MARK.test(toks[1].s) && !BULLETS.has(toks[0].s);
  const head = p === 1 && toks[0].x === 0 && !pointed;
  const lead = head && !BULLETS.has(toks[0].s);
  if (toks.length > p + 1 && LIST_MARK.test(toks[p].s)) return { kind: 'list', m: toks[p].x, t: toks[p + 1].x, head, lead, rtl, end };
  return { kind: 'text', c: toks[p].x, word: toks[p].e - toks[p].x, head, lead, rtl, end };
}

function wordStats(ch, from, st = { q: false }) {
  const w = {
    n: 0,
    r: 0,
    l: 0,
    fa: false,
    add(o) {
      this.n += o.n;
      this.r += o.r;
      this.l += o.l;
      this.fa = this.fa || o.fa;
    },
  };
  let any = false;
  let rtl = false;
  let ltr = false;
  for (let k = Math.max(0, from); k <= ch.length; k++) {
    const c = k < ch.length ? ch[k] : ' ';
    if (c === '') continue;
    if (isSpace(c)) {
      if (any) w.n++;
      if (rtl) w.r++;
      else if (ltr) w.l++;
      any = rtl = ltr = false;
      continue;
    }
    for (const u of c) {
      const cp = u.codePointAt(0);
      if (QUOTES.has(cp)) {
        st.q = cp === 0x22 ? !st.q : cp === 0xab || cp === 0x201c;
        continue;
      }
      const t = bidiClass(cp);
      if (t === L || t === R || t === AL) any = true;
      if (ARABIC_SIGNS.has(cp) || isRtlText(cp)) w.fa = true;
      if (st.q) continue;
      if (isRtlText(cp)) rtl = true;
      else if (t === L) ltr = true;
    }
  }
  return w;
}

function chipBar(ch, at, cols, visual) {
  const gap = (x) => x >= cols || isSpace(ch[x]);
  const mark = (x) => ch[x] !== '' && isMarker(ch[x].codePointAt(0));
  const chips = [];
  let x = 0;
  while (x < cols) {
    if (gap(x)) { x++; continue; }
    const a = x;
    while (!gap(x) || !gap(x + 1)) if (++x - a > 32) return null;
    let p = -1;
    if (x - a === 1 && mark(a)) p = 0;
    else if (x - a > 2 && mark(a) && isSpace(ch[a + 1])) p = 0;
    else if (visual && x - a > 2 && mark(x - 1) && isSpace(ch[x - 2])) p = 1;
    chips.push({ a, b: x, p });
  }
  if (chips.length && ch[chips[0].a] === '\u276f' && chips[0].b - chips[0].a > 1) return null;
  for (const c of chips) for (let k = c.a; k < c.b; k++) if (isBox(ch[k]) || isEdge(ch[k])) return null;
  if (chips.length >= 3 && chips.every((c) => c.p >= 0 && (visual || mark(c.a)))) return chips;
  const tabs = chips.length >= 3 && chips.filter((c) => litChip(ch, at, c, cols)).length === 1 ? chips : headerChips(ch, at, chips, cols);
  if (!tabs) return null;
  for (const c of tabs) c.p = strongEnds(ch, c.a, c.b)[0] === 1 ? 1 : 0;
  return tabs;
}

function litChip(ch, at, c, cols) {
  if (c.a < 1 || c.b >= cols || !isSpace(ch[c.a - 1]) || !isSpace(ch[c.b])) return false;
  for (let k = c.a - 1; k <= c.b; k++) if (!at[k].st.v) return false;
  return true;
}

function headerChips(ch, at, chips, cols) {
  if (chips.length !== 1) return null;
  const { a, b } = chips[0];
  let k = a;
  while (k < b && !isSpace(ch[k])) k++;
  if (k === a || k + 3 >= b || ch[k + 1] !== '\u00b7' || !isSpace(ch[k + 2]) || isSpace(ch[k + 3])) return null;
  for (let x = a; x < k; x++) if (!at[x].st.b) return null;
  if (at[k + 1].st.b || !hasRtlText(ch, k + 3, b) || b - k - 3 > 24) return null;
  for (let x = k + 3; x < b; x++) if (isSpace(ch[x]) && isSpace(ch[x + 1] ?? ' ')) return null;
  return [{ a, b: k, p: 0 }, { a: k + 1, b: k + 2, p: 0 }, { a: k + 3, b, p: 0 }];
}

function chipSource(ch, at, cols, chips) {
  const nch = ch.slice();
  const nat = at.slice();
  const org = new Int16Array(cols);
  for (let k = 0; k < cols; k++) org[k] = k;
  for (const c of chips) {
    if (!hasRtlText(ch, c.a, c.b)) continue;
    const cells = cellsOf(ch, at, c.a, c.b, cols);
    let x = c.a;
    for (const k of visualOrder(undo(cpsOf(cells), c.p).levels)) {
      const cell = cells[k];
      nch[x] = cell.ch;
      nat[x] = cell.at;
      org[x] = cell.x;
      if (cell.w === 2) { nch[x + 1] = ''; nat[x + 1] = cell.at; org[x + 1] = cell.x + 1; }
      x += cell.w;
    }
  }
  return { ch: nch, at: nat, org };
}

function lettersOf(ch) {
  let s = '';
  for (let x = 1; x < ch.length; x++) if (ch[x] !== '' && isRtlText(ch[x].codePointAt(0))) s += ch[x];
  return s;
}

function hasRtlText(ch, a, b) {
  for (let x = a; x < b; x++) if (ch[x] !== '' && isRtlText(ch[x].codePointAt(0))) return true;
  return false;
}

const isUp = (ch) => ch === '\u2191' || ch === '\u25b2';
const isDown = (ch) => ch === '\u2193' || ch === '\u25bc';
const isArrow = (ch) => isUp(ch) || isDown(ch);
const isRail = (ch) => isArrow(ch) || (isEdge(ch) && !isColumnRule(ch));

const WORDISH = /[\p{L}\p{N}_/.\-+~\\]/u;
const wordKind = (c) => (!c || isSpace(c[0]) ? 0 : WORDISH.test(String.fromCodePoint(c.codePointAt(0))) ? 1 : 2);
const blankCell = (ch, at) => isSpace(ch) && !at.visible;
const drawnCursor = (ch, at) =>
  isSpace(ch[0]) && [...ch].slice(1).every((c) => isFormatChar(c.codePointAt(0))) && Boolean(at.st.bg || at.st.v || at.st.u);

const isMarker = (cp) => {
  if (cp === 0x20 || cp === 0x29c9) return false;
  const c = bidiClass(cp);
  if (c !== ON && c !== ET && c !== ES) return false;
  return !'([{«“‘"\'<'.includes(String.fromCodePoint(cp));
};

const isDigit = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x660 && cp <= 0x669) || (cp >= 0x6f0 && cp <= 0x6f9);

const BIDI_FORMAT = (cp) => {
  const c = bidiClass(cp);
  return (c === L || c === R || c === AL || c >= 14) && isFormatChar(cp);
};

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function logicalText(text) {
  return text.split(/(\r?\n)/).map((part, k) => (k % 2 ? part : logicalLine(part))).join('');
}

function logicalLine(line) {
  const g = Array.from(GRAPHEMES.segment(line), (s) => s.segment);
  if (!g.some((c) => isRtlText(c.codePointAt(0)))) return line;
  let b = g.length;
  while (b > 0 && isSpace(g[b - 1])) b--;
  let a = 0;
  while (a < b && isSpace(g[a])) a++;
  let dot = false;
  let marked = false;
  if (!isColumnRule(g[a]) || !isColumnRule(g[b - 1])) {
    const [m0, j, b0] = leadOf(g, null, 0, b, true);
    marked = b0 > m0;
    dot = marked && dotLead(g, m0, j);
    a = b0;
  }
  const [first, last] = strongEnds(g, a, b);
  if (first < 0) return line;
  const cells = g.slice(a, b).map((ch) => ({ ch }));
  const { levels } = undoLine(g.slice(a, b).map((c) => c.codePointAt(0)), (c) => {
    if (labelEnd(g, null, a, b, true) > 0) return 0;
    if (dot && first === 0) return 0;
    if (marked && first === 0 && last === 1 && joinerFirst(cells, c[1].levels)) return 0;
    if (first === 0 && last === 1 && edgeVote(g, a, 1) + edgeVote(g, b - 1, -1) + stopVote(g, a, b) < 0) return 0;
    return first === 1 || last === 1 ? 1 : 0;
  });
  return g.slice(0, a).join('') + visualOrder(levels).map((k) => g[a + k]).join('') + g.slice(b).join('');
}

class Lore {
  constructor(relay) {
    this.relay = relay;
  }

  get version() {
    return `${this.relay.truth ? this.relay.truth.version : 0}.${this.relay.keys.version}`;
  }

  knows(text) {
    const { truth, keys } = this.relay;
    const typed = keys.knows(text);
    if (!truth) return typed;
    const saved = truth.knows(text);
    return typed ? Math.max(saved || 0, typed) : saved;
  }
}

const UNDONE = new Map();
let TRUTH = null;
const TRUTHS = new WeakMap();
let truthCount = 0;

const knownBy = (truth) => (cps) => truth.knows(String.fromCodePoint(...cps));

const truthKey = (truth) => {
  if (!truth) return '';
  if (!TRUTHS.has(truth)) TRUTHS.set(truth, ++truthCount);
  return `${TRUTHS.get(truth)}.${truth.version}:`;
};

let echoes = 0;

function undo(cps, p, hint = null, fit = null, grid = '', past = null) {
  const key = truthKey(TRUTH) + p + (past ? past.id + '\r' : '') + (hint ? String.fromCodePoint(...hint) + '\n' : '') + (fit ? grid + '\t' : '') + String.fromCodePoint(...cps);
  let found = UNDONE.get(key);
  if (!found) {
    if (UNDONE.size > 4000) UNDONE.clear();
    found = fromVisual(cps, p, hint, TRUTH ? knownBy(TRUTH) : null, fit, past ? past.text : '');
    UNDONE.set(key, found);
  }
  return found;
}

function undoLine(cps, guess, hint = null) {
  const c = [undo(cps, 0, hint), undo(cps, 1, hint)];
  const ok = c.map((x) => x.ok);
  const plain = c[0].turns.length ? 1 : 0;
  let level;
  if (c[0].known !== c[1].known) level = c[0].known > c[1].known ? 0 : 1;
  else if (ok[0] !== ok[1]) level = ok[1] ? 1 : 0;
  else if (ok[0] && c[0].full !== c[1].full) level = c[0].full > c[1].full ? 0 : 1;
  else if (ok[0] && !c[plain].turns.length && c[1 - plain].turns.length) level = c[plain].stray ? 1 - plain : plain;
  else if (ok[0] && c[0].pen !== c[1].pen) level = c[0].pen < c[1].pen ? 0 : 1;
  else level = guess(c);
  return { level, levels: c[level].levels, turns: c[level].turns, sure: ok[level] || c[level].known > 0, full: c[level].full || c[level].known > 0, known: c[level].known };
}

const NESTED = /^(?:[a-z]|ii|iii|iv|vi|vii|viii|ix|xi|xii)$/;

function leadOf(ch, at, a, b, loose = false, fill = null, quote = null) {
  const base = (x) => (ch[x] === '' ? 0x20 : ch[x].codePointAt(0));
  const blank = (x) => (loose ? isSpace(ch[x]) : blankCell(ch[x], at[x]) || (at[x] === fill && isSpace(ch[x])));
  const markerEnd = (k) => {
    if (ch[k] === '[') {
      let c = k + 1;
      while (c < b && c - k < 80 && ch[c] !== ']' && !isRtlText(base(c))) c++;
      return c < b && ch[c] === ']' ? c + 1 : k;
    }
    let e = k;
    while (e < b && !blank(e) && isMarker(base(e))) e++;
    if (e === k && e < b && isDigit(base(e))) {
      let d = e;
      while (d < b && isDigit(base(d))) d++;
      if (d < b && (ch[d] === '.' || ch[d] === ')')) e = d + 1;
    } else if (e === k) {
      let d = e;
      while (d < b && d - e < 4 && ch[d] >= 'a' && ch[d] <= 'z') d++;
      if (d > e && d < b && ch[d] === '.' && NESTED.test(ch.slice(e, d).join(''))) e = d + 1;
    }
    return e;
  };
  let m0 = a;
  while (m0 < b && blank(m0)) m0++;
  let j = quote ? quote.bars[quote.bars.length - 1] + 1 : markerEnd(m0);
  let b0 = m0;
  if (j > m0 && j < b && blank(j)) {
    b0 = j;
    while (b0 < b && blank(b0)) b0++;
    for (let n = 0; n < 2; n++) {
      const k = markerEnd(b0);
      if (k <= b0 || k >= b || !blank(k) || (n && ch[b0] !== '[')) break;
      j = k;
      b0 = k;
      while (b0 < b && blank(b0)) b0++;
    }
  }
  return [m0, j, b0];
}

const BACK = 0x2190;
const PROMPT = '\u276f';
const ENTER = '\u23ce';
const MORE = '\u2191';
const COMMAND = /^\/[A-Za-z][\w:-]*$/;

const isPrompt = (ch) => ch === PROMPT || ch === '>';
const asideAt = (ch, x) => ch.slice(x, x + 5).join('') === '/btw ';
const echoed = (ch, m0) => (ch[m0] === PROMPT ? isSpace(ch[m0 + 1]) : asideAt(ch, m0));

function commandAt(ch, m0, b) {
  let x = m0;
  if (isPrompt(ch[m0])) {
    x++;
    if (!isSpace(ch[x])) return [-1, -1];
    while (x < b && isSpace(ch[x])) x++;
  } else if (!asideAt(ch, m0)) return [-1, -1];
  const e = commandEnd(ch, x, b);
  return e > 0 ? [x, e] : [-1, -1];
}

function commandEnd(ch, x, b) {
  let e = x;
  while (e < b && ch[e] !== '' && !isSpace(ch[e])) e++;
  return e < b && COMMAND.test(ch.slice(x, e).join('')) ? e : -1;
}

function opensCommand(cells, levels, plain) {
  const order = visualOrder(levels);
  let s = '';
  let k = 0;
  for (; k < order.length; k++) {
    const c = cells[order[k]].ch;
    if (!isSpace(c)) s += c;
    else if (s) break;
  }
  if (k === order.length || !COMMAND.test(s)) return false;
  if (plain) return true;
  const look = cells[order[k - 1]].at.st.fg;
  while (k < order.length && isSpace(cells[order[k]].ch)) k++;
  return k < order.length && cells[order[k]].at.st.fg !== look;
}

function labelEnd(ch, at, x, b, loose = false) {
  let k = x;
  while (k < b && k - x < 24 && ch[k] !== '' && bidiClass(ch[k].codePointAt(0)) === L) k++;
  if (k === x || k >= b || ch[k] !== ':' || k + 1 >= b || !(loose ? isSpace(ch[k + 1]) : blankCell(ch[k + 1], at[k + 1]))) return -1;
  k++;
  while (k < b && (loose ? isSpace(ch[k]) : blankCell(ch[k], at[k]))) k++;
  return k < b ? k : -1;
}

function highlightOf(ch, at, a, b) {
  let x = b - 1;
  while (x >= a && blankCell(ch[x], at[x])) x--;
  if (x < a || !isSpace(ch[x]) || !at[x].st.bg || at[x].st.v) return null;
  return at[x];
}

const isDash = (ch) => isBox(ch) && !isJunction(ch);

function startsAt(row, cols) {
  const [m0, , b0] = leadOf(row.ch, row.at, 0, cols, true);
  return m0 < cols && b0 === m0 && !isDash(row.ch[m0]) ? m0 : -1;
}

function markAt(row, cols) {
  const [m0, , b0] = leadOf(row.ch, row.at, 0, cols, true);
  return m0 < cols && b0 > m0 ? m0 : -1;
}

function wrapped(para, vb, v1, cols) {
  if (!para || para.edited || para.last !== vb || para.low < vb) return false;
  return [para.top, cols].some((edge) => v1 < edge && wraps(para, v1, edge));
}

function opensLtr(para) {
  const [first] = strongEnds(para.next.ch, para.a, para.b);
  return first === 0;
}

function wraps(para, v1, edge = para.top) {
  const ch = para.next.ch;
  let a = para.a;
  while (a < para.b && (ch[a] === '' || isSpace(ch[a]))) a++;
  let b = para.b;
  while (b > a && (ch[b - 1] === '' || isSpace(ch[b - 1]))) b--;
  let l = a;
  while (l < b && !isSpace(ch[l])) l++;
  let r = b;
  while (r > l && !isSpace(ch[r - 1])) r--;
  return a < b && v1 + 1 + Math.min(l - a, b - r || l - a) > edge;
}

function continues(row, x0, cols) {
  const [m0, , b0] = leadOf(row.ch, row.at, 0, cols, true);
  return m0 < cols && b0 === m0 && m0 >= x0 && m0 <= x0 + 2;
}

const LEADS = new Set(['\u00b7', '\u2610', '\u2612']);

function edgeVote(ch, x, step) {
  while (ch[x] === '') x += step;
  const cp = ch[x].codePointAt(0);
  const c = bidiClass(cp);
  if (c === L || c === R || c === AL || c === EN || c === AN) return 0;
  const bracket = bracketType(cp);
  if (bracket) return (bracket === 1) === (step > 0) ? -1 : 1;
  if (LEADS.has(ch[x])) return step > 0 ? -1 : 1;
  return step > 0 ? 1 : -1;
}

const RTL_STOPS = new Set([0x61b, 0x61f, 0x6d4]);

function stopVote(ch, a, b) {
  let x = b - 1;
  while (x >= a && (ch[x] === '' || bidiClass(ch[x].codePointAt(0)) !== L)) x--;
  let k = x + 1;
  while (k < b && (ch[k] === '' || isSpace(ch[k]))) k++;
  if (k > x + 1 && k + 1 < b && ch[k] === ')' && isRtlText(ch[k + 1].codePointAt(0))) return -1;
  for (; k < b; k++) {
    if (ch[k] === '') continue;
    const c = bidiClass(ch[k].codePointAt(0));
    if (c === R || c === AL) return RTL_STOPS.has(ch[k].codePointAt(0)) ? -1 : 0;
  }
  return 0;
}

function sidesVote(ch, a, b) {
  while (a < b && isSpace(ch[a])) a++;
  while (b > a && isSpace(ch[b - 1])) b--;
  return a < b ? edgeVote(ch, a, 1) + edgeVote(ch, b - 1, -1) + stopVote(ch, a, b) : 0;
}

const dotLead = (ch, m0, j) => LEADS.has(ch[j - 1]) && (j - 1 === m0 || isSpace(ch[j - 2]));

const JOINERS = new Set(['\u0648', '\u06cc\u0627']);

function joinerFirst(cells, levels) {
  let word = '';
  for (const k of visualOrder(levels)) {
    const c = cells[k].ch;
    if (isSpace(c)) {
      if (word) break;
      continue;
    }
    word += c;
  }
  return JOINERS.has(word);
}

function roomFor(row, end, cols) {
  const ch = row.ch;
  let a = 0;
  while (a < cols && (ch[a] === '' || isSpace(ch[a]))) a++;
  let b = cols;
  while (b > a && (ch[b - 1] === '' || isSpace(ch[b - 1]))) b--;
  let l = a;
  while (l < b && !isSpace(ch[l])) l++;
  let r = b;
  while (r > l && !isSpace(ch[r - 1])) r--;
  return a < b && end + 1 + Math.max(l - a, b - r) <= cols - 4;
}

function strongEnds(ch, b0, b1) {
  let first = -1;
  let last = -1;
  for (let x = b0; x < b1; x++) {
    if (ch[x] === '') continue;
    const c = bidiClass(ch[x].codePointAt(0));
    const d = c === L ? 0 : c === R || c === AL ? 1 : -1;
    if (d < 0) continue;
    if (first < 0) first = d;
    last = d;
  }
  return [first, last];
}

function cellsOf(ch, at, b0, b1, cols) {
  const cells = [];
  for (let x = b0; x < b1; x++) {
    if (ch[x] === '') continue;
    const w = cpWidth(ch[x].codePointAt(0)) === 2 && x + 1 < cols ? 2 : 1;
    cells.push({ ch: ch[x], at: at[x], w, x });
    if (w === 2) x++;
  }
  return cells;
}

const cpsOf = (cells) => cells.map((c) => c.ch.codePointAt(0));

function leftAligned(cells, levels) {
  let score = 0;
  let lead = 0;
  let trail = 0;
  let text = false;
  const close = () => {
    if (text) score += (lead === 1 && trail > 1 ? 1 : 0) - (trail === 1 && lead > 1 ? 1 : 0);
    lead = 0;
    trail = 0;
    text = false;
  };
  for (const k of visualOrder(levels)) {
    const ch = cells[k].ch;
    if (isColumnRule(ch)) close();
    else if (isSpace(ch)) {
      if (text) trail++;
      else lead++;
    } else {
      text = true;
      trail = 0;
    }
  }
  close();
  return score;
}

function toLogical(ch, at, b0, cells, levels, cols) {
  return inOrder(ch, at, b0, cells, visualOrder(levels), cols);
}

function inOrder(ch, at, b0, cells, order, cols) {
  const nch = ch.slice();
  const nat = at.slice();
  const org = new Int16Array(cols);
  for (let k = 0; k < cols; k++) org[k] = k;
  let x = b0;
  for (const k of order) {
    const c = cells[k];
    nch[x] = c.ch;
    nat[x] = c.at;
    org[x] = c.x;
    if (c.w === 2) { nch[x + 1] = ''; nat[x + 1] = c.at; org[x + 1] = c.x + 1; }
    x += c.w;
  }
  return [nch, nat, org];
}

const sameLook = (p, q) => p.st.fg === q.st.fg && p.st.bg === q.st.bg && !p.st.b === !q.st.b && !p.st.v === !q.st.v;
const sameInk = (p, q) => p.st.fg === q.st.fg && !p.st.b === !q.st.b && !p.st.d === !q.st.d;

function inkRuns(ch, at, x0, x1) {
  const runs = [];
  let run = null;
  for (let x = x0; x < x1; x++) {
    if (ch[x] === '') {
      if (run) run.b = x + 1;
      continue;
    }
    if (isSpace(ch[x])) continue;
    if (!run || !sameInk(run.at, at[x])) runs.push(run = { a: x, b: x, at: at[x], rtl: false });
    run.b = x + 1;
    if (isRtlText(ch[x].codePointAt(0))) run.rtl = true;
  }
  return runs;
}

function hintIn(before, a, b) {
  const h = [];
  for (let x = a; x < b; x++) if (before[x] !== '' && (h.length || !isSpace(before[x]))) h.push(before[x].codePointAt(0));
  while (h.length && isSpace(String.fromCodePoint(h[h.length - 1]))) h.pop();
  return h.length ? h : null;
}

function wordBefore(ch, runs, i) {
  if (i < 1) return '';
  let k = i - 1;
  while (k > 0 && !runs[k - 1].rtl && runs[k - 1].b === runs[k].a) k--;
  return ch.slice(runs[k].a, runs[i - 1].b).join('').split(/\s+/).pop();
}

function blankEnds(cells, lit) {
  const blank = (c) => isSpace(c.ch) && c.x !== lit;
  let left = 0;
  while (left < cells.length && blank(cells[left])) left++;
  let right = 0;
  while (right < cells.length - left && blank(cells[cells.length - 1 - right])) right++;
  return [left, right];
}

function labelBoxes(ch, at, x0, x1) {
  const boxes = [];
  let s = x0;
  for (let x = x0; x + 1 < x1; x++) {
    if (!isSpace(ch[x]) || !isSpace(ch[x + 1])) continue;
    let e = x;
    while (e < x1 && isSpace(ch[e])) e++;
    if (e >= x1) break;
    if (x > s && !sameLook(at[x - 1], at[e])) {
      boxes.push([s, x]);
      s = e;
    }
    x = e - 1;
  }
  if (!boxes.length) return null;
  boxes.push([s, x1]);
  const [a, b] = boxes[0];
  for (let x = a; x < b; x++) if (!isSpace(ch[x]) && !at[x].st.b) return null;
  return ch[a] === ':' || ch[b - 1] === ':' ? boxes : null;
}

function boxOrder(ch, at, boxes, x0, x1, cols) {
  const cells = cellsOf(ch, at, x0, x1, cols);
  const order = [];
  let k = 0;
  for (const [s, e] of boxes) {
    while (k < cells.length && cells[k].x < s) order.push(k++);
    const from = k;
    while (k < cells.length && cells[k].x < e) k++;
    if (k > from && hasRtlText(ch, s, e)) {
      const read = undoLine(cpsOf(cells.slice(from, k)), () => (strongEnds(ch, s, e)[0] === 1 ? 1 : 0));
      for (const m of visualOrder(read.levels)) order.push(from + m);
    } else for (let m = from; m < k; m++) order.push(m);
  }
  while (k < cells.length) order.push(k++);
  return { cells, order };
}

const TIGHT = new Set(['\u060c', '\u061b', '\u061f', '.', ',', ':', ';', '!', '?', ')', ']', '}', '\u00bb', '\u201d', '\u2026']);

function readPart(cells, part, { lit = -1, caret = -1, plain = false, spare = 0, hint = null, past = null, gap = () => 0, fits = () => true, vote = 0, lean = 1, cols }) {
  const cps = cpsOf(cells);
  const c = [0, 1].map((p) => undo(cps, p, hint, null, '', past));
  const order = c.map((r) => visualOrder(r.levels));
  const place = (p, lost) => {
    let x = part.a + lost;
    for (const k of order[p]) {
      if (cells[k].x === lit) return x;
      x += cells[k].w;
    }
    const past = lit - part.b;
    return past < lost ? part.a + lost - 1 - past : p ? -1 : lit;
  };
  const room = part.last && part.prev >= 0 ? [1, 0, 2, 3].filter((n) => part.b + n <= cols) : [0];
  const told = caret >= 0 && lit >= part.a && (lit < part.b || part.last);
  const [left, right] = blankEnds(cells, lit);
  const at = told ? [place(0, 0) === caret, room.filter((n) => place(1, n) === caret)] : plain && caret >= part.b ? [true, left > 0 ? [Math.max(spare, caret + 1 - part.b)] : []] : null;
  const after = part.prev >= 0;
  const odd = [
    (after !== left > 0 ? 1 : 0) + (part.last || right > 0 ? 0 : 1),
    part.last ? (after && left > 0 ? 1 : 0) : (after !== right > 0 ? 1 : 0) + (left > 0 ? 0 : 1),
  ];
  const reads = order.map((list) => list.map((k) => cells[k]));
  const wraps = reads.map((read) => fits(firstWord(read)));
  const [a, b] = c;
  let p;
  if (a.ok !== b.ok) p = b.ok ? 1 : 0;
  else if (at && at[0] !== at[1].length > 0) p = at[0] ? 0 : 1;
  else if (a.known !== b.known) p = a.known > b.known ? 0 : 1;
  else if (odd[0] !== odd[1]) p = odd[0] < odd[1] ? 0 : 1;
  else if (a.full !== b.full) p = a.full > b.full ? 0 : 1;
  else if (wraps[0] !== wraps[1]) p = wraps[0] ? 0 : 1;
  else if (a.pen !== b.pen) p = a.pen < b.pen ? 0 : 1;
  else if (vote) p = vote > 0 ? 1 : 0;
  else p = lean;
  const lost = p === 0 ? 0 : at && at[1].length ? at[1][0] : room.length > 1 ? gap(reads[p]) : spare;
  return { read: reads[p], lost: Math.min(lost, cols - part.b) };
}

function firstWord(cells) {
  const from = cells.findIndex((c) => !isSpace(c.ch));
  if (from < 0) return [];
  let to = from;
  while (to < cells.length && !isSpace(cells[to].ch)) to++;
  return cells.slice(from, to);
}

function titleSource(ch, at, cols) {
  const cells = cellsOf(ch, at, 0, cols, cols);
  const cps = cpsOf(cells);
  const [a, b] = [undo(cps, 0), undo(cps, 1)];
  const [from, to] = titleIn(ch, cols);
  const turned = a.ok !== b.ok ? b.ok : from < cols - to;
  const [nch, nat, org] = toLogical(ch, at, 0, cells, (turned ? b : a).levels, cols);
  return { ch: nch, at: nat, org };
}

const isSign = (ch) => ch === '+' || ch === '-';

function gutterEnd(ch, at, cols) {
  let x = 0;
  while (x < cols && isSpace(ch[x])) x++;
  if (x >= cols) return -1;
  const { st } = at[x];
  if (st.bg && isSign(ch[x]) && x > 0) return x + 1;
  let d = x;
  while (d < cols && d - x < 7 && ch[d] !== '' && isDigit(ch[d].codePointAt(0))) d++;
  if (d === x || d >= cols || !isSpace(ch[d])) return -1;
  if (st.bg) return isSign(ch[d + 1]) && sameInk(at[d + 1], at[x]) ? d + 2 : -1;
  return st.d ? d : -1;
}

function argsAt(ch, at, cols) {
  const [m0, , b0] = leadOf(ch, at, 0, cols, true);
  if (b0 > m0 ? !BULLETS.has(ch[m0]) : m0 !== 2) return -1;
  let x = b0;
  while (x < cols && at[x].st.b && ch[x] >= '!' && ch[x] <= '~') x++;
  if (x === b0 || x >= cols || at[x].st.b) return -1;
  return ch[x] === ')' || (ch[x] === '(' && strongEnds(ch, x, cols)[0] === 0) ? x : -1;
}

function textSource(ch, at, cols) {
  const gutter = gutterEnd(ch, at, cols);
  let from = gutter > 0 ? gutter : argsAt(ch, at, cols);
  if (from < 0) return null;
  const padded = gutter > 0 && Boolean(at[gutter - 1].st.bg);
  let end = cols;
  while (end > 0 && isSpace(ch[end - 1]) && !(padded && at[end - 1].st.bg)) end--;
  let text = from;
  while (text < end && isSpace(ch[text])) text++;
  if (text >= end || (gutter > 0 && sameInk(at[text], at[gutter - 1])) || !hasRtlText(ch, text, end)) return null;
  if (!padded) from = text;
  const cells = cellsOf(ch, at, from, end, cols);
  const read = undoLine(cpsOf(cells), () => (gutter < 0 ? ch[from] === ')' : padded && text > from) ? 1 : 0);
  const [nch, nat, org] = toLogical(ch, at, from, cells, read.levels, cols);
  return { ch: nch, at: nat, org };
}

function turnedAt(cells, { levels, turns }) {
  const at = new Set();
  if (!turns.length) return at;
  let x = cells[0].x;
  for (const k of visualOrder(levels)) {
    if (turns.includes(k)) at.add(x);
    x += cells[k].w;
  }
  return at;
}

function brokenAfter(units, mend) {
  let text = '';
  const of = [];
  for (let k = 0; k < units.length; k++) {
    text += units[k].text;
    while (of.length < text.length) of.push(k);
  }
  return new Set(mend(text).map((i) => of[i]));
}

function layoutSegment(row, a, b, whole, dch, dat, maps, cursorX, above, below, cols, visual = false, markCells = false, src = null, epoch = -2, inner = false, ctx = 0, tight = false, keep = -1, para = null, mend = null, extra = null, slid = -1) {
  const { cmap, vmap, lmap, lch } = maps;
  const look = whole ? extra : null;
  let ch = src ? src.ch : row.ch;
  let at = src ? src.at : row.at;
  let org = src ? src.org : null;
  let turned = (src && src.turned) || null;
  let fixed = false;
  let level = -1;
  const base = (x) => (ch[x] === '' ? 0x20 : ch[x].codePointAt(0));
  const lit = highlightOf(ch, at, a, b);
  let [m0, j, b0] = leadOf(ch, at, a, b, false, lit, look && look.quote);
  let b1 = b;
  while (b1 > b0 && blankCell(ch[b1 - 1], at[b1 - 1])) b1--;
  const e1 = b1;
  if (visual && !src) {
    const [v0, vj, vb] = leadOf(ch, at, a, b, true);
    let v1 = b;
    while (v1 > vb && isSpace(ch[v1 - 1])) v1--;
    let x0 = vb;
    let near = false;
    const up = whole && above && above.shown && above.x0 >= 0 && vb >= above.x0 ? above.x0 : -1;
    if (whole && vb > v0) x0 = vj + (ch[vj - 1] === '\u23bf' ? 2 : 1);
    else if (whole && keep >= 0 && keep < vb && row.vb === vb) x0 = keep;
    else if (up >= 0 && up < vb) x0 = up;
    else if (whole && vb > 0 && ((para && para.low === vb - 1) || slid === vb - 1)) x0 = vb - 1;
    else if (up >= 0) x0 = up;
    else if (whole && vb > 0 && below && (startsAt(below, cols) === vb - 1 || markAt(below, cols) === vb - 1)) { x0 = vb - 1; near = true; }
    else if (inner && v0 > a + 1 && isSpace(ch[a])) x0 = a + 1;
    let extra = vb > x0;
    const [first, last] = strongEnds(ch, vb, v1);
    let open = false;
    const boxes = whole && vb === v0 && first >= 0 ? labelBoxes(ch, at, vb, v1) : null;
    if (boxes) {
      const { cells, order } = boxOrder(ch, at, boxes, vb, v1, cols);
      [ch, at, org] = inOrder(ch, at, cells[0].x, cells, order, cols);
      [m0, j, b0] = leadOf(ch, at, a, b, false, lit);
      b1 = b;
      while (b1 > b0 && blankCell(ch[b1 - 1], at[b1 - 1])) b1--;
    } else if (first >= 0 && (!ctx || hasRtlText(ch, vb, v1))) {
      let cells = cellsOf(ch, at, extra ? x0 : vb, v1, cols);
      const prev = row.seen === epoch ? row.prior : row.shown ? row.lch : null;
      const before = prev && prev.length === cols ? prev : null;
      const hintAt = (start) => {
        if (!before) return null;
        const lead = [];
        if (!whole) for (let x = a; x < start; x++) if (ch[x] !== '' && !isSpace(ch[x])) lead.push(ch[x]);
        const h = [];
        for (let x = whole ? start : a; x < b; x++) if (before[x] !== '' && (h.length || !isSpace(before[x]))) h.push(before[x]);
        let k = 0;
        for (const c of lead) {
          while (k < h.length && isSpace(h[k])) k++;
          if (h[k] !== c) return null;
          k++;
        }
        while (k > 0 && k < h.length && isSpace(h[k])) k++;
        let e = h.length;
        while (e > k && isSpace(h[e - 1])) e--;
        return k < e ? h.slice(k, e).map((c) => c.codePointAt(0)) : null;
      };
      const hint = hintAt(cells[0].x);
      let pick = undoLine(cpsOf(cells), (c) => {
        if (before) {
          const agree = (levels) => {
            let x = cells[0].x;
            let n = 0;
            for (const k of visualOrder(levels)) {
              if (whole) {
                if (before[x] !== cells[k].ch) break;
                x += cells[k].w;
              } else {
                if (n === 0 && isSpace(cells[k].ch)) continue;
                if (!hint || n >= hint.length || hint[n] !== cells[k].ch.codePointAt(0)) break;
              }
              n++;
            }
            return n;
          };
          const p0 = agree(c[0].levels);
          const p1 = agree(c[1].levels);
          if (p0 !== p1 && Math.max(p0, p1) > 2) return p0 > p1 ? 0 : 1;
        }
        if (whole && echoed(ch, v0) && opensCommand(cells, c[0].levels, cursorX < 0)) return 0;
        if (first === 0 && last === 1 && wrapped(para, vb, v1, whole ? cols : 0)) return 0;
        if (first === 0 && vb > v0 && dotLead(ch, v0, vj)) return 0;
        if (first === 0 && last === 1 && vb > v0 && joinerFirst(cells, c[1].levels)) return 0;
        if (whole && above && above.shown && above.soft && first === 0 && last === 1) return 1;
        if (labelEnd(ch, at, vb, v1, true) > 0) return 0;
        if (first !== 0 || last !== 1 || extra) return first === 1 || last === 1 ? 1 : 0;
        open = true;
        const vote = edgeVote(ch, vb, 1) + edgeVote(ch, v1 - 1, -1) + stopVote(ch, vb, v1);
        if (vote) return vote > 0 ? 1 : 0;
        if (para && para.edited) return 1;
        if (!whole) return para && para.last === vb && para.low >= vb && wraps(para, v1) && !opensLtr(para) ? 0 : 1;
        return below && continues(below, x0, cols) && !roomFor(below, v1, cols) ? 0 : 1;
      }, hint);
      if (before && vb > v0 && !pick.full) {
        let s = vj;
        while (s > v0 && !isSpace(ch[s - 1])) s--;
        while (s > v0 + 1 && isSpace(ch[s - 1]) && isSpace(ch[s - 2])) s--;
        const alt = cellsOf(ch, at, s, v1, cols);
        const was = hintAt(s);
        const other = was && was.some(isRtlText) ? undoLine(cpsOf(alt), () => (first === 1 || last === 1 ? 1 : 0), was) : pick;
        if (other.full) {
          cells = alt;
          pick = other;
          x0 = s;
          extra = false;
        }
      }
      if (TRUTH && vb > v0) {
        let s = vj;
        while (s > v0 && !isSpace(ch[s - 1])) s--;
        while (s > v0 + 1 && isSpace(ch[s - 1]) && isSpace(ch[s - 2])) s--;
        const lead = cpsOf(cellsOf(ch, at, s, vb, cols));
        const reading = visualOrder(pick.levels).map((k) => cells[k].ch.codePointAt(0));
        const mine = TRUTH.knows(String.fromCodePoint(...lead, ...reading)) || 0;
        if (mine < 2) {
          const alt = cellsOf(ch, at, s, v1, cols);
          const other = undoLine(cpsOf(alt), () => (first === 1 || last === 1 ? 1 : 0));
          if (other.known > mine) {
            cells = alt;
            pick = other;
            x0 = s;
            extra = false;
          }
        }
      }
      level = pick.level;
      fixed = !pick.sure;
      let read = pick;
      if (level === 0 && extra) {
        cells = cellsOf(ch, at, vb, v1, cols);
        read = undo(cpsOf(cells), 0, hintAt(vb));
      }
      turned = turnedAt(cells, read);
      [ch, at, org] = toLogical(ch, at, cells[0].x, cells, read.levels, cols);
      [m0, j, b0] = leadOf(ch, at, a, b, false, lit);
      b1 = b;
      while (b1 > b0 && blankCell(ch[b1 - 1], at[b1 - 1])) b1--;
    }
    if (whole) { row.x0 = x0; row.vb = vb; row.dep = open || near; row.soft = level === 1 && extra; }
  }
  for (let x = a; x < b; x++) lch[x] = ch[x];
  if (cursorX > b1 && cursorX < b) b1 = cursorX;
  if (b1 <= b0) return;

  let rtl = false;
  const probe = [];
  for (let x = b0; x < b1; x++) {
    if (ch[x] === '') continue;
    const cp = base(x);
    if (!rtl && isRtlText(cp)) rtl = true;
    for (const c of ch[x]) probe.push(c.codePointAt(0));
  }
  if (!rtl && !ctx) return;
  let pl = paragraphLevel(probe);
  if (fixed && level >= 0) pl = level;
  const text = pl === 0 && !fixed ? labelEnd(ch, at, b0, b1) : -1;
  if (text > 0) {
    const rest = [];
    for (let x = text; x < b1; x++) if (ch[x] !== '') for (const c of ch[x]) rest.push(c.codePointAt(0));
    if (paragraphLevel(rest) === 1) pl = 1;
  }
  let [told, said] = whole ? commandAt(ch, m0, b1) : [-1, -1];
  if (look && look.told && told < 0) {
    said = commandEnd(ch, m0, b1);
    if (said > 0) told = m0;
  }
  if (pl === 0 && !fixed && said > 0 && readsRtl(ch.slice(said, b1))) pl = 1;
  if (pl === 0 && !fixed && above && above.dir === 1 && (!whole || (above.shown && above.b0 === b0))) pl = 1;
  if (pl === 0 && !fixed && leansRtl(probe)) pl = 1;
  if (pl === 0 && !fixed && ctx) pl = 1;
  if (look && look.name >= 0) pl = 0;
  if (whole) { row.dir = pl; row.b0 = b0; }
  else maps.segs.push({ a, b, dir: pl });

  const from = pl === 1 ? (whole ? a : m0) : b0;
  const units = [];
  for (let x = from; x < b1; x++) {
    if (ch[x] === '') continue;
    const w = cpWidth(base(x)) === 2 && x + 1 < cols ? 2 : 1;
    units.push({ x, w, text: ch[x], cp: base(x), at: at[x] });
    if (w === 2) x++;
  }

  const broken = mend && rtl ? brokenAfter(units, mend) : null;
  if (broken && broken.size) for (const k of broken) (maps.halves ??= new Set()).add(units[k].x);
  const cps = [];
  const at0 = [];
  const bidiCps = [];
  const bidiAt = [];
  const marked = pl === 1 && b0 > m0 ? j : -1;
  if (pl === 0) told = said = -1;
  const gaps = look ? gapsIn(ch, b0, b1, look.gap) : null;
  const name = look && look.name >= 0 && readsRtl(ch.slice(look.name, b1)) ? look.name : -1;
  for (const u of units) {
    at0.push(cps.length);
    if (u.x === name) bidiCps.push(0x2067);
    if (u.x === marked || (turned && turned.has(u.x))) bidiCps.push(0x200f);
    if (u.x === told) bidiCps.push(0x2066);
    else if (said > 0 && u.x === said) bidiCps.push(0x2069);
    bidiAt.push(bidiCps.length);
    let first = true;
    for (const c of u.text) {
      const cp = c.codePointAt(0);
      cps.push(cp);
      if (first || BIDI_FORMAT(cp)) bidiCps.push(gaps && gaps.has(u.x) ? 0x09 : cp);
      first = false;
    }
    if (broken && broken.has(at0.length - 1)) cps.push(0x200c);
  }
  const shaped = shapeCps(cps);
  const bidiLevels = resolveLevels(bidiCps, pl);
  const levels = new Uint8Array(units.length);
  for (let k = 0; k < units.length; k++) levels[k] = bidiLevels[bidiAt[k]];
  const glyph = new Array(units.length).fill(null);
  for (let k = 0; k < units.length; k++) {
    const s = shaped[at0[k]];
    const end = k + 1 < units.length ? at0[k + 1] : cps.length;
    let tail = '';
    for (let m = at0[k] + 1; m < end; m++) {
      if (!isFormatChar(cps[m]) && shaped[m] >= 0) tail += String.fromCodePoint(shaped[m]);
    }
    if (s < 0) {
      if (k > 0 && glyph[k - 1] !== null) glyph[k - 1] += tail;
      continue;
    }
    if (isFormatChar(s) || cpWidth(s) === 0) continue;
    if (s === 0xfffd && k > 0 && k + 1 < units.length && isArabic(units[k - 1].cp) && isArabic(units[k + 1].cp)) { glyph[k] = ' '; continue; }
    glyph[k] = String.fromCodePoint(look && look.turn && pl === 1 && units[k].x === m0 ? BACK : levels[k] & 1 ? mirrorOf(s) : s) + tail;
  }

  let width = 0;
  let marks = 0;
  for (let k = 0; k < units.length; k++) {
    if (glyph[k] === null) continue;
    width += units[k].w;
    if (markCells) marks += [...glyph[k]].length - 1;
  }
  const limit = whole ? (b < cols && m0 === a ? b - 1 : cols - 1) : b - (tight ? 1 : 2);
  if (pl === 1 && marks && limit - width - marks + 1 < from) {
    for (let k = 0; k < units.length; k++) if (glyph[k] !== null) glyph[k] = [...glyph[k]][0];
    marks = 0;
  }
  const start = pl === 1 ? Math.max(from, limit - width - marks + 1) : from;
  const fill = bceOf(b1 < b ? at[b1] : at[from]);

  for (let x = from; x < Math.max(b1, e1); x++) { dch[x] = ' '; dat[x] = fill; }
  const vis = new Int16Array(units.length).fill(-1);
  let col = start;
  for (const k of visualOrder(levels)) {
    if (glyph[k] === null) continue;
    const u = units[k];
    if (col + u.w > cols) break;
    dch[col] = glyph[k];
    dat[col] = u.at;
    if (u.w === 2) { dch[col + 1] = ''; dat[col + 1] = u.at; }
    vis[k] = col;
    col += u.w;
  }

  let lo = cols;
  let hi = -1;
  for (let k = 0; k < units.length; k++) {
    if (vis[k] < 0) continue;
    const p = org ? org[units[k].x] : units[k].x;
    for (let w = 0; w < units[k].w; w++) {
      vmap[vis[k] + w] = p + w;
      lmap[vis[k] + w] = units[k].x + w;
    }
    lo = Math.min(lo, vis[k]);
    hi = Math.max(hi, vis[k] + units[k].w - 1);
  }
  if (hi >= 0) {
    for (let x = from; x < b; x++) {
      if (x < lo) {
        vmap[x] = pl === 1 && !org ? Math.min(b1, cols - 1) : vmap[lo];
        if (pl === 1) lmap[x] = cols;
      } else if (x > hi && pl === 1) {
        vmap[x] = vmap[hi];
        lmap[x] = -1;
      }
    }
  }

  let k = 0;
  for (let x = from; x <= b1; x++) {
    while (k < units.length && units[k].x < x) k++;
    let c;
    let u = k - 1;
    while (u >= 0 && vis[u] < 0) u--;
    if (u < 0) {
      c = pl === 1 ? start + width : start;
    } else {
      c = levels[u] & 1 ? vis[u] - 1 : vis[u] + units[u].w;
    }
    cmap[x] = Math.max(0, Math.min(cols - 1, c));
  }

  if (cursorX >= from && cursorX < b1) {
    let kc = 0;
    while (kc < units.length && units[kc].x < cursorX) kc++;
    const u = units[kc];
    const t = cmap[cursorX];
    if (u && u.x === cursorX && vis[kc] >= 0 && vis[kc] !== t && t >= a && t < b && drawnCursor(u.text, u.at)) {
      const s = dat[vis[kc]];
      dat[vis[kc]] = dat[t];
      dat[t] = s;
    }
  }
}

function emitCells(ch, at, cols, ltrMarks = false) {
  let end = cols;
  while (end > 0 && blankCell(ch[end - 1], at[end - 1]) && at[end - 1] === DEFAULT_ATTR) end--;
  let s = '';
  let cur = null;
  let link = null;
  for (let x = 0; x < end; x++) {
    let c = ch[x];
    if (c === '') continue;
    let a = at[x];
    if (a.st.i && isArabic(c.codePointAt(0))) a = uprightOf(a);
    if (a !== cur) {
      if (a.link !== link) {
        if (link) s += '\x1b]8;;\x1b\\';
        link = a.link;
        if (link) s += `\x1b]8;${link}\x1b\\`;
      }
      if (!cur || a.seq !== cur.seq) s += '\x1b[0m' + a.seq;
      cur = a;
    }
    const cw = cpWidth(c.codePointAt(0));
    if (cw === 0 || (cw === 2 && x === cols - 1)) c = ' ';
    s += c;
    if (ltrMarks && needsLtrMark(c.codePointAt(0))) s += '\u200e';
    if (x + 2 < cols && ch[x + 1] === '') s += `\x1b[${x + 3}G`;
  }
  if (link) s += '\x1b]8;;\x1b\\';
  s += '\x1b[0m';
  if (end < cols) s += '\x1b[K';
  return [s, end];
}

function csiEnd(s, i, from) {
  const n = s.length;
  for (let j = from; j < n; j++) {
    const c = s.charCodeAt(j);
    if (c >= 0x40 && c <= 0x7e) return j + 1;
    if (c < 0x20 || c > 0x7e) return j;
  }
  return -1;
}

function seqEnd(s, i) {
  const n = s.length;
  if (i + 1 >= n) return -1;
  const c1 = s[i + 1];
  if (c1 === '[') return csiEnd(s, i, i + 2);
  if (c1 < ' ') return i + 1;
  if ('()*+-./#% '.includes(c1)) return i + 3 <= n ? i + 3 : -1;
  return i + 2;
}
