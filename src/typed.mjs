import { signature, shape, breaks, placeHalves } from './transcript.mjs';

const KEEP = 8000;
const SHORTEST = 8;
const PASTE_ON = '\x1b[200~';
const PASTE_OFF = '\x1b[201~';

function tailOf(s, mark) {
  for (let n = Math.min(mark.length - 1, s.length); n > 0; n--) if (mark.startsWith(s.slice(s.length - n))) return n;
  return 0;
}

function sequenceEnd(s, i) {
  if (i + 1 >= s.length) return -1;
  const next = s[i + 1];
  if (next === '[') {
    let k = i + 2;
    if (s[k] === 'M') return k + 4 <= s.length ? k + 4 : -1;
    while (k < s.length && s.charCodeAt(k) >= 0x20 && s.charCodeAt(k) <= 0x3f) k++;
    return k < s.length ? k + 1 : -1;
  }
  if (next === 'O') return i + 3 <= s.length ? i + 3 : -1;
  return i + 2;
}

export class Typed {
  constructor() {
    this.text = '';
    this.rest = '';
    this.pasting = false;
    this.decoder = new TextDecoder('utf-8');
    this.version = 0;
    this.spare = false;
    this._changed();
  }

  _changed() {
    this.version++;
    this.sig = null;
    this.form = null;
    this.lines = null;
    this.mask = null;
    this.bare = null;
  }

  get plain() {
    this.bare ??= this.text.replace(/[\p{M}\u200c-\u200f]/gu, '').replace(/\s+/g, ' ');
    return this.bare;
  }

  feed(buf) {
    const s = this.rest + this.decoder.decode(buf, { stream: true });
    this.rest = '';
    let spare = this.spare;
    this.spare = false;
    let i = 0;
    while (i < s.length) {
      if (this.pasting) {
        const end = s.indexOf(PASTE_OFF, i);
        if (end < 0) {
          const keep = tailOf(s, PASTE_OFF);
          this._add(s.slice(i, s.length - keep).replace(/\r\n?/g, '\n'));
          this.rest = s.slice(s.length - keep);
          return;
        }
        this._add(s.slice(i, end).replace(/\r\n?/g, '\n'));
        this.pasting = false;
        i = end + PASTE_OFF.length;
        continue;
      }
      const c = s[i];
      if (c === '\x1b') {
        if (s.startsWith(PASTE_ON, i)) {
          this.pasting = true;
          i += PASTE_ON.length;
          continue;
        }
        const end = sequenceEnd(s, i);
        if (end < 0) {
          this.rest = s.slice(i);
          return;
        }
        i = end;
        continue;
      }
      if (c === '\x7f' || c === '\b') {
        if (spare) spare = false;
        else this._erase(/[\s\S]$/u);
      } else if (c === '\x17') this._erase(/\S*\s*$/u);
      else if (c === '\x15') this._erase(/[^\n]*$/u);
      else if (c === '\r' || c === '\n') this._add('\n');
      else if (c >= ' ') {
        let k = i + 1;
        while (k < s.length && s[k] >= ' ' && s[k] !== '\x7f' && s[k] !== '\x1b') k++;
        this._add(s.slice(i, k));
        i = k;
        continue;
      }
      i++;
    }
  }

  cut(text) {
    this.spare = true;
    const want = text.replace(/\u200c/g, '');
    if (!want) return;
    let flat = '';
    const at = [];
    for (let i = 0; i < this.text.length; i++) {
      if (this.text[i] === '\u200c') continue;
      flat += this.text[i];
      at.push(i);
    }
    const k = flat.lastIndexOf(want);
    if (k < 0) return;
    this.text = this.text.slice(0, at[k]) + this.text.slice(at[k + want.length - 1] + 1);
    this._changed();
  }

  _add(t) {
    if (!t) return;
    this.text += t;
    if (this.text.length > KEEP) this.text = this.text.slice(this.text.length - KEEP);
    this._changed();
  }

  _erase(rx) {
    const next = this.text.replace(rx, '');
    if (next === this.text) return;
    this.text = next;
    this._changed();
  }

  halves(text) {
    if (!this.text.includes('\u200c')) return null;
    const s = signature(text);
    this.sig ??= signature(this.text);
    this.mask ??= breaks(this.text);
    const at = s ? this.sig.lastIndexOf(s) : -1;
    return placeHalves(text, s, at < 0 ? null : this.mask.slice(at, at + s.length));
  }

  knows(text) {
    if (!this.text) return 0;
    const s = signature(text);
    if (s.length < SHORTEST) {
      this.lines ??= new Set(this.text.split('\n').map(shape));
      return this.lines.has(shape(text)) ? 2 : null;
    }
    this.sig ??= signature(this.text);
    if (!this.sig.includes(s)) return 0;
    this.form ??= shape(this.text);
    return this.form.includes(shape(text)) ? 2 : 1;
  }
}
