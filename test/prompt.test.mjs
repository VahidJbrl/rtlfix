import test from 'node:test';
import assert from 'node:assert/strict';
import { Relay } from '../src/relay.mjs';
import { preShapeArabic } from '../src/shaping.mjs';
import { resolveLevels, visualOrder, paragraphLevel } from '../src/bidi.mjs';

const ESC = '\x1b';
const HALF = '\u200c';
const cup = (y, x) => `${ESC}[${y};${x}H`;
const frame = (body) => `${ESC}[?2026h${ESC}[?25l${body}${ESC}[?25h${ESC}[?2026l`;
const joined = (word) => [...preShapeArabic(word)].reverse().join('');
const rowText = (row) => row.ch.filter((c) => c !== '').join('').replace(/\u200e/g, '').trimEnd();
const turned = (cells) => {
  const cps = cells.map((c) => c.ch.codePointAt(0));
  return visualOrder(resolveLevels(cps, paragraphLevel(cps), { glue: false })).map((k) => cells[k]);
};
const shown = (s) => turned([...s].map((ch) => ({ ch }))).map((c) => c.ch).join('');

const TINTS = [[/^\/(?:btw|model)(?= |$)/g, 220], [/(?<= )\/(?:btw|model)(?= |$)/g, 153], [/\bultrathink\b/g, 147]];

function tinted(text, caret) {
  const found = TINTS.flatMap(([rx, color]) => [...text.matchAll(rx)].map((m) => ({ a: m.index, b: m.index + m[0].length, color })));
  const lead = found.find((f) => f.a === 0 && text[0] === '/');
  return (lead ? [lead] : found).filter((f) => caret < f.a || caret >= f.b).sort((p, q) => p.a - q.a);
}

function linesOf(text, width) {
  const lines = [];
  for (let from = 0; ;) {
    const cut = text.length - from <= width ? -1 : text.lastIndexOf(' ', from + width);
    if (cut <= from) return [...lines, [from, text.length]];
    lines.push([from, cut]);
    from = cut + 1;
  }
}

