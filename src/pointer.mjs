import { logicalText } from './relay.mjs';

export const COPY = '\x1b]52;';
const MOUSE = /\x1b\[<\d+;\d+;\d+[Mm]/g;
const POINTER = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
const PARTIAL = /\x1b(?:\[[\d;<=>?]*|O|\[M[\s\S]{0,2})?$/;
const DOUBLE_CLICK = 500;
const ERASE = /^(?:\x7f|\x08|\x1b\[3~)/;

export function inputPath({ relay, visual = false, wheel = null, send, show, copy, fix = null, clock = Date.now, wait = 25 }) {
  let selecting = false;
  let press = null;
  let dragging = false;
  let clicked = null;
  let handed = null;
  let pending = '';
  let waiting = null;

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
      const key = text.replace(/\x1b\[[IO]/g, '');
      if (!key || dragging || !marked()) {
        out += text;
        return;
      }
      if (key === '\x03') {
        mark(null);
        return;
      }
      if (key !== '\x1b' && key !== '\x18') {
        const r = relay();
        const lead = ERASE.test(key) ? r.handoff() : '';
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
    if (!wheel || !r) return all;
    try { return wheel.input(all, () => !r.panelShown()); } catch { return all; }
  };

  const feed = (buf) => {
    clearTimeout(waiting);
    let s = pending + buf.toString('latin1');
    pending = '';
    const cut = PARTIAL.exec(s);
    if (cut) {
      pending = cut[0];
      s = s.slice(0, cut.index);
      waiting = setTimeout(() => {
        const rest = pending;
        pending = '';
        if (rest) send(input(Buffer.from(rest, 'latin1')));
      }, wait);
    }
    if (s) send(input(Buffer.from(s, 'latin1')));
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
