import { logicalText } from './relay.mjs';
import { IDLE, shortcut } from './keys.mjs';

export const COPY = '\x1b]52;';
const MOUSE = /\x1b\[<\d+;\d+;\d+[Mm]/g;
const POINTER = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
const PARTIAL = /\x1b(?:\[[\d:;<=>?]*|O|\[M[\s\S]{0,2})?$/;
const DOUBLE_CLICK = 500;
const ERASE = /^(?:\x7f|\x08|\x1b\[3~)/;
const ERASES = /^(?:\x7f|\x08|\x1b\[3(?:;1(?::1)?)?~|\x1b\[127(?:;2(?::1)?)?u)/;
const COPIES = /^(?:\x03|\x1b\[(?:99|\d+:\d*:99);5(?::1)?u)/;
const RELEASED = /^[\s\S]*\x1b\[<\d+;\d+;\d+m/;
const PASTE_ON = '\x1b[200~';
const PASTE_OFF = '\x1b[201~';
const CHORD = /[\x01-\x1a]|\x1b\[[\d:]+;[\d:]+(?:;[\d:]*)?u/g;
const CONTROLS = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const SETTLE = 120;

export function asPaste(text, bracketed) {
  const lines = text.replace(/\r?\n/g, '\r').replace(/\x1b/g, '\u241b').replace(CONTROLS, '');
  return bracketed ? `${PASTE_ON}${lines}${PASTE_OFF}` : lines;
}

export function inputPath({ relay, visual = false, wheel = null, send, show, copy, fix = null, clipboard = null, picture = '', blanks = false, clock = Date.now, wait = 25 }) {
  let selecting = false;
  let press = null;
  let dragging = false;
  let clicked = null;
  let handed = null;
  let pending = '';
  let waiting = null;
  let late = null;
  let before = '';

  const marked = () => {
    const r = relay();
    return Boolean(r && r.sel);
  };
  const mark = (from, to, logical) => {
    const r = relay();
    if (r) show(() => { r.select(from, to, logical); return r.tick(); });
  };
  const take = () => {
    const r = relay();
    const text = r ? r.selectedText() : '';
    if (text) copy(text);
  };

  const pointer = (s) => {
    if (!s.includes('\x1b[<') && !marked()) return [[s, true]];
    const parts = [];
    let out = '';
    let last = 0;
    const typed = (text) => {
      const key = text.replace(IDLE, '');
      if (!key || dragging || !marked()) {
        out += text;
        return;
      }
      const name = shortcut(key);
      if (name === 'ctrl+c') {
        take();
        mark(null);
        return;
      }
      if (name !== 'escape' && name !== 'ctrl+x') {
        const r = relay();
        const lead = ERASE.test(key) || name === 'ctrl+h' ? r.handoff() : '';
        if (lead) {
          handed = { text: r.selectedText(), until: clock() + 1500 };
          parts.push([out, true], [lead, false]);
          out = '';
        }
        mark(null);
      }
      out += text;
    };
    for (const m of s.matchAll(POINTER)) {
      typed(s.slice(last, m.index));
      last = m.index + m[0].length;
      const b = Number(m[1]);
      const at = [Number(m[3]) - 1, Number(m[2]) - 1];
      const left = (b & 3) === 0 && !(b & 64);
      if (left && m[4] === 'M' && !(b & 32)) {
        if (marked()) mark(null);
        const now = clock();
        const again = clicked && now - clicked.time <= DOUBLE_CLICK && clicked.at[0] === at[0] && Math.abs(clicked.at[1] - at[1]) <= 1;
        press = { seq: m[0], at, time: now, count: again ? clicked.count + 1 : 1 };
        dragging = false;
      } else if (left && m[4] === 'M' && press) {
        dragging = true;
        clicked = null;
        mark(press.at, at);
      } else if (left && m[4] === 'm' && press) {
        if (dragging) {
          mark(press.at, at);
          take();
        } else {
          const r = relay();
          let span = null;
          if (r) try { span = r.pick(press.at, press.count); } catch { }
          if (span) {
            mark(span[0], span[1], true);
            take();
          } else {
            out += press.seq + m[0];
          }
          clicked = { at: press.at, time: press.time, count: press.count };
        }
        press = null;
        dragging = false;
      } else {
        if ((!(b & 32) || (b & 64)) && !dragging && marked()) mark(null);
        out += m[0];
      }
    }
    typed(s.slice(last));
    parts.push([out, true]);
    return parts;
  };

  let picked = null;
  const point = (b, at, end) => {
    if ((b & 67) !== 0) return;
    const now = clock();
    if (end === 'M' && !(b & 32)) {
      const word = [at[0], ...relay().word(at)].join();
      const again = clicked && now - clicked.time <= DOUBLE_CLICK && clicked.word === word;
      clicked = { word, time: now, count: again ? (clicked.count % 3) + 1 : 1 };
      picked = { from: at, to: at, clicks: clicked.count, moved: false, held: true };
    } else if (picked && picked.held) {
      picked.to = at;
      if (end === 'M') picked.moved = true;
      else picked.held = false;
      if (picked.moved) clicked = null;
    }
    if (picked) picked.time = now;
  };

  const unsettled = (text) => {
    if (!picked || picked.held || !(picked.moved || picked.clicks > 1)) return 0;
    const key = text.replace(IDLE, '');
    return ERASES.test(key) || COPIES.test(key) ? picked.time + SETTLE - clock() : 0;
  };

  const typedOver = (text) => {
    const key = text.replace(IDLE, '');
    if (!key || !picked) return text;
    const { moved, clicks } = picked;
    const r = relay();
    const [, does] = [[ERASES, (p) => r.erased(p)], [COPIES, (p) => r.unselected(p)]].find(([keys]) => keys.test(key)) || [];
    const instead = does && (moved || clicks > 1) ? does(picked) : '';
    picked = null;
    return instead ? instead + key.replace(ERASES.test(key) ? ERASES : COPIES, '') : text;
  };

  const picks = (buf) => {
    const s = buf.toString('latin1');
    if (!picked && !s.includes('\x1b[<')) return buf;
    let out = '';
    let last = 0;
    for (const m of s.matchAll(POINTER)) {
      const [event, b, x, y, end] = m;
      const at = [Number(y) - 1, Number(x) - 1];
      out += typedOver(s.slice(last, m.index));
      last = m.index + event.length;
      const ends = picked && picked.held && end === 'm';
      point(Number(b), at, end);
      out += ends && !picked.moved ? `\x1b[<${b};${relay().released(at, picked.clicks) + 1};${y}m` : event;
    }
    out += typedOver(s.slice(last));
    return out === s ? buf : Buffer.from(out, 'latin1');
  };

  const input = (buf) => {
    let parts = [[buf.toString('latin1'), true]];
    if (visual) {
      try { parts = pointer(parts[0][0]); } catch { }
      const s = parts.filter((p) => p[1]).map((p) => p[0]).join('');
      if (/\x1b\[<\d+;\d+;\d+m/.test(s)) selecting = true;
      else if (s.replace(MOUSE, '').replace(/\x03/g, '')) selecting = false;
    }
    const r = relay();
    const out = [];
    for (const [text, map] of parts) {
      if (!text) continue;
      let b = Buffer.from(text, 'latin1');
      if (map && r) try { b = r.input(b); } catch { }
      out.push(b);
    }
    const all = Buffer.concat(out);
    if (r && r.pi) try { return picks(all); } catch { return all; }
    if (!wheel || !r) return all;
    try { return wheel.input(all, () => !r.panelShown()); } catch { return all; }
  };

  const hold = (rest, ms) => {
    pending = rest;
    waiting = setTimeout(() => {
      pending = '';
      if (rest) send(input(Buffer.from(rest, 'latin1')));
    }, ms);
  };

  const paste = (key) => {
    late = [];
    clipboard((found) => {
      const r = relay();
      const out = found && found.text ? asPaste(found.text, !r || r.pastes) : found && found.image && picture ? picture : key;
      if (out) send(input(Buffer.from(out, 'utf8')));
      const rest = late;
      late = null;
      for (const b of rest) feed(b);
    });
  };

  const pasted = (s) => {
    const r = relay();
    if (s.includes(PASTE_ON) || (r && r.keys.pasting)) {
      before = (before + s).slice(-PASTE_ON.length - PASTE_OFF.length);
      if (!blanks || before !== PASTE_ON + PASTE_OFF) return false;
      before = '';
      send(input(Buffer.from(s, 'latin1')));
      paste('');
      return true;
    }
    before = '';
    for (const m of s.matchAll(CHORD)) {
      if (shortcut(m[0]) !== 'ctrl+v' || s[m.index - 1] === '\x1b') continue;
      if (m.index) send(input(Buffer.from(s.slice(0, m.index), 'latin1')));
      paste(m[0]);
      const rest = s.slice(m.index + m[0].length);
      if (rest) feed(Buffer.from(rest, 'latin1'));
      return true;
    }
    return false;
  };

  const feed = (buf) => {
    if (late) {
      late.push(buf);
      return;
    }
    clearTimeout(waiting);
    let s = pending + buf.toString('latin1');
    pending = '';
    const r = relay();
    if (r && r.pi) {
      const done = RELEASED.exec(s);
      if (done && done[0].length < s.length) {
        send(input(Buffer.from(done[0], 'latin1')));
        s = s.slice(done[0].length);
      }
      const rest = unsettled(s);
      if (rest > 0) return hold(s, rest);
    }
    const cut = PARTIAL.exec(s);
    if (cut) {
      s = s.slice(0, cut.index);
      hold(cut[0], wait);
    }
    if (s && !(clipboard && pasted(s))) send(input(Buffer.from(s, 'latin1')));
  };

  const copied = (seq) => {
    const m = /^\x1b\]52;([^;]*);([A-Za-z0-9+/=]+)$/.exec(seq);
    if (!m) return seq;
    const from = Buffer.from(m[2], 'base64').toString('utf8');
    if (handed) {
      const { text, until } = handed;
      handed = null;
      if (text && clock() <= until) {
        if (fix && text !== from) fix(from, text);
        return `${COPY}${m[1]};${Buffer.from(text, 'utf8').toString('base64')}`;
      }
    }
    if (!selecting) return seq;
    const r = relay();
    const to = r ? r.spaced(logicalText(from)) : logicalText(from);
    if (to === from) return seq;
    if (fix) fix(from, to);
    return `${COPY}${m[1]};${Buffer.from(to, 'utf8').toString('base64')}`;
  };

  return { feed, input, copied, stop: () => clearTimeout(waiting) };
}