function prompt(text, caret, { cols, visual, top = 3, lead = '\u276f\u00a0' }) {
  const marks = tinted(text, caret);
  const lines = linesOf(text, cols - 4);
  let at = [top, 3];
  const rows = lines.map(([a, b], k) => {
    const cells = [];
    for (let i = a; i < b; i++) {
      if (text[i] === HALF) {
        if (!visual) cells[cells.length - 1].ch += HALF;
        continue;
      }
      const mark = marks.find((m) => i >= m.a && i < m.b);
      cells.push({ ch: text[i], color: mark ? mark.color : 0, part: mark ? mark.a : -1, lit: i === caret });
    }
    const here = caret >= a && caret <= b;
    if (here) at = [top + k, 3 + text.slice(a, caret).replaceAll(HALF, '').length];
    if (here && caret === b) cells.push({ ch: ' ', color: 0, part: -1, lit: true });
    const parts = [];
    for (const c of cells) {
      if (parts.length && parts[parts.length - 1][0].part === c.part) parts[parts.length - 1].push(c);
      else parts.push([c]);
    }
    const body = parts.flatMap((p) => (visual ? turned(p) : p)).map((c) => `${c.color ? `${ESC}[38;5;${c.color}m` : ''}${c.lit ? `${ESC}[7m${c.ch}${ESC}[27m` : c.ch}${c.color ? `${ESC}[39m` : ''}`).join('');
    return `${cup(top + k, 1)}${ESC}[2K${k ? '  ' : lead}${body}`;
  });
  const rule = (y) => `${cup(y, 1)}${ESC}[2K${'\u2500'.repeat(cols)}`;
  return frame(rule(top - 1) + rows.join('') + rule(top + rows.length) + (caret < 0 ? cup(1, 1) : cup(at[0], at[1])));
}

class Window {
  constructor(cols, rows, opts = {}) {
    this.relay = new Relay({ cols, rows, ...opts });
    this.term = new Relay({ cols, rows });
    this.visual = Boolean(opts.visual);
    this.cols = cols;
  }

  push(s) {
    this.term.push(this.relay.push(Buffer.from(s, 'utf8')));
    this.term.push(this.relay.tick());
    return this;
  }

  key(s) {
    return this.relay.input(Buffer.from(s, 'utf8')).toString('utf8');
  }

  prompt(text, caret = text.length, opts = {}) {
    return this.push(prompt(text, caret, { cols: this.cols, visual: this.visual, ...opts }));
  }

  get rows() {
    return this.term.scr.map(rowText);
  }

  get cursor() {
    return [this.term.y + 1, this.term.x + 1];
  }
}

const pair = (cols, rows, opts = {}) => [new Window(cols, rows), new Window(cols, rows, { visual: true, ...opts })];
const same = (linux, windows, note) => {
  assert.deepEqual(windows.rows, linux.rows, note);
  assert.deepEqual(windows.cursor, linux.cursor, note);
};

const TYPED = [
  '/btw به من بگو حال این باغ چطور است؟ راهی هست که apple tree ها را بهترشان کنیم؟',
  '/btw API برای چیست؟',
  '/btw 12 این متن apple 14 است',
  '/btw  دو فاصله apple tree دارد',
  '/model این متن apple tree است',
  'سلام /btw این متن apple tree است',
  'سلام /model /btw این متن apple',
  'سلام ultrathink این متن apple tree است و بعد /btw هم green apple دارد',
  'سلام، ultrathink، این متن apple tree',
  'سلام ultrathinkها رو apple tree ببین',
  'Python این /btw متن API خوب است',
  'Python خوب است و orange tree هم',
];

test('Claude Code on Windows: a command or word it colors in the prompt stays in its place at every letter', () => {
  for (const typed of TYPED) {
    for (const cols of [100, 44]) {
      const [linux, windows] = pair(cols, 8);
      for (let n = 1; n <= typed.length; n++) {
        windows.key(typed[n - 1]);
        for (const w of [linux, windows]) w.prompt(typed.slice(0, n));
        same(linux, windows, `${typed.slice(0, n)} at ${cols}`);
      }
    }
  }
  const window = new Window(60, 6, { visual: true }).prompt('سلام /btw این متن apple tree است');
  assert.equal(window.rows[2].trim(), `${joined('است')} apple tree ${joined('متن')} ${joined('این')} /btw ${joined('سلام')}\u00a0\u276e`);
});

test('Claude Code on Windows: a colored prompt that is called back, walked through or left alone keeps its order', () => {
  for (const typed of TYPED.slice(0, 9)) {
    const [linux, windows] = pair(100, 8);
    for (const caret of [typed.length, typed.length - 1, 0, 2, 4, 5, 9, Math.floor(typed.length / 2), typed.length - 3, -1]) {
      for (const w of [linux, windows]) w.prompt(typed, caret);
      same(linux, windows, `${typed} at ${caret}`);
      if (caret < 0) continue;
      const end = 3 + typed.length;
      const place = (sent) => Math.max(3, Math.min(end, Number(sent.split(';')[1])));
      for (let x = 1; x <= 100; x += 3) assert.equal(place(windows.key(`${ESC}[<0;${x};3M`)), place(linux.key(`${ESC}[<0;${x};3M`)), `${typed} click ${x}`);
      for (const arrow of ['C', 'D']) assert.equal(windows.key(`${ESC}[${arrow}`), linux.key(`${ESC}[${arrow}`));
    }
  }
});

test('Claude Code on Windows: a prompt taller than its box keeps its order in the part that shows', () => {
  const text = 'لازم است ultrathink چون apple tree های این باغ زیاد هستند و orange tree هم کم نیست پس /model درست باشد';
  const [linux, windows] = pair(40, 8);
  const top = `\u2500\u2500\u2500 \u2191 6 more ${'\u2500'.repeat(26)}`;
  for (const w of [linux, windows]) w.push(prompt(text, text.length, { cols: 40, visual: w.visual, lead: '  ' }).replace('\u2500'.repeat(40), top));
  assert.ok(windows.rows[1].includes('\u2191 6 more'));
  same(linux, windows, text);
});

test('Claude Code on Windows: text selected across a colored command is the text that gets copied and deleted', () => {
  const typed = 'سلام /btw این متن apple tree است';
  const { relay, term } = new Window(60, 6, { visual: true }).prompt(typed);
  const row = rowText(term.scr[2]);
  const from = row.indexOf('apple');
  relay.select([2, from + 4], [2, row.indexOf('/btw')]);
  assert.equal(relay.selectedText().trim(), '/btw این متن apple');
  assert.match(relay.handoff(), new RegExp(`^${ESC}\\[<0;8;3M.*${ESC}\\[<0;25;3m$`, 's'));
});

test('Claude Code on Windows: half-spaces that are typed show in the prompt, though Claude Code leaves them out', () => {
  const typed = `سلام /btw این می${HALF}شود و کتاب${HALF}ها apple هم`;
  const [linux, windows] = pair(60, 6);
  windows.key(typed);
  for (const w of [linux, windows]) w.prompt(typed);
  same(linux, windows, typed);
  assert.ok(windows.rows[2].includes([...preShapeArabic(`می${HALF}شود`)].filter((c) => c !== HALF).reverse().join('')));
});

test('the sentence after a command decides its own direction, in Claude Code, Qwen Code and Pi', () => {
  const rest = `API call test ${joined('این')} /btw`;
  for (const visual of [false, true]) {
    const window = new Window(50, 6, { visual }).prompt('/btw این API call test');
    assert.equal(window.rows[2], `${' '.repeat(50 - rest.length - 2)}${rest}\u00a0\u276e`);
    const sent = new Window(50, 3, { visual }).push(`${cup(1, 1)}\u276f ${visual ? shown('/btw این API call test') : '/btw این API call test'}`);
    assert.equal(sent.rows[0].trim(), `${rest} \u276e`);
  }
  const rule = '\u2500'.repeat(46);
  const qwen = (text) => new Window(50, 4).push(`${cup(1, 3)}${rule}${cup(2, 3)}> ${text}${cup(3, 3)}${rule}${cup(2, 5 + text.length)}`).rows[1].trim();
  assert.equal(qwen('/btw این API call test'), `${rest} <`);
  assert.equal(qwen('/btw API برای چیست؟'), `${joined('چیست؟')} ${joined('برای')} API /btw <`);
  assert.equal(qwen('/btw API call test'), '> /btw API call test');
  const pi = new Window(50, 4, { pi: true }).push(`${cup(1, 1)}${'\u2500'.repeat(50)}${cup(2, 1)}/review این API call test ${cup(3, 1)}${'\u2500'.repeat(50)}${cup(2, 26)}`);
  assert.equal(pi.rows[1].trim(), `API call test ${joined('این')} /review`);
});

test('a Persian session name in the line above the prompt stays where Claude Code puts it', () => {
  const name = 'باغ apple tree های من';
  const drawn = `${joined('من')} ${joined('های')} apple tree ${joined('باغ')}`;
  const rule = (n) => '\u2500'.repeat(n);
  const rows = (top, typed = 'سلام') => `${cup(1, 1)}${top}${cup(2, 1)}\u276f ${typed}${cup(3, 1)}${rule(60)}${cup(2, 7)}`;
  const at = 60 - name.length - 3;
  const linux = new Window(60, 4).push(rows(`${rule(at)} ${name} \u2500`));
  assert.equal(linux.rows[0], `${rule(at)} ${drawn} \u2500`);
  const windows = new Window(60, 4, { visual: true }).push(rows(shown(`${rule(at)} ${name} \u2500`), shown('سلام')));
  assert.equal(windows.rows[0], linux.rows[0]);
  assert.equal(windows.rows[1].trim(), `${joined('سلام')} \u276e`);
});

test('Claude Code on Windows: a changed file keeps its line numbers and signs in front of the text', () => {
  const dim = (s) => `${ESC}[2m${s}${ESC}[22m`;
  const changed = (s, bg) => `${ESC}[38;5;174;48;5;${bg}m${s}${ESC}[39m`;
  const lines = (v) => {
    const pad = (s) => v(s + ' '.repeat(48 - s.length));
    return [
      `     ${dim(' 1 ')} ${v('سلام apple tree است')}`,
      `     ${changed(' 2 -', 52)}${pad('خط دوم orange tree خوب است')}${ESC}[0m`,
      `     ${changed('   -', 52)}${pad('ادامه green apple هم')}${ESC}[0m`,
      `     ${changed(' 2 +', 22)}${pad('خط دوم orange tree خیلی خوب است')}${ESC}[0m`,
      `     ${dim(' 3 ')} ${v('third line فارسی')}`,
      `     ${dim(' 4 ')} ${v('خط آخر 12 عدد')}`,
    ].map((l, k) => cup(k + 1, 1) + l).join('');
  };
  const linux = new Window(60, 8).push(lines((s) => s));
  const windows = new Window(60, 8, { visual: true }).push(lines(shown));
  assert.deepEqual(windows.rows, linux.rows);
  assert.ok(linux.rows[0].endsWith(`${joined('سلام')}  1`), linux.rows[0]);
  assert.ok(linux.rows[1].endsWith(`${joined('خط')}- 2`), linux.rows[1]);
});

test('Claude Code on Windows: the name of a tool stays in front of what it is called with', () => {
  const call = (v) => `${cup(1, 1)}\u25cf ${ESC}[1mAgent${ESC}[22m${v('(شمردن apple tree های باغ)')}${cup(2, 1)}\u25cf ${ESC}[1mBash${ESC}[22m${v('(echo "سلام apple tree")')}`;
  const linux = new Window(60, 3).push(call((s) => s));
  assert.equal(linux.rows[0].trim(), `(${joined('باغ')} ${joined('های')} apple tree ${joined('شمردن')})Agent \u25cf`);
  const windows = new Window(60, 3, { visual: true }).push(call(shown));
  assert.deepEqual(windows.rows, linux.rows);
  for (const w of [linux, windows]) w.push(`${cup(1, 1)} `);
  assert.equal(windows.rows[0], linux.rows[0]);
  assert.equal(windows.rows[0].trim(), `(${joined('باغ')} ${joined('های')} apple tree ${joined('شمردن')})Agent`);
  const bold = (v) => `${cup(1, 1)}\u25cf ${v(`${ESC}[1mAPI`, `${ESC}[22m(شرح کوتاه) آمد`)}`;
  const answer = new Window(60, 3).push(bold((a, b) => a + b));
  assert.equal(new Window(60, 3, { visual: true }).push(bold((a, b) => a + ESC + shown(b.slice(1)))).rows[0], answer.rows[0]);
});

test('Claude Code on Windows: the lines of a paragraph line up when they are all drawn at once', () => {
  const words = 'این یک متن بلند است که در چند خط نوشته می شود و همه خط های آن باید در یک ستون بمانند تا خواندن آن آسان باشد و چیزی جا به جا نشود'.split(' ');
  const rows = [];
  for (const w of words) {
    if (rows.length && rows[rows.length - 1].length + w.length <= 27) rows[rows.length - 1] += `${w} `;
    else rows.push(`${w} `);
  }
  rows[rows.length - 1] = rows[rows.length - 1].trimEnd();
  const edges = (window, from) => window.rows.slice(from, from + rows.length).map((r) => r.length);
  const all = (v, top) => rows.map((r, k) => `${cup(top + k, 1)}  ${v(r)}`).join('');
  const linux = new Window(30, 12).push(`${cup(1, 1)}\u25cf سلام${all((s) => s, 3)}`);
  const windows = new Window(30, 12, { visual: true }).push(`${cup(1, 1)}\u25cf ${shown('سلام')}${all(shown, 3)}`);
  assert.deepEqual(edges(windows, 2), rows.map(() => 28));
  assert.deepEqual(windows.rows, linux.rows);
  const alone = new Window(30, 12, { visual: true }).push(all(shown, 1));
  assert.deepEqual(edges(alone, 0), rows.map(() => 28));
  const grown = new Window(30, 12, { visual: true });
  rows.forEach((r, k) => grown.push(`${cup(k + 1, 1)}  ${shown(r)}`));
  assert.deepEqual(edges(grown, 0), rows.map(() => 28));
});

test('Claude Code on Windows: a command shown between dashed lines stays on the left', () => {
  const dashes = '\u254c'.repeat(60);
  const command = 'touch "باغ apple.txt" && echo "سلام orange tree است"';
  const body = (v) => `${cup(1, 1)}${dashes}${cup(2, 2)}${v(command)}${cup(3, 1)}${dashes}`;
  const linux = new Window(60, 4).push(body((s) => s));
  assert.ok(linux.rows[1].startsWith(' touch "'));
  assert.deepEqual(new Window(60, 4, { visual: true }).push(body(shown)).rows, linux.rows);
});

const TALL = 6;

const fieldOf = (typed, caret, wide, v) => {
  let from = 0;
  const lines = typed.split('\n').flatMap((part) => {
    const at = from;
    from += part.length + 1;
    return linesOf(part, wide).map(([a, b]) => [at + a, at + b]);
  });
  let at = [0, 0];
  let most = 0;
  const rows = lines.map(([a, b], k) => {
    const here = caret >= a && caret <= b && !(k + 1 < lines.length && lines[k + 1][0] <= caret);
    if (here) at = [k, caret - a];
    const text = here ? typed.slice(a, b) + (caret === b ? ' ' : '') : typed.slice(a, b).trimEnd();
    most = Math.max(most, text.length);
    return v(text);
  });
  return { rows: rows.map((r, k) => (k ? `  ${r}` : `\u276f ${r.padEnd(most)} ${ESC}[38;5;248m\u23ce${ESC}[39m`)), at };
};

const besideChat = ({ typed, caret = typed.length, docked, visual }) => {
  const [cols, left] = docked ? [90, 44] : [60, 0];
  const right = docked ? cols : cols - 1;
  const inner = right - left - 1;
  const at = (y, x) => cup(y, x + 1);
  const v = (s) => (visual ? shown(s) : s);
  const field = fieldOf(typed, caret, inner - (docked ? 7 : 8), v);
  const rows = [`\u276f ${v('سوال')}`, '', `\u25cf ${v('جواب')}`, ...Array(TALL - field.rows.length).fill(''), '\u2500'.repeat(inner - 2)];
  const top = rows.length;
  rows.push(...field.rows);
  if (docked) rows.push('\u2500'.repeat(inner - 2));
  rows.push(`  ${ESC}[38;5;248mesc to go back${ESC}[39m`);
  const out = [docked ? `${at(1, left)}\u2502${at(1, right - 2)}\u2715` : `${at(1, left)}\u256d${'\u2500'.repeat(inner - 2)}\u2715\u2500\u256e`];
  rows.forEach((r, k) => out.push(`${at(k + 2, left)}\u2502${ESC}[K ${r}${docked ? '' : `${at(k + 2, right)}\u2502`}`));
  if (!docked) out.push(`${at(rows.length + 2, left)}\u2570${'\u2500'.repeat(inner)}\u256f`);
  const cursor = at(top + 2 + field.at[0], left + 4 + field.at[1]);
  return { bytes: frame(out.join('') + cursor), cols, height: rows.length + 4, field: top + 1, lines: field.rows.length, left, right };
};

const besidePair = (docked) => {
  const windows = [false, true].map((visual) => {
    const { cols, height } = besideChat({ typed: '', docked, visual });
    return new Window(cols, height, { visual });
  });
  const show = (typed, caret = typed.length) => {
    const views = windows.map((w) => {
      const { bytes, ...place } = besideChat({ typed, caret, docked, visual: w.visual });
      w.push(bytes);
      return place;
    });
    same(...windows, `${JSON.stringify(typed)} at ${caret}, docked ${docked}`);
    return views[0];
  };
  const type = (s) => { for (const w of windows) w.key(s === '\n' ? `${ESC}[13;2u` : s); };
  return { linux: windows[0], windows: windows[1], show, type };
};

const BESIDE = [
  'این باغ orange tree هم دارد. کی میوه می دهد؟ ',
  'این متن بلندتر باید به خط دوم برسد تا orange tree را آنجا هم خوب ببینیم و تمام ',
  'خط اول apple \n\nبعد از خط خالی green apple ها ',
  'سطر کوتاه\nسطر دوم که از سطر اول بلندتر است orange tree',
  'API را ببین ',
  '/model برای apple tree چیست؟ ',
  'باغ  \u2192 apple tree  \u2192 سیب ',
  'see C:\\docs\\باغستان1402',
];

test('what is typed into a side chat reads right to left at every letter, and its enter sign stays after the last one', () => {
  for (const docked of [false, true]) for (const typed of BESIDE) {
    const { linux, windows, show, type } = besidePair(docked);
    for (let k = 1; k <= typed.length; k++) {
      type(typed[k - 1]);
      const { field, lines, left, right } = show(typed.slice(0, k));
      if (lines > 1 || !/^[\u0600-\u06ff]/.test(typed)) continue;
      const row = linux.rows[field].slice(left + 1, right).trimEnd();
      const sign = row.length - 2 - k - 3;
      assert.equal(row.length, right - left - 2);
      assert.equal(row.search(/\S/), sign, row);
      assert.equal(row[sign], '\u23ce');
      assert.ok(row.endsWith(' \u276e'));
    }
    for (let k = typed.length; k >= 0; k--) show(typed, k);
    const rows = typed.split('\n');
    if (rows.length > 1) {
      const last = linux.rows.findLast((r) => r.includes(joined(rows.at(-1).split(' ')[0])));
      const end = last.lastIndexOf(joined(rows.at(-1).split(' ')[0])) + joined(rows.at(-1).split(' ')[0]).length;
      assert.ok(linux.rows.some((r) => r.slice(0, end + 2).endsWith(`${joined(rows[0].split(' ')[0])} \u276e`)), last);
    }
    for (const key of ['C', 'D']) assert.equal(windows.key(`${ESC}[${key}`), linux.key(`${ESC}[${key}`), typed);
  }
});

test('an edit in the middle of what is typed into a side chat keeps the order of its line', () => {
  for (const docked of [false, true]) for (const [typed, caret, letters] of [
    ['orange tree در باغ ما خوب میوه می دهد', 20, 'هاب'],
    ['در این باغ ما apple tree', 6, 'یک '],
    ['در باغ 14 tree و باز هم 22 apple', 3, 'آن'],
    ['یک متن با چند کلمه تا به خط بعد برود و آنجا green apple را ببینیم', 40, 'هم '],
  ]) {
    const { linux, windows, show, type } = besidePair(docked);
    for (const w of [linux, windows]) w.key(`${ESC}[200~${typed}${ESC}[201~`);
    show(typed);
    let now = typed;
    let at = caret;
    show(now, at);
    for (const c of letters) {
      type(c);
      now = now.slice(0, at) + c + now.slice(at++);
      show(now, at);
    }
    for (let k = 0; k < letters.length; k++) {
      type('\x7f');
      now = now.slice(0, at - 1) + now.slice(at--);
      show(now, at);
    }
    assert.equal(now, typed);
  }
});

test('a click in the field of a side chat lands on the letter under it', () => {
  for (const docked of [false, true]) {
    const typed = 'این متن بلندتر باید به خط دوم برسد تا orange tree را ببینیم';
    const { linux, windows, show } = besidePair(docked);
    windows.key(typed);
    const { field, left } = show(typed);
    const word = joined('این');
    const x = linux.rows[field].lastIndexOf(word) + word.length;
    for (const w of [linux, windows]) assert.equal(w.key(`${ESC}[<0;${x};${field + 1}M`), `${ESC}[<0;${left + 5};${field + 1}M`);
  }
});

test('arrows between words do not turn a prompt into a row of tabs', () => {
  const typed = 'باغ  \u2192 سیب  \u2192 apple tree';
  const [linux, windows] = pair(60, 6);
  windows.key(typed);
  for (const w of [linux, windows]) w.prompt(typed);
  same(linux, windows, typed);
  assert.ok(linux.rows[2].endsWith(`apple tree \u2192  ${joined('سیب')} \u2192  ${joined('باغ')}\u00a0\u276e`), linux.rows[2]);
});

test('Claude Code on Windows: a short mixed line keeps the order it was typed in, also after it is sent', () => {
  for (const typed of ['API چیه', 'سلام X1', 'X1 سلام']) {
    const [linux, windows] = pair(40, 7);
    windows.key(typed);
    for (const w of [linux, windows]) w.prompt(typed, typed.length, { top: 4 });
    same(linux, windows, typed);
    windows.key('\r');
    for (const w of [linux, windows]) w.push(`${cup(1, 1)}${ESC}[48;5;236m\u276f ${w.visual ? shown(typed) : typed}${ESC}[0m`);
    assert.equal(windows.rows[0], linux.rows[0], typed);
  }
});

test('Claude Code on Windows: numbers beside an English word keep the place they were typed in', () => {
  const typed = 'در باغ یک 250 small دیدم خوب است؟ برای /btw این';
  const [linux, windows] = pair(80, 6);
  windows.key(typed);
  for (const w of [linux, windows]) w.prompt(typed);
  same(linux, windows, typed);
});
