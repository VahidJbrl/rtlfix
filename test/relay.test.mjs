import test from 'node:test';
import assert from 'node:assert/strict';
import { Relay, logicalText, titleText } from '../src/relay.mjs';
import { preShapeArabic } from '../src/shaping.mjs';
import { resolveLevels, visualOrder, paragraphLevel } from '../src/bidi.mjs';
import { signature, shape } from '../src/transcript.mjs';

const ESC = '\x1b';
const cup = (y, x) => `${ESC}[${y};${x}H`;
const frame = (body) => `${ESC}[?2026h${ESC}[?25l${body}${ESC}[?25h${ESC}[?2026l`;
const joined = (word) => [...preShapeArabic(word)].reverse().join('');
const text = (row) => row.ch.filter((c) => c !== '').join('').replace(/\u200e/g, '').trimEnd();

class Terminal extends Relay {
  constructor(cols, rows, cursor) {
    super({ cols, rows, cursor });
    this.lines = [];
  }

  _scrollUp(top, bot, n, wrapped, feed) {
    if (feed && top === 0 && this.scr === this.main) for (let k = 0; k < n; k++) this.lines.push(text(this.scr[k]));
    return super._scrollUp(top, bot, n, wrapped, feed);
  }
}

function screen(bytes, cols, rows, { pre = '', cursor } = {}) {
  const t = new Terminal(cols, rows);
  if (pre) t.push(Buffer.from(pre, 'utf8'));
  t.push(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, 'utf8'));
  return { row: (y) => text(t.scr[y - 1]), cursor: [t.y + 1, t.x + 1], history: t.lines, term: t };
}

function relayed(chunks, cols, rows, opts = {}) {
  const r = new Relay({ cols, rows, ...opts });
  return Buffer.concat(chunks.map((c) => r.push(Buffer.from(c, 'utf8'))).concat([r.tick()]));
}

test('output without RTL text passes through byte for byte', () => {
  const s = `${ESC}[?1049h${ESC}[2J${cup(1, 1)}${ESC}[1;32mhello${ESC}[0m world\r\n` +
    `${ESC}]0;title${ESC}\\  ● done ${ESC}[38;2;1;2;3mok${ESC}[39m\r\n${cup(5, 3)}${ESC}[K${'x'.repeat(95)}`;
  assert.equal(relayed([s], 40, 10).toString('utf8'), s);
  const r = new Relay({ cols: 40, rows: 10 });
  const out = Buffer.concat([...Buffer.from(s, 'utf8')].map((b) => r.push(Buffer.from([b]))));
  assert.equal(out.toString('utf8'), s);
});

test('an escape sequence split across reads is passed on once', () => {
  assert.equal(relayed([`${ESC}[3`, '1mab', 'cd', 'ef'], 20, 3).toString('utf8'), `${ESC}[31mabcdef`);
  assert.equal(relayed([`ab${ESC}${ESC}[31mc`], 20, 3).toString('utf8'), `ab${ESC}${ESC}[31mc`);
});

test('typed Persian is joined, right-aligned, with the cursor left of the text', () => {
  const chunks = [frame(`${cup(3, 1)}❯ ${cup(3, 3)}`)];
  [...'سلام'].forEach((ch, i) => chunks.push(frame(`${cup(3, 3 + i)}${ch}${cup(3, 4 + i)}`)));
  const t = screen(relayed(chunks, 30, 5), 30, 5);
  const line = joined('سلام') + ' ❮';
  assert.equal(t.row(3), ' '.repeat(30 - line.length) + line);
  assert.deepEqual(t.cursor, [3, 30 - line.length]);
});

test('an English word typed inside Persian stays whole and the cursor follows it', () => {
  const chunks = [frame(`${cup(2, 1)}* `)];
  [...'سلام hel'].forEach((ch, i) => chunks.push(frame(`${cup(2, 3 + i)}${ch}${cup(2, 4 + i)}`)));
  const t = screen(relayed(chunks, 30, 3), 30, 3);
  const line = `hel ${joined('سلام')} *`;
  assert.equal(t.row(2), ' '.repeat(30 - line.length) + line);
  assert.deepEqual(t.cursor, [2, 30 - line.length + 4]);
});

test('a full-row redraw with a drawn cursor cell', () => {
  const row = `${ESC}[38;5;1m* ${ESC}[39mیک${ESC}[48;2;212;212;212m ${ESC}[49m\u200b`;
  const out = relayed([frame(`${cup(4, 1)}${ESC}[2K${row}${cup(4, 5)}`)], 20, 6);
  const t = screen(out, 20, 6);
  const line = ` ${joined('یک')} *`;
  assert.equal(t.row(4), ' '.repeat(20 - line.length) + line);
  assert.deepEqual(t.cursor, [4, 20 - line.length + 1]);
  assert.ok(!out.toString('utf8').includes('\u200b'));
});

test('a drawn cursor after an English word in Persian text sits where the next letter goes', () => {
  for (const style of [`${ESC}[48;2;212;212;212m`, `${ESC}[4m`]) {
    const row = `${ESC}[38;5;1m* ${ESC}[39mدر california${style} ${ESC}[0m\u200b`;
    const t = screen(relayed([frame(`${cup(2, 1)}${ESC}[2K${row}${cup(2, 16)}`)], 30, 3), 30, 3);
    const line = `california ${joined('در')} *`;
    assert.equal(t.row(2), ' '.repeat(30 - line.length) + line);
    const x = 30 - line.length + 10;
    assert.deepEqual(t.cursor, [2, x + 1]);
    const styled = t.term.scr[1].at.map((a, k) => (a.st.bg || a.st.u ? k : -1)).filter((k) => k >= 0);
    assert.deepEqual(styled, [x]);
  }
});

test('brackets in an RTL paragraph are mirrored', () => {
  const t = screen(relayed([`${cup(1, 1)}سلام (دنیا)`], 30, 2), 30, 2);
  assert.equal(t.row(1).trim(), `(${joined('دنیا')}) ${joined('سلام')}`);
});

test('a sentence that starts with a number is right-to-left', () => {
  const t = screen(relayed([`${cup(1, 1)}● ۱. فایل تغییر کرد`], 30, 2), 30, 2);
  assert.equal(t.row(1).trim(), `${joined('کرد')} ${joined('تغییر')} ${joined('فایل')} .۱ ●`);
});

test('a Persian sentence that starts with an English word reads right to left', () => {
  const t = screen(relayed([`${cup(1, 1)}  Python یک زبان است`], 40, 2), 40, 2);
  const line = `${joined('است')} ${joined('زبان')} ${joined('یک')} Python`;
  assert.equal(t.row(1), ' '.repeat(38 - line.length) + line);
  const item = screen(relayed([`${cup(1, 1)}  - UTF-8 را همین حالا فعال کنید.`], 50, 2), 50, 2);
  const step = `.${joined('کنید')} ${joined('فعال')} ${joined('حالا')} ${joined('همین')} ${joined('را')} UTF-8 -`;
  assert.equal(item.row(1), ' '.repeat(48 - step.length) + step);
});

test('an English sentence or a line of code with a Persian word keeps its place', () => {
  const bytes = `${cup(1, 1)}  The word for hello is سلام${cup(2, 1)}  print("سلام")${cup(3, 1)}  x = 1  # مقدار اولیه`;
  const t = screen(relayed([bytes], 40, 3), 40, 3);
  assert.equal(t.row(1), `  The word for hello is ${joined('سلام')}`);
  assert.equal(t.row(2), `  print("${joined('سلام')}")`);
  assert.equal(t.row(3), `  x = 1  # ${joined('مقدار اولیه')}`);
});

test('table columns stay put and Persian cells align right inside them', () => {
  const t = screen(relayed([`${cup(1, 1)}│ نام      │ value │`], 30, 2), 30, 2);
  assert.equal(t.row(1), `│      ${joined('نام')} │ value │`);
});

test('a wrapped line continues the RTL paragraph above it', () => {
  const t = screen(relayed([`${cup(1, 1)}● سلام دنیا\r\n  server.py را ببین`], 40, 3), 40, 3);
  assert.equal(t.row(1).trim(), `${joined('دنیا')} ${joined('سلام')} ●`);
  const line = `${joined('ببین')} ${joined('را')} server.py`;
  assert.equal(t.row(2), ' '.repeat(38 - line.length) + line);
});

test('emoji keep their two cells and RLM takes none', () => {
  const t = screen(relayed([`${cup(1, 1)}سلام 👋 دنیا`], 20, 2), 20, 2);
  assert.equal(t.row(1), ' '.repeat(20 - 11) + `${joined('دنیا')} 👋 ${joined('سلام')}`);
  const r = screen(relayed([`${cup(1, 1)}ab\u200fcd${cup(2, 1)}x`], 20, 3), 20, 3);
  assert.equal(r.row(1), 'ab\u200fcd');
  assert.deepEqual(r.cursor, [2, 2]);
});

test('a row that stops containing RTL text shows the new text', () => {
  assert.equal(screen(relayed([`${cup(2, 1)}سلام${cup(2, 1)}${ESC}[2Kplain text`], 20, 3), 20, 3).row(2), 'plain text');
  assert.equal(screen(relayed([`${cup(2, 1)}سلام`, `${cup(2, 1)}abcd`], 20, 3), 20, 3).row(2), 'abcd');
});

test('Persian lines that scroll away in one read reach the scrollback drawn', () => {
  let s = '';
  for (let i = 1; i <= 8; i++) s += `سطر ${i}\r\n`;
  const t = screen(relayed([s], 20, 4), 20, 4);
  assert.equal(t.history.length, 5);
  t.history.forEach((line, i) => assert.equal(line.trim(), `${i + 1} ${joined('سطر')}`));
  assert.equal(t.row(1).trim(), `6 ${joined('سطر')}`);
});

test('the relay starts where the terminal cursor is', () => {
  const pre = '$ ls\r\nfile1 file2\r\n$ rtlfix tui prog\r\n';
  const prog = ['سلام دنیا', '\r\n> abc', `${ESC}[1A\r${ESC}[2Kخط اول`];
  for (const cursor of [[3, 0], null]) {
    const t = screen(relayed(prog, 30, 6, { cursor }), 30, 6, { pre });
    assert.equal(t.row(3), '$ rtlfix tui prog');
    assert.equal(t.row(4).trim(), `${joined('اول')} ${joined('خط')}`);
    assert.equal(t.row(5), '> abc');
  }
});

test('scrolling moves redrawn rows with the screen', () => {
  const t = screen(relayed([`${cup(1, 1)}سلام\r\nline2\r\nline3\r\n`, 'line4'], 10, 3), 10, 3);
  assert.deepEqual([t.row(1), t.row(2), t.row(3)], ['line2', 'line3', 'line4']);
});

test('the alternate screen keeps the main screen and its saved cursor', () => {
  const t = screen(relayed([`${cup(1, 1)}سلام`, `${ESC}[?1049h${cup(1, 1)}alt${ESC}[?1049l`], 12, 2), 12, 2);
  assert.equal(t.row(1), ' '.repeat(12 - 3) + joined('سلام'));
  const u = screen(relayed([`${cup(5, 4)}${ESC}[?1049h${cup(2, 2)}${ESC}7alt${ESC}[?1049lx`], 12, 6), 12, 6);
  assert.equal(u.row(5), '   x');
});

test('resizing follows the terminal', () => {
  const r = new Relay({ cols: 12, rows: 2 });
  const a = r.push(Buffer.from(`${cup(1, 1)}سلام`, 'utf8'));
  r.resize(20, 2);
  assert.equal(screen(Buffer.concat([a, r.tick()]), 20, 2).row(1), ' '.repeat(20 - 3) + joined('سلام'));
  const h = new Relay({ cols: 10, rows: 5 });
  h.push(Buffer.from('l1\r\nl2\r\nl3\r\nl4\r\nسلام', 'utf8'));
  h.resize(10, 3);
  assert.deepEqual([h.y, h.scr.map(text)[2].endsWith('سلام')], [2, true]);
  assert.equal(text(h.scr[0]), 'l3');
});

test('line drawing, hyperlinks and other terminal state survive a redraw', () => {
  const dec = relayed([`سلام config.py\r\n${ESC}(0lqqk`], 30, 3).toString('utf8');
  assert.ok(dec.endsWith(`${ESC}(0`) || dec.lastIndexOf(`${ESC}(0`) > dec.lastIndexOf('config.py'));
  const t = screen(Buffer.from(dec, 'utf8'), 30, 3);
  assert.equal(t.row(1).trim(), `config.py ${joined('سلام')}`);
  const link = `${ESC}]8;;https://example.com/${ESC}\\`;
  const out = relayed([`سلام ${link}docs${ESC}]8;;${ESC}\\ را ببین\r\n${link}cl`, `ick${ESC}]8;;${ESC}\\`], 40, 3).toString('utf8');
  assert.ok(out.includes(`${link}docs`));
  const redraw = out.slice(out.indexOf('\x1b[?2026h'));
  assert.ok(redraw.indexOf(`${ESC}]8;;${ESC}\\`) < redraw.indexOf('\x1b[1;1H'));
});

test('invalid UTF-8 is dropped the way xterm.js drops it', () => {
  const out = new Relay({ cols: 20, rows: 2 }).push(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0xff, 0x21]));
  assert.equal(out.toString('utf8'), 'caf !');
});

test('a huge OSC string passes through untouched', () => {
  const payload = 'A'.repeat(3 << 20);
  const s = `${ESC}]1337;File=x:${payload}\x07سلام`;
  const r = new Relay({ cols: 20, rows: 2 });
  const bytes = Buffer.from(s, 'utf8');
  const parts = [];
  for (let i = 0; i < bytes.length; i += 65536) parts.push(r.push(bytes.subarray(i, i + 65536)));
  const out = Buffer.concat(parts).toString('utf8');
  assert.ok(out.startsWith(`${ESC}]1337;File=x:${payload}\x07`));
  assert.equal(r.x, 4);
});

test('the same picture whatever the read size', () => {
  const s = frame(`${cup(1, 1)}● سلام (دنیا) و server.py${cup(2, 1)}  ادامه متن${cup(3, 1)}│ نام │ x │${cup(4, 3)}`);
  const whole = screen(relayed([s], 40, 5), 40, 5);
  const bytes = Buffer.from(s, 'utf8');
  for (const size of [1, 3, 7, 64]) {
    const r = new Relay({ cols: 40, rows: 5 });
    const parts = [];
    for (let i = 0; i < bytes.length; i += size) parts.push(r.push(bytes.subarray(i, i + size)));
    parts.push(r.tick());
    const t = screen(Buffer.concat(parts), 40, 5);
    for (let y = 1; y <= 4; y++) assert.equal(t.row(y), whole.row(y), `size ${size}, row ${y}`);
    assert.deepEqual(t.cursor, whole.cursor);
  }
});

const rev = (s) => [...s].reverse().join('');

test('Claude Code on Windows: its own reordering is undone and the line is drawn again', () => {
  const t = screen(relayed([`${cup(1, 1)}● ${rev('سلام دنیا')}`], 30, 3, { visual: true }), 30, 3);
  const line = joined('سلام دنیا') + ' ●';
  assert.equal(t.row(1), ' '.repeat(30 - line.length) + line);
});

test('Claude Code on Windows: a wrapped line that starts with an English word keeps its order', () => {
  const bytes = `${cup(1, 1)}   ${rev('سلام دنیا')}${cup(2, 1)}  Claude ${rev('خوب است')}.`;
  const t = screen(relayed([bytes], 40, 3, { visual: true }), 40, 3);
  const first = joined('سلام دنیا');
  const second = '.' + joined('خوب است') + ' Claude';
  assert.equal(t.row(1), ' '.repeat(38 - first.length) + first);
  assert.equal(t.row(2), ' '.repeat(38 - second.length) + second);
});

test('Claude Code on Windows: a highlighted prompt line keeps its marker on the right', () => {
  const bytes = `${cup(1, 1)}${ESC}[48;5;236m❯ ${rev('سلام')}      ${ESC}[0m`;
  const t = screen(relayed([bytes], 40, 3, { visual: true }), 40, 3);
  const line = joined('سلام') + ' ❮';
  assert.equal(t.row(1), ' '.repeat(40 - line.length) + line);
});

test('the request for the Windows console input encoding is not passed on', () => {
  assert.equal(relayed([`${ESC}[?9001h${ESC}[?1004hab`], 20, 3).toString('utf8'), `${ESC}[?1004hab`);
});

test('Claude Code on Windows: brackets at the ends of a line tell its direction', () => {
  const bytes = `${cup(1, 1)}   ${rev('سلام دنیا')}${cup(2, 1)}  (npm) ${rev('خوب است')}.`;
  const t = screen(relayed([bytes], 40, 3, { visual: true }), 40, 3);
  const line = '.' + joined('خوب است') + ' (npm)';
  assert.equal(t.row(2), ' '.repeat(38 - line.length) + line);
});

test('a mark on an alef stays on the lam-alef ligature', () => {
  const [m, th, la] = [...preShapeArabic('مثلا')];
  const line = la + '\u064b' + th + m;
  assert.equal(screen(relayed([`${cup(1, 1)}مثلاً`], 20, 2), 20, 2).row(1), ' '.repeat(17) + line);
});

test('where marks take a cell of their own, a right-aligned line leaves room for them', () => {
  const [m, th, la] = [...preShapeArabic('مثلا')];
  const line = la + '\u064b' + th + m;
  assert.equal(screen(relayed([`${cup(1, 1)}مثلاً`], 20, 2, { markCells: true }), 20, 2).row(1), ' '.repeat(16) + line);
});

test('a Persian line that fills the whole width lines up with the shorter lines around it', () => {
  const full = `${joined('کتاب خوب است')} -`;
  const short = `${joined('کتاب است')} -`;
  const linux = screen(relayed([`${cup(1, 1)}  - کتاب خوب است${cup(2, 1)}  - کتاب است`], 16, 3), 16, 3);
  assert.deepEqual([linux.row(1), linux.row(2)], [full, ' '.repeat(14 - short.length) + short]);
  const windows = screen(relayed([`${cup(1, 1)}  ${rev('- کتاب خوب است')}${cup(2, 1)}  ${rev('- کتاب است')}`], 16, 3, { visual: true }), 16, 3);
  assert.deepEqual([windows.row(1), windows.row(2)], [full, ' '.repeat(14 - short.length) + short]);
});

test('where marks take a cell of their own, a line that fills the width drops its marks instead of spilling over', () => {
  const t = screen(relayed([`${cup(1, 1)}  - حتماً خوب است${cup(2, 1)}x`], 16, 3, { markCells: true }), 16, 3);
  assert.equal(t.row(1), `${joined('است')} ${joined('خوب')} ${joined('حتما')} -`);
  assert.equal(t.row(2), 'x');
});

test('Claude Code on Windows: a space typed after Persian keeps the text in place and moves the cursor', () => {
  const typed = (text, spaces) => frame(`${cup(3, 1)}❯\u00a0${' '.repeat(spaces + 1)}${rev(text)}${cup(3, 3 + [...text].length + spaces)}`);
  const before = screen(relayed([typed('سلام', 0)], 30, 5, { visual: true }), 30, 5);
  const after = screen(relayed([typed('سلام', 0), typed('سلام', 1)], 30, 5, { visual: true }), 30, 5);
  const two = screen(relayed([typed('سلام', 0), typed('سلام', 2)], 30, 5, { visual: true }), 30, 5);
  assert.ok(before.row(3).endsWith(joined('سلام') + '\u00a0❮'));
  assert.equal(after.row(3), before.row(3));
  assert.equal(two.row(3), before.row(3));
  assert.deepEqual(after.cursor, [3, before.cursor[1] - 1]);
  assert.deepEqual(two.cursor, [3, before.cursor[1] - 2]);
});

test('a space typed after Persian keeps the text in place and moves the cursor', () => {
  const typed = (text) => frame(`${cup(3, 1)}❯ ${text}${cup(3, 3 + [...text].length)}`);
  const before = screen(relayed([typed('سلام')], 30, 5), 30, 5);
  const after = screen(relayed([typed('سلام'), typed('سلام ')], 30, 5), 30, 5);
  assert.equal(after.row(3), before.row(3));
  assert.deepEqual(after.cursor, [3, before.cursor[1] - 1]);
});

test('a Persian line after an English label such as recap: reads right to left', () => {
  const t = screen(relayed([`${cup(1, 1)}※ recap: سلام دنیا`], 40, 3), 40, 3);
  const line = joined('سلام دنیا') + ' :recap ※';
  assert.equal(t.row(1), ' '.repeat(40 - line.length) + line);
  const english = screen(relayed([`${cup(1, 1)}※ recap: fixed the سلام bug`], 40, 3), 40, 3);
  assert.equal(english.row(1), `※ recap: fixed the ${joined('سلام')} bug`);
});

test('Persian letters are drawn upright where the program asks for italic, and keep their other styles', () => {
  const words = 'سلام دنیا';
  const lines = [
    screen(relayed([`${cup(1, 1)}${ESC}[2;3m\u258e ${words} in config.py${ESC}[0m`], 40, 3), 40, 3),
    screen(relayed([`${cup(1, 1)}${ESC}[2;3m\u258e ${rev(words)} in config.py${ESC}[0m`], 40, 3, { visual: true }), 40, 3),
  ];
  const persian = new Set([...joined(words)].filter((c) => c !== ' '));
  for (const t of lines) {
    const row = t.term.scr[0];
    let seen = 0;
    for (let x = 0; x < 40; x++) {
      const c = row.ch[x].replace(/\u200e/g, '');
      if (c === '' || c === ' ') continue;
      if (persian.has(c)) seen++;
      assert.equal(Boolean(row.at[x].st.i), !persian.has(c), c);
      assert.equal(row.at[x].st.d, true, c);
    }
    assert.equal(seen, persian.size);
  }
});

test('Claude Code on Windows: the recap line is turned back and reads right to left', () => {
  const plain = screen(relayed([`${cup(1, 1)}※ recap: ${rev('سلام دنیا')}`], 40, 3, { visual: true }), 40, 3);
  const line = joined('سلام دنیا') + ' :recap ※';
  assert.equal(plain.row(1), ' '.repeat(40 - line.length) + line);
  const mixed = screen(relayed([`${cup(1, 1)}※ recap: ${rev('فایل')} config.py ${rev('درست شد')}`], 50, 3, { visual: true }), 50, 3);
  const both = joined('درست شد') + ' config.py ' + joined('فایل') + ' :recap ※';
  assert.equal(mixed.row(1), ' '.repeat(50 - both.length) + both);
});

const sent = (r, s) => r.input(Buffer.from(s, 'latin1')).toString('latin1');

test('on a right-to-left line the left and right arrow keys swap', () => {
  const r = new Relay({ cols: 30, rows: 3 });
  r.push(Buffer.from(`${cup(1, 1)}سلام`));
  r.tick();
  assert.equal(sent(r, '\x1b[C'), '\x1b[D');
  assert.equal(sent(r, '\x1b[D\x1b[1;5C\x1bOD'), '\x1b[C\x1b[1;5D\x1bOC');
  assert.equal(sent(r, 'ab\x1b[A'), 'ab\x1b[A');
  const l = new Relay({ cols: 30, rows: 3 });
  l.push(Buffer.from(`${cup(1, 1)}hello`));
  l.tick();
  assert.equal(sent(l, '\x1b[C\x1b[D'), '\x1b[C\x1b[D');
});

test('a mouse event on a right-to-left line points at the character drawn there', () => {
  const r = new Relay({ cols: 30, rows: 3 });
  r.push(Buffer.from(`${cup(1, 1)}سلام${cup(2, 1)}hello`));
  r.tick();
  assert.equal(sent(r, '\x1b[<0;30;1M'), '\x1b[<0;1;1M');
  assert.equal(sent(r, '\x1b[<0;28;1M\x1b[<0;28;1m'), '\x1b[<0;4;1M\x1b[<0;4;1m');
  assert.equal(sent(r, '\x1b[<0;6;1M'), '\x1b[<0;5;1M');
  assert.equal(sent(r, '\x1b[<0;3;2M'), '\x1b[<0;3;2M');
  assert.equal(sent(r, `\x1b[M ${String.fromCharCode(32 + 30)}!`), `\x1b[M ${String.fromCharCode(32 + 1)}!`);
});

test('a scrollbar in the last column stays there and the text beside it does not move', () => {
  const line = `${cup(1, 5)}سلام دنیا in config.py`;
  const plain = screen(relayed([line], 40, 3), 40, 3).row(1);
  for (const bar of ['\u2502', '\u2588']) {
    const r = new Relay({ cols: 40, rows: 3 });
    const out = Buffer.concat([r.push(Buffer.from(`${line}${cup(1, 40)}${ESC}[2m${bar}${ESC}[0m`)), r.tick()]);
    assert.equal(screen(out, 40, 3).row(1), plain.padEnd(39) + bar);
    assert.equal(sent(r, '\x1b[<0;40;1M'), '\x1b[<0;40;1M');
  }
  const words = joined('سلام دنیا');
  assert.equal(screen(relayed([`${cup(1, 1)}سلام دنیا${cup(1, 40)}\u2588`], 40, 3), 40, 3).row(1), ' '.repeat(39 - words.length) + words + '\u2588');
});

test('Claude Code on Windows: a mouse event on an answer points at the cell Claude Code drew', () => {
  const r = new Relay({ cols: 30, rows: 3, visual: true });
  r.push(Buffer.from(`${cup(1, 1)}${rev('سلام')}${cup(3, 1)}`));
  r.tick();
  assert.equal(sent(r, '\x1b[<0;30;1M'), '\x1b[<0;4;1M');
  assert.equal(sent(r, '\x1b[<0;28;1M'), '\x1b[<0;1;1M');
});

test('Claude Code on Windows: a click in the prompt puts the cursor on the letter under the pointer', () => {
  const rule = '\u2500'.repeat(30);
  const bytes = `${cup(1, 1)}${rule}${cup(2, 1)}\u276f ${rev('سلام دنیا')}${cup(3, 1)}${rule}${cup(2, 12)}`;
  const r = new Relay({ cols: 30, rows: 4, visual: true });
  const t = screen(Buffer.concat([r.push(Buffer.from(bytes)), r.tick()]), 30, 4);
  const at = (glyph) => [...t.row(2)].indexOf(glyph) + 1;
  assert.equal(sent(r, `\x1b[<0;${at(joined('دنیا')[2])};2M`), '\x1b[<0;9;2M');
  assert.equal(sent(r, `\x1b[<0;${at(joined('سلام')[2])};2M`), '\x1b[<0;3;2M');
  assert.equal(sent(r, '\x1b[<0;2;2M'), '\x1b[<0;30;2M');
});

test('a chip such as [⧉ In file] before the typed text does not decide its direction', () => {
  const r = new Relay({ cols: 50, rows: 3 });
  r.push(Buffer.from(`${cup(1, 1)}❯ [⧉ In notes.txt] سلام`));
  r.tick();
  assert.equal(sent(r, '\x1b[C'), '\x1b[D');
  const t = screen(relayed([`${cup(1, 1)}❯ [⧉ In notes.txt] سلام`], 50, 3), 50, 3);
  assert.ok(t.row(1).endsWith(joined('سلام') + ' [In notes.txt ⧉] ❮'), t.row(1));
  const w = new Relay({ cols: 50, rows: 3, visual: true });
  w.push(Buffer.from(`${cup(1, 1)}❯ [⧉ In notes.txt] ${rev('سلام')}`));
  w.tick();
  assert.equal(sent(w, '\x1b[C'), '\x1b[D');
});

test('text that Claude Code on Windows copies in display order is put back in reading order', () => {
  assert.equal(logicalText(rev('کتابخانه')), 'کتابخانه');
  assert.equal(logicalText(`● ${rev('سلام دنیا')}\n  ${rev('خوب است')}`), '● سلام دنیا\n  خوب است');
  assert.equal(logicalText(`Claude ${rev('خوب است')}.`), 'Claude خوب است.');
  assert.equal(logicalText('plain English text'), 'plain English text');
  assert.equal(logicalText(`Goodreads 4.3 · )The Hobbit، 1937( ${rev('کتاب')}`), 'کتاب (The Hobbit، 1937) · Goodreads 4.3');
  assert.equal(logicalText(`│ app.py   │ ${rev('فایل اصلی')} (main) ${rev('برنامه')} │`), '│ app.py   │ فایل اصلی (main) برنامه │');
  assert.equal(logicalText(rev('│ نام      │ توضیح    │')), '│ نام      │ توضیح    │');
});

test('Claude Code on Windows: a list title with brackets it did not mirror reads right to left', () => {
  const bytes = `${cup(1, 1)}  1. Goodreads 4.3 · )The Hobbit، 1937( ${rev('کتاب')}${cup(2, 1)}     ${rev('داستانی درباره سفر')}`;
  const t = screen(relayed([bytes], 60, 3, { visual: true }), 60, 3);
  const line = `Goodreads 4.3 · (The Hobbit، 1937) ${joined('کتاب')} .1`;
  assert.equal(t.row(1), ' '.repeat(58 - line.length) + line);
});

test('Claude Code on Windows: a percent sign stays with its number', () => {
  const t = screen(relayed([`${cup(1, 1)}  .${rev('هم هستند')} )95%`], 40, 2, { visual: true }), 40, 2);
  const line = `.${joined('هم هستند')} (95%`;
  assert.equal(t.row(1), ' '.repeat(38 - line.length) + line);
});

test('Claude Code on Windows: a table row it turned around as a whole goes back into its columns', () => {
  const top = '┌──────────┬─────────────────────────┐';
  const sep = '├──────────┼─────────────────────────┤';
  const bot = '└──────────┴─────────────────────────┘';
  const head = rev('│ نام      │ توضیح                   │');
  const row = `│ app.py   │ ${rev('فایل اصلی')} (main) ${rev('برنامه')} │`;
  const t = screen(relayed([`${cup(1, 1)}${top}${cup(2, 1)}${head}${cup(3, 1)}${sep}${cup(4, 1)}${row}${cup(5, 1)}${bot}`], 50, 6, { visual: true }), 50, 6);
  assert.equal(t.row(2), `│      ${joined('نام')} │                   ${joined('توضیح')} │`);
  assert.equal(t.row(4), `│ app.py   │ ${joined('برنامه')} (main) ${joined('فایل اصلی')} │`);
  assert.equal(t.row(5), bot);
});

test('Claude Code on Windows: a wrapped line that starts with an English word and a number reads right to left', () => {
  const bytes = `${cup(1, 1)}●  ${rev('همین هفته دو کار را انجام دهید:')}${cup(2, 1)}  UTF-8 ${rev('را')} default ${rev('کنید')}.`;
  const t = screen(relayed([bytes], 50, 3, { visual: true }), 50, 3);
  const line = `.${joined('کنید')} default ${joined('را')} UTF-8`;
  assert.equal(t.row(2), ' '.repeat(48 - line.length) + line);
});

test('Claude Code on Windows: Persian typed after an English word reads right to left', () => {
  const typed = [frame(`${cup(2, 1)}${ESC}[2K❯ Python ${cup(2, 10)}`), frame(`${cup(2, 1)}${ESC}[2K❯ Python ${rev('را نصب کن')}${cup(2, 19)}`)];
  const t = screen(relayed(typed, 40, 3, { visual: true }), 40, 3);
  const line = `${joined('کن')} ${joined('نصب')} ${joined('را')} Python ❮`;
  assert.equal(t.row(2), ' '.repeat(40 - line.length) + line);
  assert.deepEqual(t.cursor, [2, 40 - line.length]);
});

test('Claude Code on Windows: a number between an English name and Persian goes where it belongs', () => {
  const t = screen(relayed([`${cup(1, 1)}  - Mary Smith 2025 ${rev('در')} Python ${rev('را یاد گرفت')}.`], 60, 2, { visual: true }), 60, 2);
  const line = `.${joined('را یاد گرفت')} 2025 Python ${joined('در')} Mary Smith -`;
  assert.equal(t.row(1), ' '.repeat(58 - line.length) + line);
});

test('Claude Code on Windows: a Persian table cell that starts with an English word reads right to left', () => {
  const top = '┌──────────┬────────────────────────────────────┐';
  const sep = '├──────────┼────────────────────────────────────┤';
  const bot = '└──────────┴────────────────────────────────────┘';
  const row = '│ 03_Bills │' + ` PDF 10 ${rev('قسط')} ${rev('آخرین')} ،${rev('فاکتور')} June 2026`.padEnd(36) + '│';
  const t = screen(relayed([`${cup(1, 1)}${top}${cup(2, 1)}${sep}${cup(3, 1)}${row}${cup(4, 1)}${bot}`], 52, 5, { visual: true }), 52, 5);
  assert.equal(t.row(3), `│ 03_Bills │ 10 June 2026 ${joined('قسط')} ${joined('آخرین')} ،${joined('فاکتور')} PDF │`);
});

test('a number stays in front of the English words that follow it, as in a street address', () => {
  const line = `${joined('را ببینید')} 12 E Main St ${joined('آدرس')}`;
  const linux = screen(relayed([`${cup(1, 1)}  آدرس 12 E Main St را ببینید`], 50, 2), 50, 2);
  assert.equal(linux.row(1), ' '.repeat(48 - line.length) + line);
  const windows = screen(relayed([`${cup(1, 1)}  ${rev('را ببینید')} E Main St 12 ${rev('آدرس')}`], 50, 2, { visual: true }), 50, 2);
  assert.equal(windows.row(1), ' '.repeat(48 - line.length) + line);
});

test('Claude Code on Windows: a number after an English name stays after it', () => {
  const t = screen(relayed([`${cup(1, 1)}  .Misc ۴ و Notes ۱، Photos ۲ ،۱ ${rev('پوشه اصلی')}`], 60, 2, { visual: true }), 60, 2);
  const line = `.۴ Misc ${joined('و')} ۲ Photos ،۱ Notes ،۱ ${joined('پوشه اصلی')}`;
  assert.equal(t.row(1), ' '.repeat(58 - line.length) + line);
});

test('Claude Code on Windows: a number stays in front of the unit or English words it counts', () => {
  const cases = [
    ['حافظه 16 GB و دیسک 2.5 TB است', `${rev('است')} TB 2.5 ${rev('و دیسک')} GB 16 ${rev('حافظه')}`,
      `${joined('است')} 2.5 TB ${joined('و دیسک')} 16 GB ${joined('حافظه')}`],
    ['پس 5 PM را حد بگیر', `${rev('را حد بگیر')} PM 5 ${rev('پس')}`, `${joined('را حد بگیر')} 5 PM ${joined('پس')}`],
    ['1. Notes: کتاب مثل 30 Days of Code است.', `1. Notes: 30 ${rev('کتاب مثل')} Days of Code ${rev('است')}.`,
      `.${joined('است')} 30 Days of Code ${joined('کتاب مثل')} :Notes .1`],
  ];
  for (const [text, shown, line] of cases) {
    const linux = screen(relayed([`${cup(1, 1)}  ${text}`], 60, 2), 60, 2);
    const windows = screen(relayed([`${cup(1, 1)}  ${shown}`], 60, 2, { visual: true }), 60, 2);
    assert.equal(linux.row(1), ' '.repeat(58 - line.length) + line);
    assert.equal(windows.row(1), linux.row(1));
  }
});

test('a leading underscore and the signs of C++ and C# stay with their words', () => {
  const t = screen(relayed([`${cup(1, 1)}از _old و C++ و C# استفاده کن`], 40, 2), 40, 2);
  const line = `${joined('استفاده کن')} C# ${joined('و')} C++ ${joined('و')} _old ${joined('از')}`;
  assert.equal(t.row(1), ' '.repeat(40 - line.length) + line);
});

const visualOf = (r, y, l) => Array.from(r.scr[y].lmap).indexOf(l);

for (const visual of [false, true]) {
  test(`a selection across right-to-left lines follows the reading order${visual ? ' (Claude Code on Windows)' : ''}`, () => {
    const line = (t) => (visual ? rev(t) : t);
    const r = new Relay({ cols: 30, rows: 4, visual });
    const out = [r.push(Buffer.from(`${cup(1, 1)}  ${line('سلام دنیا خوب')}${cup(2, 1)}  ${line('است امروز')}`)), r.tick()];
    const start = [0, visualOf(r, 0, 7)];
    const end = [1, visualOf(r, 1, 4)];
    r.select(end, start);
    out.push(r.tick());
    assert.equal(r.selectedText(), visual ? 'دنیا خوب است' : 'دنیا خوب\n  است');
    const t = screen(Buffer.concat(out), 30, 4).term;
    const lit = (y) => t.scr[y].at.map((a, x) => (a.st.v ? x : -1)).filter((x) => x >= 0);
    assert.equal(Math.max(...lit(0)), start[1]);
    assert.ok(Math.min(...lit(0)) < start[1]);
    assert.equal(Math.min(...lit(1)), end[1]);
    assert.ok(Math.max(...lit(1)) > end[1]);
    r.select(null);
    assert.equal(r.selectedText(), '');
    assert.equal(screen(Buffer.concat([...out, r.tick()]), 30, 4).term.scr[0].at.filter((a) => a.st.v).length, 0);
  });
}

test('Claude Code on Windows: the cursor letter inside a selection is lit like the letters around it', () => {
  const r = new Relay({ cols: 30, rows: 3, visual: true });
  const out = [r.push(Buffer.from(`${cup(1, 1)}${'─'.repeat(30)}${cup(2, 1)}❯ ${rev('است')} ن${ESC}[7mت${ESC}[27mم ${rev('این')}${cup(3, 1)}${'─'.repeat(30)}${cup(2, 4)}`)), r.tick()];
  const row = Array.from(r.scr[1].lmap);
  r.select([1, row.indexOf(6)], [1, row.indexOf(8)]);
  out.push(r.tick());
  const t = screen(Buffer.concat(out), 30, 3).term;
  const lit = t.scr[1].at.map((a, x) => (a.st.v ? x : -1)).filter((x) => x >= 0);
  assert.deepEqual(lit, [row.indexOf(8), row.indexOf(7), row.indexOf(6)].sort((a, b) => a - b));
});

const searchFrames = (typed, visual) => {
  const edge = (y, l, r) => `${cup(y, 3)}${l}${'─'.repeat(36)}${r}`;
  return [edge(1, '╭', '╮') + edge(3, '╰', '╯'), ...typed.map(([fa, en]) => {
    const text = `⌕ ${fa}${en ? ' ' + en : ''}`;
    const shown = visual ? (en ? `${en} ${rev(`⌕ ${fa}`)}` : rev(text)) : text;
    return frame(`${cup(2, 1)}${ESC}[2K  │ ${shown}${cup(2, 40)}│${cup(2, 5 + [...text].length)}`);
  })];
};

test('Claude Code on Windows: a search box keeps Persian and English in typing order, with the cursor after the text', () => {
  const typed = [['بازی', ''], ['بازی م', ''], ['بازی م', 'g'], ['بازی م', 'game'], ['بازی م', 'game 2']];
  for (let n = 1; n <= typed.length; n++) {
    const linux = screen(relayed(searchFrames(typed.slice(0, n), false), 44, 4), 44, 4);
    const windows = screen(relayed(searchFrames(typed.slice(0, n), true), 44, 4, { visual: true }), 44, 4);
    assert.equal(windows.row(2), linux.row(2));
    assert.deepEqual(windows.cursor, linux.cursor);
  }
  const t = screen(relayed(searchFrames(typed, true), 44, 4, { visual: true }), 44, 4);
  const line = `game 2 ${joined('م')} ${joined('بازی')} ⌕ │`;
  const pad = 40 - 3 - line.length;
  assert.equal(t.row(2), '  │' + ' '.repeat(pad) + line);
  assert.deepEqual(t.cursor, [2, 3 + pad + 'game 2'.length + 1]);
});

test('the arrow keys swap in a search box that holds Persian text', () => {
  for (const visual of [false, true]) {
    const r = new Relay({ cols: 44, rows: 4, visual });
    for (const f of searchFrames([['بازی', '']], visual)) r.push(Buffer.from(f));
    r.tick();
    assert.equal(sent(r, '\x1b[C\x1b[D'), '\x1b[D\x1b[C');
  }
});

test('Claude Code on Windows: a table inside a rounded box keeps its columns', () => {
  const top = '╭' + '─'.repeat(40) + '╮';
  const bot = '╰' + '─'.repeat(40) + '╯';
  const grid = (l, m, r) => `│ ${l}${'─'.repeat(10)}${m}${'─'.repeat(14)}${r}${' '.repeat(12)}│`;
  const cells = '│ نام      │ توضیح        │';
  const rows = (visual) => [top, grid('┌', '┬', '┐'), `│ ${visual ? rev(cells) : cells}${' '.repeat(12)}│`, grid('└', '┴', '┘'), bot];
  const draw = (visual) => rows(visual).map((line, y) => `${cup(y + 1, 1)}${line}`).join('');
  const linux = screen(relayed([draw(false)], 50, 6), 50, 6);
  const windows = screen(relayed([draw(true)], 50, 6, { visual: true }), 50, 6);
  assert.equal(linux.row(3), `│ │      ${joined('نام')} │        ${joined('توضیح')} │${' '.repeat(12)}│`);
  assert.equal(windows.row(3), linux.row(3));
});

test('Claude Code on Windows: what is typed into the prompt keeps its order as it is typed', () => {
  const runs = [
    [['کتاب', rev('کتاب')], ['کتاب -', rev('کتاب -')], ['کتاب - ', rev('کتاب - ')], ['کتاب - خوب', rev('کتاب - خوب')]],
    [['بازی', rev('بازی')], ['بازی 2', `2 ${rev('بازی')}`], ['بازی 2 g', `g 2 ${rev('بازی')}`], ['بازی 2 game', `game 2 ${rev('بازی')}`]],
  ];
  for (const steps of runs) {
    for (let n = 1; n <= steps.length; n++) {
      const typed = (visual) => steps.slice(0, n).map(([text, shown]) => frame(`${cup(2, 1)}${ESC}[2K❯ ${visual ? shown : text}${cup(2, 3 + [...text].length)}`));
      const linux = screen(relayed(typed(false), 40, 3), 40, 3);
      const windows = screen(relayed(typed(true), 40, 3, { visual: true }), 40, 3);
      assert.equal(windows.row(2), linux.row(2), steps[n - 1][0]);
      assert.deepEqual(windows.cursor, linux.cursor, steps[n - 1][0]);
    }
  }
});

test('Claude Code on Windows: a line drawn again after the terminal gets wider is still turned around', () => {
  const line = `${cup(1, 1)}● summary\u00a0· .${rev('سلام دنیا')}`;
  const expected = `summary\u00a0· .${joined('سلام دنیا')} ●`;
  const r = new Relay({ cols: 30, rows: 3, visual: true });
  const out = [r.push(Buffer.from(line, 'utf8')), r.tick()];
  r.resize(40, 3);
  assert.equal(r.input(Buffer.from(`${ESC}[<0;36;1M`, 'latin1')).toString('latin1'), `${ESC}[<0;36;1M`);
  out.push(r.push(Buffer.from(`${ESC}[2K${line}`, 'utf8')), r.tick());
  assert.equal(screen(Buffer.concat(out), 40, 3).row(1), ' '.repeat(40 - expected.length) + expected);
});

test('an English item in a Persian list lines up with the Persian items around it', () => {
  const linux = ['● جاهای دیدنی شهر:', '', '  1. موزه برای یک روز کافی است', '  2. Central Park:', '  3. Bryant Park (Midtown کنار)', '     - Ice skating'];
  const windows = [`● ${rev('جاهای دیدنی شهر:')}`, '', `  1. ${rev('موزه برای یک روز کافی است')}`, '  2. Central Park:', `  3. Bryant Park (Midtown ${rev('کنار')})`, '     - Ice skating'];
  const right = (s, indent) => ' '.repeat(50 - indent - s.length) + s;
  for (const [lines, visual] of [[linux, false], [windows, true]]) {
    const t = screen(relayed([lines.map((l, i) => cup(i + 1, 1) + l).join('')], 50, 7, { visual }), 50, 7);
    assert.equal(t.row(1), right(`:${joined('جاهای دیدنی شهر')} ●`, 0));
    assert.equal(t.row(3), right(`${joined('موزه برای یک روز کافی است')} .1`, 2));
    assert.equal(t.row(4), right(':Central Park .2', 2));
    assert.equal(t.row(5), right(`(${joined('کنار')} Midtown) Bryant Park .3`, 2));
    assert.equal(t.row(6), right('Ice skating -', 5));
  }
});

test('an English list and a long English sentence stay left to right', () => {
  const lines = ['● جاهای دیدنی شهر:', '  - The museum is closed on Mondays, so plan a later day.', '', '  Sources:', '  - City Parks Guide'];
  const t = screen(relayed([lines.map((l, i) => cup(i + 1, 1) + l).join('')], 60, 6), 60, 6);
  assert.equal(t.row(2), lines[1]);
  assert.equal(t.row(4), lines[3]);
  assert.equal(t.row(5), lines[4]);
});

test('the wrapped English end of a right-to-left item stays with it, and a command on the next line does not', () => {
  const linux = ['● جاهای دیدنی شهر:', '  - Central Park (کنار Fifth Avenue) is the largest', '    park in the city', '', '  این دستور را اجرا کنید:', '  npm test'];
  const windows = [`● ${rev('جاهای دیدنی شهر:')}`, `  - Central Park (${rev('کنار')} Fifth Avenue) is the largest`, '    park in the city', '', `  ${rev('این دستور را اجرا کنید:')}`, '  npm test'];
  for (const [lines, visual] of [[linux, false], [windows, true]]) {
    const t = screen(relayed([lines.map((l, i) => cup(i + 1, 1) + l).join('')], 52, 7, { visual }), 52, 7);
    assert.equal(t.row(2), ` is the largest (Fifth Avenue ${joined('کنار')}) Central Park -`);
    assert.equal(t.row(3), ' '.repeat(32) + 'park in the city');
    assert.equal(t.row(6), '  npm test');
  }
});

const choices = (focus, visual) => {
  const label = (fa, en) => (visual ? (en ? `${en} ${rev(fa)}` : rev(fa)) : en ? `${en} ${fa}` : fa);
  const rows = [
    `${focus === 1 ? '❯' : ' '} 1. [ ] ${label('سیب و گلابی')}`,
    `         ${label('از باغ نزدیک شهر.')}`,
    `${focus === 2 ? '❯' : ' '} 2. [ ] ${visual ? `Blue Berry ${rev('توت تازه')}` : 'توت تازه Blue Berry'}`,
    `         ${label('برای صبحانه.')}`,
  ];
  return frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join('') + cup(focus === 1 ? 1 : 3, 1));
};

test('a checkbox in a list of choices stays next to its number while the pointer moves', () => {
  const right = (s, indent) => ' '.repeat(50 - indent - s.length) + s;
  for (const visual of [false, true]) {
    const r = new Relay({ cols: 50, rows: 5, visual });
    const first = Buffer.concat([r.push(Buffer.from(choices(1, visual))), r.tick()]);
    let t = screen(first, 50, 5);
    assert.equal(t.row(1), right(`${joined('سیب و گلابی')} [ ] .1 ❮`, 0));
    assert.equal(t.row(3), right(`Blue Berry ${joined('توت تازه')} [ ] .2`, 2));
    t = screen(Buffer.concat([first, r.push(Buffer.from(choices(2, visual))), r.tick()]), 50, 5);
    assert.equal(t.row(1), right(`${joined('سیب و گلابی')} [ ] .1`, 2));
    assert.equal(t.row(3), right(`Blue Berry ${joined('توت تازه')} [ ] .2 ❮`, 0));
  }
});

test('Claude Code on Windows: what is typed as an answer of your own keeps its order and its checkbox', () => {
  const steps = [['یک جدول ', ` ${rev('یک جدول')}`], ['یک جدول csv', `csv ${rev('یک جدول')}`], ['یک جدول csv کوچک', `${rev('کوچک')} csv ${rev('یک جدول')}`]];
  for (let n = 1; n <= steps.length; n++) {
    const typed = (visual) => steps.slice(0, n).map(([text, shown]) => frame(`${cup(2, 1)}${ESC}[2K❯ 3. [✔] ${visual ? `${ESC}[7m ${ESC}[27m${shown}` : `${text}${ESC}[7m ${ESC}[27m`}${cup(2, 10 + [...text].length)}`));
    const linux = screen(relayed(typed(false), 50, 3), 50, 3);
    const windows = screen(relayed(typed(true), 50, 3, { visual: true }), 50, 3);
    assert.ok(linux.row(2).endsWith(' [✔] .3 ❮'), linux.row(2));
    assert.equal(windows.row(2).trim().replace(/ +/g, ' '), linux.row(2).trim().replace(/ +/g, ' '), steps[n - 1][0]);
  }
  const linux = screen(relayed(steps.map(([text]) => frame(`${cup(2, 1)}${ESC}[2K❯ 3. [✔] ${text}${cup(2, 10 + [...text].length)}`)), 50, 3), 50, 3);
  assert.ok(linux.row(2).endsWith(`${joined('کوچک')} csv ${joined('یک جدول')} [✔] .3 ❮`), linux.row(2));
});

test('the tabs above a question keep their order, each label with its checkbox', () => {
  const linux = `←  ${ESC}[48;5;153m ☐ میوه ${ESC}[49m ☐ رنگ  ☐ سه\ufffdشنبه  ✔ Submit  →`;
  const windows = `←  ${ESC}[48;5;153m ${rev('☐ میوه')} ${ESC}[49m ${rev('☐ رنگ')}  ${rev('☐ سه\ufffdشنبه')}  ✔ Submit  →`;
  const expected = `←   ${joined('میوه')} ☐  ${joined('رنگ')} ☐  ${joined('شنبه')} ${joined('سه')} ☐  ✔ Submit  →`;
  for (const [line, visual] of [[linux, false], [windows, true]]) {
    const t = screen(relayed([`${cup(1, 1)}${line}`], 60, 3, { visual }), 60, 3);
    assert.equal(t.row(1), expected);
  }
});

test('the arrow keys keep their meaning on a list of choices and swap inside typed Persian text', () => {
  for (const visual of [false, true]) {
    const r = new Relay({ cols: 50, rows: 5, visual });
    r.push(Buffer.from(choices(1, visual)));
    r.tick();
    assert.equal(sent(r, '\x1b[C\x1b[D'), '\x1b[C\x1b[D');
    r.push(Buffer.from(frame(`${cup(5, 1)}${ESC}[2K❯ 3. [✔] ${visual ? rev('یک جدول') : 'یک جدول'}${cup(5, 17)}`)));
    r.tick();
    assert.equal(sent(r, '\x1b[C\x1b[D'), '\x1b[D\x1b[C');
  }
});

const question = (focus, visual, hover = 0) => {
  const fa = (s) => (visual ? rev(s) : s);
  const rule = '─'.repeat(50);
  const item = (n, label) => {
    const line = `${focus === n ? '❯' : ' '} ${n}. ${label}`;
    return hover === n ? `${ESC}[48;5;238m${line}${' '.repeat(36 - [...line].length)}${ESC}[49m` : line;
  };
  const rows = [rule, `←  ☐ ${fa('عصر')}  ☐ ${fa('شام')}  ✔ Submit  →`, '', fa('شنبه کدوم برنامه؟'), '', item(1, fa('قایق سواری')), `     ${fa('یک ساعت روی آب.')}`, item(2, 'Science Center'), `     ${fa('موزه علوم.')}`, item(3, 'Type something.'), rule, '  4. Chat about this'];
  return frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join('') + cup(focus * 2 + 4, 1));
};

test('an English choice in a Persian question lines up with the other choices, also under the mouse pointer', () => {
  const right = (s, indent) => ' '.repeat(50 - indent - s.length) + s;
  for (const visual of [false, true]) {
    for (const [focus, hover] of [[1, 0], [2, 0], [1, 2]]) {
      const t = screen(relayed([question(focus, visual, hover)], 50, 13, { visual }), 50, 13);
      assert.equal(t.row(8), right(`Science Center .2${focus === 2 ? ' ❮' : ''}`, focus === 2 ? 0 : 2), `${visual} ${focus} ${hover}`);
      assert.equal(t.row(6), right(`${joined('قایق سواری')} .1${focus === 1 ? ' ❮' : ''}`, focus === 1 ? 0 : 2));
      assert.equal(t.row(10), right('.Type something .3', 2));
      assert.equal(t.row(12), '  4. Chat about this');
    }
  }
});

test('the arrow keys swap only where the line holds right-to-left text', () => {
  for (const visual of [false, true]) {
    const r = new Relay({ cols: 50, rows: 13, visual });
    r.push(Buffer.from(question(3, visual)));
    r.push(Buffer.from(frame(`${cup(10, 1)}${ESC}[2K❯ 3. Gatorland park${cup(10, 20)}`)));
    r.tick();
    assert.equal(sent(r, '\x1b[D'), '\x1b[D');
    r.push(Buffer.from(frame(`${cup(10, 1)}${ESC}[2K❯ 3. ${visual ? rev('یک جدول') : 'یک جدول'}${cup(10, 13)}`)));
    r.tick();
    assert.equal(sent(r, '\x1b[D'), '\x1b[C');
  }
});

test('a list typed into the prompt keeps the direction of each line', () => {
  const rule = '─'.repeat(40);
  const lines = [rule, '❯ 1. سلام دنیا', '  2. hello world', rule];
  const t = screen(relayed([lines.map((l, i) => cup(i + 1, 1) + l).join('') + cup(3, 17)], 40, 5), 40, 5);
  assert.equal(t.row(3), '  2. hello world');
});

test('Claude Code on Windows: a running tool line keeps its place while its bullet blinks', () => {
  const text = 'بررسی تنظیمات برنامه';
  for (const below of [true, false]) {
    const r = new Relay({ cols: 40, rows: 4, visual: true });
    const out = [];
    const steps = below ? [[false, ''], [true, ''], [false, '2s · '], [true, '3s · '], [false, '3s · ']] : [[true, ''], [false, ''], [true, '2s · '], [false, '3s · ']];
    const ends = steps.map(([on, tail]) => {
      const rows = `${cup(1, 1)}${ESC}[2K${on ? '●' : ' '}  ${tail}${rev(text)}` + (below ? `${cup(2, 1)}${ESC}[2K  ⎿  $ sleep 15` : '');
      out.push(r.push(Buffer.from(frame(rows))), r.tick());
      return screen(Buffer.concat(out), 40, 4).row(1).replace(/ ●$/, '').length;
    });
    assert.deepEqual(ends, steps.map(() => 38), `below ${below}`);
  }
});

test('the spinner under a Persian side question stays in place whichever glyph it shows', () => {
  const question = 'کدام کتاب برای شروع بهتر است؟';
  const spins = [
    ['\u00b7', 'Answering\u2026'],
    ['\u2722', 'Answering\u2026'],
    ['*', 'Answering\u2026'],
    ['\u2736', 'Answering\u2026'],
    ['*', 'API overloaded \u00b7 retrying in 5s \u00b7 attempt 2/10'],
  ];
  for (const visual of [false, true]) {
    const r = new Relay({ cols: 60, rows: 7, visual });
    const out = [];
    const seen = spins.map(([glyph, tail]) => {
      const rows = ['\u2594'.repeat(60), `  /btw ${visual ? rev(question) : question}`, '', `    ${glyph} ${tail}`, '', '  Esc to close'];
      out.push(r.push(Buffer.from(frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join('')))), r.tick());
      return screen(Buffer.concat(out), 60, 7).row(4);
    });
    assert.deepEqual(seen, spins.map(([glyph, tail]) => `    ${glyph} ${tail}`), `visual ${visual}`);
  }
});

test('Claude Code on Windows: a list line that ends with an English date keeps its order, also after a frame with only its dash', () => {
  const line = 'کد رهگیری N8QX4D است: 3 بسته، ارسال تا March 9, 2027.';
  const shown = `.March 9, 2027${rev(' است: 3 بسته، ارسال تا ')}N8QX4D${rev('کد رهگیری ')}`;
  const linux = screen(relayed([frame(`${cup(1, 1)}  - ${line}`)], 70, 2), 70, 2);
  const once = screen(relayed([frame(`${cup(1, 1)}  - ${shown}`)], 70, 2, { visual: true }), 70, 2);
  const streamed = screen(relayed([frame(`${cup(1, 1)}  -`), frame(`${cup(1, 1)}  - ${shown}`)], 70, 2, { visual: true }), 70, 2);
  assert.match(linux.row(1), /\.March 9, 2027 .* N8QX4D .* -$/);
  assert.equal(once.row(1), linux.row(1));
  assert.equal(streamed.row(1), linux.row(1));
});

test('Claude Code on Windows: a number with a unit written onto it stays whole after a Persian word', () => {
  const line = 'Server فقط 1TB به قیمت $1,299 دارد.';
  const shown = `Server 1 ${rev('فقط')}TB ${rev('دارد')} 1,299$ ${rev('به قیمت')}.`;
  const linux = screen(relayed([`${cup(1, 1)}  - ${line}`], 60, 2), 60, 2);
  const windows = screen(relayed([`${cup(1, 1)}  - ${shown}`], 60, 2, { visual: true }), 60, 2);
  assert.match(linux.row(1), / 1TB /);
  assert.equal(windows.row(1), linux.row(1));
});

const claudeShown = (s) => {
  const cps = [...s.replace(/\u200c/g, '')].map((c) => c.codePointAt(0));
  return String.fromCodePoint(...visualOrder(resolveLevels(cps, paragraphLevel(cps), { glue: false })).map((k) => cps[k]));
};

test('Claude Code on Windows: a question that starts with English and its choices read as on Linux', () => {
  const question = 'Data Club نسخه تازه Python را هم لازم دارد، ولی این نسخه روی کامپیوترت نیست. چطور نصبش کنیم؟';
  const ask = (visual) => {
    const v = (s) => (visual ? claudeShown(s) : s);
    const rows = [
      `│ ${v(question)}`,
      '',
      `❯ 1. ${v('کامپیوتر کتابخانه (Recommended)')}`,
      `     ${v('در کتابخانه شهر نصب است.')}`,
      `  2. ${v('نسخه رایگان روی همین PC')}`,
      `     ${v('ثبت نام با خودت، نصب با من.')}`,
      `  3. ${v('Python بنویسد (پیشنهادی)')}`,
      `     ${v('کد را خودش می\u200cسازد.')}`,
      `  4. ${v('Python یا نسخه قدیمی')}`,
      `     ${v('هر دو کار می\u200cکنند.')}`,
    ];
    return frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join('') + cup(3, 1));
  };
  const linux = screen(relayed([ask(false)], 110, 11), 110, 11);
  const windows = screen(relayed([ask(true)], 110, 11, { visual: true }), 110, 11);
  assert.match(linux.row(1), /^│ .* Data Club$/);
  assert.match(linux.row(5), / PC .* \.2$/);
  for (let y = 1; y <= 10; y++) assert.equal(windows.row(y), linux.row(y), `row ${y}`);
  assert.equal(logicalText(claudeShown(question)), question);
});

test('Claude Code on Windows: a wrapped question keeps its column, and a lone tab label its checkbox', () => {
  const first = 'این نسخه روی کامپیوترت نیست و باید اول آن را از سایت اصلی بگیری ';
  const ask = (visual) => {
    const v = (s) => (visual ? claudeShown(s) : s);
    const rows = [` ${v('☐ نسخه Python')} `, '', `│ ${v(first)}`, `│ ${v('و بعد نصبش کنی. موافقی؟')}`];
    return frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join(''));
  };
  const linux = screen(relayed([ask(false)], 70, 5), 70, 5);
  const windows = screen(relayed([ask(true)], 70, 5, { visual: true }), 70, 5);
  assert.match(linux.row(1), / ☐$/);
  for (let y = 1; y <= 4; y++) assert.equal(windows.row(y), linux.row(y), `row ${y}`);
});

test('Claude Code on Windows: the answers to a question are listed as on Linux, each with its dot', () => {
  const answers = (visual) => {
    const v = (s) => (visual ? claudeShown(s) : s);
    const rows = ['● User answered Claude\'s questions:', `  ⎿  ${v('· کدام نسخه را نصب کنیم؟ → نسخه رایگان روی همین PC')}`, `     ${v('· Data Club نسخه تازه Python را می\u200cخواهد؟ → بله')}`];
    return rows.map((l, i) => `${cup(i + 1, 1)}${l}`).join('') + cup(4, 1);
  };
  const linux = screen(relayed([answers(false)], 80, 4), 80, 4);
  const windows = screen(relayed([answers(true)], 80, 4, { visual: true }), 80, 4);
  assert.match(linux.row(2), / · {2}⎿$/);
  for (let y = 1; y <= 3; y++) assert.equal(windows.row(y), linux.row(y), `row ${y}`);
  assert.equal(logicalText(claudeShown('· Data Club نسخه تازه Python را میخواهد؟ → بله')), '· Data Club نسخه تازه Python را میخواهد؟ → بله');
});


test('Claude Code on Windows: a time after the word for hour stays with it', () => {
  const cases = [
    ['Review را بگذار روی Mon Jan 12، 3:00 PM. ساعت 2:00 PM زود است.', `${joined('زود است')} 2:00 PM ${joined('ساعت')} .Mon Jan 12، 3:00 PM`],
    ['Train ساعت 10:15 AM حرکت کرد و ساعت 2:40 PM رسید.', `.${joined('رسید')} 2:40 PM ${joined('ساعت')} ${joined('حرکت کرد و')} 10:15 AM ${joined('ساعت')} Train`],
    ['Report: نتیجه حدود ساعت 5.', `.5 ${joined('نتیجه حدود ساعت')} :Report`],
  ];
  for (const [text, part] of cases) {
    const linux = screen(relayed([`${cup(1, 1)}  - ${text}`], 80, 2), 80, 2);
    const windows = screen(relayed([`${cup(1, 1)}  - ${claudeShown(text)}`], 80, 2, { visual: true }), 80, 2);
    assert.ok(linux.row(1).includes(part), linux.row(1));
    assert.equal(windows.row(1), linux.row(1));
  }
});

test('a number after an English word and a Persian comma stays with the Persian words after it', () => {
  const cases = [
    ['Build: از March 3، 12 تا از 40 فایل عوض شده است.', `${joined('تا')} 12 ،March 3 ${joined('از')} :Build`],
    ['در Test Suite، 14 تست رد شد.', `${joined('تست')} 14 ،Test Suite ${joined('در')}`],
    ['نتیجه در Model A، +2.5% بهتر شد و در Model B، -1.5% بدتر.', `.${joined('بدتر')} -1.5% ،Model B ${joined('بهتر شد و در')} +2.5% ،Model A ${joined('نتیجه در')}`],
    ['کتاب (The Hobbit، 1937) را خواندم.', `${joined('را خواندم')} (The Hobbit، 1937) ${joined('کتاب')}`],
  ];
  for (const [text, part] of cases) {
    const linux = screen(relayed([`${cup(1, 1)}  - ${text}`], 80, 2), 80, 2);
    const windows = screen(relayed([`${cup(1, 1)}  - ${claudeShown(text)}`], 80, 2, { visual: true }), 80, 2);
    assert.ok(linux.row(1).includes(part), linux.row(1));
    assert.equal(windows.row(1), linux.row(1));
  }
});

const RLM = '\u200f';
const unmarked = (s) => s.replace(/[\u200e\u200f]/g, '');
const both = (text, cols = 80, truth = null) => {
  const linux = screen(relayed([`${cup(1, 1)}  - ${unmarked(text)}`], cols, 2), cols, 2).row(1);
  const windows = screen(relayed([`${cup(1, 1)}  - ${unmarked(claudeShown(text))}`], cols, 2, { visual: true, truth }), cols, 2).row(1);
  return { linux, windows };
};

test('a number in Persian digits next to an English word reads right to left with the Persian words', () => {
  const cases = [
    ['از روش Atlas ۲٫۴ تا ۲٫۸ برابر کمتر است؛', `؛${joined('برابر کمتر است')} ۲٫۸ ${joined('تا')} ۲٫۴ Atlas ${joined('از روش')} -`],
    ['از NovaKitV2 ۵٫۱ تا ۵٫۶ برابر کمتر است.', `.${joined('برابر کمتر است')} ۵٫۶ ${joined('تا')} ۵٫۱ NovaKitV2 ${joined('از')} -`],
    ['بخش CI: ۴۰ تست قبول شد.', `.${joined('تست قبول شد')} ۴۰ :CI ${joined('بخش')} -`],
    ['سهم Nova (۳ از ۵) است، با N = ۵۰: ۲ برابر.', `.${joined('برابر')} ۲ :۵۰ = N ${joined('با')} ،${joined('است')} (۵ ${joined('از')} ۳) Nova ${joined('سهم')} -`],
    ['حجم ۱۲ MB است', `${joined('است')} MB ۱۲ ${joined('حجم')} -`],
  ];
  for (const [text, line] of cases) {
    const { linux, windows } = both(text);
    assert.equal(linux.trim(), line);
    assert.equal(windows, linux);
  }
});

test('Claude Code on Windows: a direction mark it applied before a number and then dropped keeps its effect', () => {
  for (const digits of ['۲٫۴ تا ۲٫۸', '2.4 تا 2.8']) {
    const text = `از روش Atlas ${RLM}${digits} برابر کمتر است.`;
    const [first, last] = digits.split(' تا ');
    const line = `.${joined('برابر کمتر است')} ${last} ${joined('تا')} ${first} Atlas ${joined('از روش')} -`;
    assert.equal(both(text).windows.trim(), line);
    assert.equal(both(text, 80, truthOf([text])).windows.trim(), line);
  }
  const start = both(`Atlas ${RLM}2.4 تا 2.8 برابر کمتر است.`).windows.trim();
  assert.equal(start, `.${joined('برابر کمتر است')} 2.8 ${joined('تا')} 2.4 Atlas -`);
});

test('numbers in Latin digits and English sentences keep their order next to English words', () => {
  const cases = [
    ['کارت GPU 1 آزاد و Windows 11 نصب است.', `.${joined('نصب است')} Windows 11 ${joined('آزاد و')} GPU 1 ${joined('کارت')} -`],
    ['مقدار P کمتر است (it should be ۳/۴ here). تمام شد.', `(it should be ۳/۴ here)`],
    ['بند T۲ و مدل ۷B و GPT-۴ آماده است', `GPT-۴ ${joined('و')} ۷B ${joined('و مدل')} T۲`],
  ];
  for (const [text, part] of cases) {
    const { linux, windows } = both(text);
    assert.ok(linux.includes(part), linux);
    assert.equal(windows, linux);
  }
});

test('a number written into an English word, and a range or size in front of one, stay whole', () => {
  const cases = [
    ['مدل 4-bit است', '4-bit'], ['فایل 03_notes.pdf آماده است', '03_notes.pdf'], ['بند 12(b) است', '12(b)'],
    ['قیمت $1.99/lb است', '$1.99/lb'], ['قیمت ($3.00/lb) است', '($3.00/lb)'], ['دمای 25°C است', '25°C'], ['بودجه $40K است', '$40K'],
    ['ساعت 3-4 PM است', '3-4 PM'], ['حافظه 2×32 GB است', '2×32 GB'], ['کد 10-2040 Beta Office است', '10-2040 Beta Office'],
  ];
  for (const [text, whole] of cases) {
    const { linux } = both(text);
    assert.ok(linux.includes(` ${whole} `), linux);
    const known = both(`${text} و این جمله در فایل هست`, 80, truthOf([`${text} و این جمله در فایل هست`]));
    assert.equal(known.windows, known.linux, text);
  }
  const many = 'مدل 4-bit و فایل 03_notes.pdf و بند 12(b) با قیمت $1.99/lb و دمای 25°C ثبت شد.';
  const known = both(many, 100, truthOf([many]));
  assert.ok(known.linux.includes(' 4-bit ') && known.linux.includes(' 03_notes.pdf '), known.linux);
  assert.equal(known.windows, known.linux);
});

test('dates, phone numbers and signed numbers in a Persian line read as they are written', () => {
  const cases = [
    ['مهلت 2030-04-15 و تلفن (212) 555-1234 است.', ['2030-04-15', '(212) 555-1234']],
    ['سود -1.25% و قیمت $99.99 شد، بین 2001-2015.', ['-1.25%', '$99.99', '2001-2015']],
    [`سود \u200e+2.5% و قیمت \u200e$200 در ماه است.`, ['+2.5%', '$200']],
  ];
  for (const [text, parts] of cases) {
    const { linux, windows } = both(text);
    const known = both(text, 80, truthOf([text]));
    for (const part of parts) for (const row of [linux, windows, known.windows]) assert.ok(row.includes(part), `${part} in ${row}`);
    assert.equal(known.windows, linux);
  }
});

test('an item of a nested list that starts with an English word keeps its letter at the right margin', () => {
  const rows = ['● فهرست کارها:', '  - بخش اول:', '    a. Atlas Nova؛', '    b. آزمون Atlas تا نیمه شب؛', '    c. T5 و T6 تا فردا.', '    iv. Beta'];
  const draw = (f) => [rows.map((r, y) => {
    const [, head, text] = /^(\s*(?:\S+\s+)?)(.*)$/.exec(r);
    return `${cup(y + 1, 1)}${head}${f(text)}`;
  }).join('')];
  const linux = screen(relayed(draw((t) => t), 60, 8), 60, 8);
  const windows = screen(relayed(draw(claudeShown), 60, 8, { visual: true }), 60, 8);
  assert.equal(linux.row(3).trim(), '؛Atlas Nova .a');
  assert.equal(linux.row(5).trim(), `.${joined('تا فردا')} T6 ${joined('و')} T5 .c`);
  assert.equal(linux.row(6).trim(), 'Beta .iv');
  for (const y of [3, 4, 5, 6]) {
    assert.equal(linux.row(y).length, linux.row(4).length);
    assert.equal(windows.row(y), linux.row(y));
  }
});

test('a name at the start of a list item keeps the sign in front of it', () => {
  for (const [name, text] of [['/start', '/start کار می کند.'], ['--fast', '--fast را گذاشتم.'], ['@nova', '@nova نوشت.'], ['.NET', '.NET نصب است.']]) {
    assert.ok(both(text).linux.endsWith(` ${name} -`), both(text).linux);
  }
});

test('where the terminal takes them, each right-to-left glyph is sent with a left-to-right mark after it and nothing else changes', () => {
  const input = `${cup(1, 1)}سلام 12 ok (پوشه)`;
  const out = relayed([input], 30, 2, { ltrMarks: true }).toString('utf8');
  const marked = (word) => [...joined(word)].map((c) => `${c}\u200e`).join('');
  assert.ok(out.includes(marked('سلام')), JSON.stringify(out));
  assert.ok(out.includes(marked('پوشه')), JSON.stringify(out));
  assert.ok(!/[0-9a-z()\s]\u200e/.test(out), JSON.stringify(out));
  const plain = relayed([input], 30, 2).toString('utf8');
  assert.ok(!plain.includes('\u200e'));
  assert.equal(out.replace(/\u200e/g, ''), plain);
  assert.equal(screen(out, 30, 2).row(1), screen(plain, 30, 2).row(1));
});

test('where the console counts each mark as a column, a row that would pass the width is sent without its marks', () => {
  const mark = '\u064b';
  const rtl = `${cup(1, 1)}مثلا${mark} خوب است`;
  const kept = relayed([rtl], 30, 2).toString('utf8');
  const bare = relayed([rtl], 30, 2, { stripOverflowMarks: true }).toString('utf8');
  assert.ok(kept.includes(mark));
  assert.ok(!bare.includes(mark));
  assert.equal(screen(bare, 30, 2).row(1), screen(kept, 30, 2).row(1).split(mark).join(''));
  const short = `${cup(1, 1)}cafe\u0301 ok`;
  assert.ok(relayed([short], 30, 2, { stripOverflowMarks: true }).toString('utf8').includes('\u0301'));
  assert.ok(relayed([rtl], 30, 2, { stripOverflowMarks: true, markCells: true }).toString('utf8').includes(mark));
});

const claudeRow = (s) => {
  const cps = [...s.replace(/\u200c/g, '')].map((c) => c.codePointAt(0));
  return visualOrder(resolveLevels(cps, paragraphLevel(cps), { glue: false })).map((k) => String.fromCodePoint(cps[k])).join('');
};

const truthOf = (texts, saved = () => true) => {
  const corpus = texts.map(signature).join('\n');
  const forms = texts.map(shape).join('\n');
  return {
    version: 1,
    refresh: () => false,
    halves: () => null,
    knows: (t) => {
      if (!saved()) return null;
      const s = signature(t);
      if (s.length < 8) return null;
      return !corpus.includes(s) ? 0 : forms.includes(shape(t)) ? 2 : 1;
    },
  };
};

test('Claude Code on Windows: a line whose two readings look the same is drawn from the text Claude saved', () => {
  const lines = [
    '2. Alpha Model X-100: 155 در فروشگاه شمال، یا 160 در فروشگاه جنوب',
    'سفارش را در فروشگاه شمال ثبت کردم و فاکتور را Beta Store فرستاد',
  ];
  for (const line of lines) {
    const linux = screen(relayed([`${cup(1, 1)}  ${line}`], 80, 3), 80, 3).row(1);
    const bytes = `${cup(1, 1)}  ${claudeRow(line)}`;
    const guessed = screen(relayed([bytes], 80, 3, { visual: true }), 80, 3).row(1);
    const known = screen(relayed([bytes], 80, 3, { visual: true, truth: truthOf([line]) }), 80, 3).row(1);
    assert.equal(known, linux, line);
    if (line.startsWith('2.')) assert.notEqual(guessed, linux);
  }
});

test('Claude Code on Windows: lines drawn before Claude saved its answer are drawn again once it is saved', () => {
  const line = '2. Alpha Model X-100: 155 در فروشگاه شمال، یا 160 در فروشگاه جنوب';
  let saved = false;
  const truth = truthOf([line], () => saved);
  truth.refresh = () => saved && truth.version++ === 1;
  const r = new Relay({ cols: 80, rows: 3, visual: true, truth });
  const before = Buffer.concat([r.push(Buffer.from(`${cup(1, 1)}  ${claudeRow(line)}`, 'utf8')), r.tick()]);
  assert.equal(r.refreshTruth(), false);
  saved = true;
  assert.equal(r.refreshTruth(), true);
  const after = r.tick();
  const linux = screen(relayed([`${cup(1, 1)}  ${line}`], 80, 3), 80, 3).row(1);
  assert.notEqual(screen(before, 80, 3).row(1), linux);
  assert.equal(screen(Buffer.concat([before, after]), 80, 3).row(1), linux);
  assert.equal(r.refreshTruth(), false);
});

test('Claude Code on Windows: an item of a nested list keeps the letter Claude gives it in front, and its text in order', () => {
  const text = 'متن آزمایشی برای فهرست ETD در این بخش است.';
  const linux = screen(relayed([`${cup(1, 1)}     a. ${text}`], 60, 3), 60, 3).row(1);
  const known = screen(relayed([`${cup(1, 1)}     a. ${claudeRow(text)}`], 60, 3, { visual: true, truth: truthOf([`1. ${text}`]) }), 60, 3).row(1);
  assert.equal(known, linux);
  assert.ok(linux.trimEnd().endsWith('.a'), linux);
});

const HALF = '\u200c';
const shown = (words) => joined(words).replaceAll(HALF, '');
const stripped = (s) => s.replaceAll(HALF, '');

test('the arrows at the ends of a scrollbar stay in its column beside Persian text', () => {
  const edge = '─'.repeat(31);
  const draw = (bar, visual) => [`${cup(1, 1)}╭${edge}╮`, ...['خط اول', 'خط دوم', 'خط سوم', 'خط چهارم']
    .map((l, y) => `${cup(y + 2, 1)}│ ${visual ? [...l].reverse().join('') : l}${cup(y + 2, 30)}${bar[y]}${cup(y + 2, 33)}│`), `${cup(6, 1)}╰${edge}╯`];
  for (const visual of [false, true]) {
    for (const bar of ['↑┃│↓', '↑││↓', '▲██▼']) {
      const t = screen(relayed(draw([...bar], visual), 34, 7, { visual }), 34, 7);
      for (let y = 1; y <= 4; y++) {
        assert.equal(t.row(y + 1)[29], bar[y - 1], t.row(y + 1));
        assert.equal(t.row(y + 1).indexOf(joined('خط')), 26, t.row(y + 1));
      }
    }
  }
  const alone = screen(relayed([`${cup(1, 1)}  متن آزمایشی${cup(1, 30)}↓`], 30, 2), 30, 2).row(1);
  assert.equal(alone[29], '↓');
  assert.ok(alone.includes(joined('متن آزمایشی')));
  const arrow = screen(relayed([`${cup(1, 1)}  از اینجا ↓ ببین`], 30, 2), 30, 2).row(1);
  assert.ok(arrow.includes(`${joined('ببین')} ↓ ${joined('از اینجا')}`), arrow);
});

const sideChat = ({ cols = 60, question = 'الان چطوره؟', answer, tabs = '', bar = '', typed = '', docked = 0, plain = stripped }) => {
  const left = docked;
  const right = docked ? cols : cols - 1;
  const rows = [...(tabs ? [tabs] : []), `❯ \x01${question}`, '', ...answer.map((l) => plain(l)), '↓ 9 more', '─'.repeat(right - left - 4), `❯ ${typed || 'Ask a side question ⏎'}`, '  esc to go back'];
  const at = (y, x) => cup(y, x + 1);
  const wall = docked ? '' : '│';
  const out = [docked ? `${at(1, left)}│${at(1, right - 2)}✕` : `${at(1, left)}╭${'─'.repeat(right - left - 3)}✕─╮`];
  rows.forEach((l, i) => {
    const y = i + 2;
    const body = l.includes('\x01') ? `${ESC}[48;2;50;50;50m${l.replace('\x01', '').padEnd(right - left - (docked ? 4 : 5))}${ESC}[0m` : l;
    out.push(`${at(y, left)}│ ${body}`);
    if (wall) out.push(`${at(y, right)}${wall}`);
    const k = i < rows.length - 4 ? bar[i] : '';
    if (k) out.push(`${at(y, right - (docked ? 2 : 3))}${k}`);
  });
  if (!docked) out.push(`${at(rows.length + 2, left)}╰${'─'.repeat(right - left - 1)}╯`);
  return { bytes: frame(out.join('') + at(rows.length, left + 4)), height: rows.length + 3 };
};

test('the side chat, whose half-spaces Claude drops, is drawn with them and like a screen of its own', () => {
  const answer = [`● این پنجره${HALF}ی کناری باز می${HALF}شود.`, '', `  - کتاب${HALF}ها و Atlas به${HALF}روز`, `    می${HALF}شوند.`];
  const { bytes, height } = sideChat({ answer, question: 'چطوری میشه پنجرهی تازه باز کرد' });
  const t = screen(relayed([bytes], 60, height), 60, height);
  const line = (y) => t.row(y).slice(1, 59).trimEnd();
  assert.equal(line(4).trim(), `.${shown(`این پنجره${HALF}ی کناری باز می${HALF}شود`)} ●`);
  assert.equal(line(6).trim(), `${shown(`به${HALF}روز`)} Atlas ${shown(`کتاب${HALF}ها و`)} -`);
  assert.equal(line(7).trim(), `.${shown(`می${HALF}شوند`)}`);
  assert.equal(line(6).length, line(4).length - 2);
  assert.equal(line(7).length, line(4).length - 4);
  assert.ok(line(2).includes(joined('چطوری میشه پنجرهی تازه باز کرد')), line(2));
  const two = sideChat({ answer, tabs: ` چی میشه  ${ESC}[7m پنجرهی تازه ${ESC}[0m` });
  const tabs = screen(relayed([two.bytes], 60, two.height), 60, two.height);
  assert.ok(tabs.row(2).includes(joined('چی میشه')) && tabs.row(2).includes(joined('پنجرهی تازه')), tabs.row(2));
  assert.equal(tabs.row(5), t.row(4));
  const kept = sideChat({ answer, plain: (l) => l });
  const same = screen(relayed([kept.bytes], 60, kept.height), 60, kept.height);
  assert.ok(same.row(4).includes(shown(`پنجره${HALF}ی`)));
  const other = sideChat({ answer: [`● پنجره${HALF}ی تازه`, 'میشه'], plain: (l) => l });
  assert.ok(screen(relayed([other.bytes], 60, other.height), 60, other.height).row(5).includes(joined('میشه')));
});

test('the side chat does not move when its scrollbar comes and goes, and its arrows stay with the bar', () => {
  const answer = [`● این پنجره${HALF}ی کناری`, '  - مورد اول', '  - مورد دوم'];
  for (const docked of [0, 20]) {
    const still = sideChat({ answer, docked });
    const over = sideChat({ answer, docked, bar: '↑┃││↓' });
    const r = new Relay({ cols: 60, rows: still.height });
    const t = new Terminal(60, still.height);
    const step = (bytes) => { t.push(Buffer.concat([r.push(Buffer.from(bytes, 'utf8')), r.tick()])); return t.scr.map(text); };
    const before = step(still.bytes);
    const x = docked ? 58 : 56;
    const hover = step(over.bytes);
    [...'↑┃││↓'].forEach((c, i) => {
      assert.equal(hover[i + 1][x], c);
      assert.equal(hover[i + 1].slice(0, x).trimEnd(), before[i + 1].slice(0, x).trimEnd());
    });
    const after = step([2, 3, 4, 5, 6].map((y) => `${cup(y, x + 1)} `).join(''));
    assert.deepEqual(after, before);
  }
});

test('beside a docked window the chat keeps its indents, and only the window gets half-spaces back', () => {
  const { bytes, height } = sideChat({ cols: 80, docked: 40, answer: [`● پنجره${HALF}ی تازه`] });
  const full = 'یک خط بلند که همه پهنای گفتگو را پر می کند';
  const chat = `${cup(1, 1)}● فهرست میشه${cup(2, 1)}  - مورد اول${cup(3, 1)}    ادامه مورد${cup(6, 1)}${full.slice(0, 40)}`;
  const t = screen(relayed([chat, bytes], 80, height), 80, height);
  const edge = (y) => t.row(y).slice(0, 40).trimEnd().length;
  assert.ok(t.row(1).startsWith(`${' '.repeat(edge(1) - joined('● فهرست میشه').length)}${joined('فهرست میشه')} ●`), t.row(1));
  assert.equal(edge(2), edge(1) - 2);
  assert.equal(edge(3), edge(1) - 4);
  assert.ok(t.row(4).includes(shown(`پنجره${HALF}ی`)), t.row(4));
  assert.equal(t.row(6).slice(0, 41), `${joined(full.slice(0, 40))}│`);
  assert.equal(t.row(1)[39], ' ');
});

test('Claude Code on Windows: half-spaces come from the text Claude saved, and from known words until then', () => {
  const line = `ربات${HALF}چک هر شب پنجره${HALF}ی تازه را باز می${HALF}کند و نامهربان نیست`;
  const row = stripped(line);
  const at = [...line].reduce((s, c) => (c === HALF ? { n: s.n, out: [...s.out, s.n - 1] } : { n: s.n + 1, out: s.out }), { n: 0, out: [] }).out;
  const truth = { ...truthOf([line]), halves: (t) => (t.includes(row) ? at.map((i) => i + t.indexOf(row)) : null) };
  const draw = (truth, bytes = `${cup(1, 1)}  ${claudeRow(line)}${cup(5, 1)}`) => screen(relayed([bytes], 80, 5, { visual: true, truth }), 80, 5);
  assert.equal(draw(truth).row(1), screen(relayed([`${cup(1, 1)}  ${line}`], 80, 5), 80, 5).row(1));
  assert.ok(draw(null).row(1).includes(shown(`هر شب پنجره${HALF}ی تازه را باز می${HALF}کند و نامهربان نیست`)));
  assert.ok(draw(null).row(1).includes(joined('رباتچک')));
  const atCursor = `${cup(1, 1)}  ${claudeRow(line)}`;
  assert.equal(draw(truth, atCursor).row(1), draw(truth).row(1));
  assert.ok(draw(null, atCursor).row(1).includes(joined('پنجرهی')));
  const r = new Relay({ cols: 80, rows: 5, visual: true });
  const left = Buffer.concat([r.push(Buffer.from(atCursor, 'utf8')), r.tick(), r.push(Buffer.from(cup(5, 1), 'utf8')), r.tick()]);
  assert.equal(screen(left, 80, 5).row(1), draw(null).row(1));
  const typed = 'میشه این پنجرهی کناری را ببینی';
  const rule = '─'.repeat(80);
  assert.ok(draw(null, `${cup(1, 1)}${rule}${cup(2, 1)}❯ ${claudeRow(typed)}${cup(3, 1)}${rule}${cup(2, 20)}`).row(2).includes(joined(typed)));
  assert.ok(draw(null, `${cup(1, 1)}${ESC}[48;2;50;50;50m❯ ${claudeRow(typed)}${ESC}[0m${cup(5, 1)}`).row(1).includes(joined(typed)));
});

test('text selected on Windows is copied with the half-spaces it is drawn with', () => {
  const line = `متن نرم${HALF}افزار می${HALF}ماند`;
  const r = new Relay({ cols: 40, rows: 2, visual: true });
  r.push(Buffer.from(`${cup(1, 1)}  ${claudeRow(line)}${cup(2, 1)}`, 'utf8'));
  r.tick();
  r.select([0, 39], [0, 0]);
  assert.equal(r.selectedText().trim(), line);
});

const RLI = '\u2067';
const PDI = '\u2069';
const BEL = '\x07';

test('a Persian tab title reads right to left in a tab bar that lays titles out left to right', () => {
  const title = 'راهنمای نصب برنامه در Linux';
  const fixed = `${ESC}]0;✳ ${RLI}${title}${PDI}${BEL}`;
  assert.equal(relayed([`${ESC}]0;✳ ${title}${BEL}`], 40, 5).toString('utf8'), fixed);
  assert.equal(relayed([`${ESC}]0;✳ ${title}${BEL}`], 40, 5, { visual: true }).toString('utf8'), fixed);
  const r = new Relay({ cols: 40, rows: 5 });
  const bytes = Buffer.from(`ab${ESC}]0;✳ ${title}${ESC}\\cd`, 'utf8');
  const out = Buffer.concat([...bytes].map((b) => r.push(Buffer.from([b]))).concat([r.tick()]));
  assert.equal(out.toString('utf8'), `ab${ESC}]0;✳ ${RLI}${title}${PDI}${ESC}\\cd`);
  assert.equal(relayed([`x${ESC}]2;◐ ${title}`, `${BEL}y`], 40, 5).toString('utf8'), `x${ESC}]2;◐ ${RLI}${title}${PDI}${BEL}y`);
  assert.equal(relayed([`${ESC}]1;گزارش ماهانه${BEL}`], 40, 5).toString('utf8'), `${ESC}]1;${RLI}گزارش ماهانه${PDI}${BEL}`);
});

test('a tab title is turned only when it reads right to left, as a line on screen would', () => {
  assert.equal(titleText('✳ راهنمای نصب برنامه در Linux'), `✳ ${RLI}راهنمای نصب برنامه در Linux${PDI}`);
  assert.equal(titleText('* Linux راهنمای نصب برنامه'), `* ${RLI}Linux راهنمای نصب برنامه${PDI}`);
  assert.equal(titleText('✳ 2 فایل جدید'), `✳ ${RLI}2 فایل جدید${PDI}`);
  for (const same of ['✳ Alpha-100 local coding agent harness', '✳ Fix the شمال label', `✳ ${RLI}گزارش${PDI}`, '✳ ', '']) assert.equal(titleText(same), same);
});

test('other string sequences pass through as they come, Persian or not', () => {
  for (const chunks of [
    [`${ESC}]8;;https://example.com/شمال${ESC}\\link${ESC}]8;;${ESC}\\`],
    [`${ESC}]633;E;echo سلام دنیا;abc${BEL}ok`],
    [`${ESC}]1`, `0;?${BEL}`],
    [`${ESC}]0;سلام دنیا`, `\x18ok`],
    [`${ESC}]0;${'x'.repeat(9000)}سلام`, `${BEL}`],
    [`${ESC}Pq#0;سلام${ESC}\\`],
  ]) {
    assert.equal(relayed(chunks, 40, 5).toString('utf8'), chunks.join(''));
  }
});

test('Claude Code on Windows: a table row that starts with an English cell keeps its Persian and number cells in their columns', () => {
  const cells = [['Plan', 'توضیح', '2024', '2025'], ['Basic', 'طرح ساده (ماهانه)', '12.50% / 3.25%', '8.75% / 1.50%'], ['Pro', 'میانگین سه طرح', '15.00% / 4.10%', '9.20% / 2.05%']];
  const w = cells[0].map((_, i) => Math.max(...cells.map((r) => r[i].length)));
  const line = (l, m, r) => l + w.map((n) => '─'.repeat(n + 2)).join(m) + r;
  const row = (r) => '│' + r.map((c, i) => ` ${c.padEnd(w[i])} `).join('│') + '│';
  const rows = [line('┌', '┬', '┐'), row(cells[0]), line('├', '┼', '┤'), row(cells[1]), line('├', '┼', '┤'), row(cells[2]), line('└', '┴', '┘')];
  const draw = (visual) => rows.map((r, y) => `${cup(y + 1, 1)}  ${visual ? claudeRow(r) : r}`).join('');
  const linux = screen(relayed([draw(false)], 80, 8), 80, 8);
  for (const truth of [null, truthOf(cells.map((r) => `| ${r.join(' | ')} |`))]) {
    const windows = screen(relayed([draw(true)], 80, 8, { visual: true, truth }), 80, 8);
    for (let y = 1; y <= rows.length; y++) assert.equal(windows.row(y), linux.row(y), rows[y - 1]);
  }
  assert.ok(linux.row(4).startsWith('  │ Basic │ '));
  assert.ok(linux.row(4).endsWith(' │ 12.50% / 3.25% │ 8.75% / 1.50% │'));
});

test('Claude Code on Windows: wrapped question and choice lines that start with an English word read right to left without the session file', () => {
  const wrapRows = (text, width) => {
    const rows = [];
    let cur = '';
    for (const word of text.split(' ')) {
      if (!cur) cur = word;
      else if (cur.length + 1 + word.length <= width) cur += ` ${word}`;
      else {
        rows.push(cur.length + 1 <= width ? `${cur} ` : cur);
        cur = word;
      }
    }
    rows.push(cur);
    return rows;
  };
  const question = 'Atlas فهرست کتاب های تازه را از سه فروشگاه می گیرد و هر روز آن ها را مرتب می کند، برای همین نیمی از وقت آن صرف صفحه های قدیمی می شود. این کار را کم کنیم؟';
  const description = 'همه وقت خواندن صرف صفحه های تازه می شود و فهرست کتاب ها در برگه Nova زودتر به روز می شود، ولی صفحه های قدیمی دیگر خوانده نمی شوند.';
  for (const cols of [60, 72]) {
    const lines = (visual) => {
      const v = (s) => (visual ? claudeRow(s) : s.trimEnd());
      const rows = [`  Ask · ${v('صفحه ها')}`, ''];
      for (const r of wrapRows(question, cols - 6)) rows.push(`  │ ${v(r)}`);
      rows.push(`  ❯ 1. ${v('فقط صفحه های تازه')}`);
      for (const r of wrapRows(description, cols - 8)) rows.push(`       ${v(r)}`);
      rows.push('    2. Type something else');
      return rows;
    };
    const draw = (visual) => [frame(lines(visual).map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join(''))];
    const n = lines(false).length + 1;
    const linux = screen(relayed(draw(false), cols, n), cols, n);
    const windows = screen(relayed(draw(true), cols, n, { visual: true }), cols, n);
    assert.match(linux.row(3), / Atlas$/);
    for (let y = 2; y <= n; y++) assert.equal(windows.row(y), linux.row(y), `${cols} columns, row ${y}`);
  }
});

test('a slash command stays in front of the Persian sentence after it, as it is typed, sent, called back and asked aside', () => {
  const said = [
    ['/btw API برای چیست؟', `${joined('چیست؟')} ${joined('برای')} API`],
    ['/btw 2 سؤال میخواهم بپرسم', `${joined('بپرسم')} ${joined('میخواهم')} ${joined('سؤال')} 2`],
    ['/rename API پروژه تازه', `${joined('تازه')} ${joined('پروژه')} API`],
    ['/btw برای چیست؟', `${joined('چیست؟')} ${joined('برای')}`],
  ];
  const typing = (typed, v) => [...typed].map((_, i) => frame(`${cup(2, 1)}${ESC}[2K❯ ${v([...typed].slice(0, i + 1).join(''))}${cup(2, 4 + i)}`));
  for (const [typed, rest] of said) {
    const command = typed.split(' ')[0];
    const line = `${rest} ${command} ❮`;
    const n = [...typed].length;
    for (const visual of [false, true]) {
      const v = (s) => (visual ? claudeShown(s) : s);
      const t = screen(relayed(typing(typed, v), 40, 3, { visual }), 40, 3);
      assert.equal(t.row(2), ' '.repeat(40 - line.length) + line, typed);
      assert.deepEqual(t.cursor, [2, 40 - line.length], typed);
      const tinted = v(typed).replace(command, `${ESC}[38;5;153m${command}${ESC}[39m`);
      const back = screen(relayed([frame(`${cup(2, 1)}${ESC}[2K❯ ${tinted}${cup(2, 3 + n)}`)], 40, 3, { visual }), 40, 3);
      assert.equal(back.row(2), t.row(2), typed);
      const sent = screen(relayed([`${cup(1, 1)}${ESC}[48;5;236m${ESC}[38;5;248m❯ ${ESC}[38;5;231m${v(typed)}${ESC}[39m${' '.repeat(38 - n)}${ESC}[49m${cup(3, 1)}`], 40, 3, { visual }), 40, 3);
      assert.equal(sent.row(1).trim(), line, typed);
      if (command !== '/btw') continue;
      const aside = screen(relayed([frame(`${cup(1, 1)}${'\u2594'.repeat(40)}${cup(2, 1)}  ${v(typed)}${cup(4, 1)}  Esc to close`)], 40, 5, { visual }), 40, 5);
      assert.equal(aside.row(2).trim(), `${rest} ${command}`, typed);
    }
  }
  const folder = 'را ببین src/';
  const end = `src/ ${joined('را ببین')} ❮`;
  for (const visual of [false, true]) {
    const v = (s) => (visual ? claudeShown(s) : s);
    assert.equal(screen(relayed(typing(folder, v), 40, 3, { visual }), 40, 3).row(2).trim(), end);
    assert.equal(screen(relayed([frame(`${cup(2, 1)}${ESC}[2K❯ ${v(folder)}${cup(2, 15)}`)], 40, 3, { visual }), 40, 3).row(2).trim(), end);
    const sent = `${cup(1, 1)}${ESC}[48;5;236m${ESC}[38;5;248m❯ ${ESC}[38;5;231m${v(folder)}${ESC}[39m${' '.repeat(26)}${ESC}[49m${cup(3, 1)}`;
    assert.equal(screen(relayed([sent], 40, 3, { visual, truth: truthOf([folder]) }), 40, 3).row(1).trim(), end);
  }
  assert.equal(screen(relayed([`${cup(1, 1)}❯ /home/me/notes.md را ببین`], 40, 2), 40, 2).row(1), `❯ /home/me/notes.md ${joined('را ببین')}`);
  assert.ok(screen(relayed([`${cup(1, 1)}● /btw API برای چیست؟`], 40, 2), 40, 2).row(1).endsWith('/btw API ●'));
});

test('Claude Code on Windows: an answer typed into a question keeps its order after it wraps and moves up a line', () => {
  const persian = ['این بخش مهم است. ساده و کوتاه ولی کاملا با style رسمی بنویس. نسخه صوتی آن را در shared', 'folder تیم گذاشتم.'];
  const english = ['Atlas را برای همه بخش ها با همین نام در فهرست تازه گذاشتم و', 'همه چیز درست است.'];
  const cols = 7 + [...persian[0]].length + 2;
  const draw = (visual, top, bottom) => {
    const v = (s) => (visual ? claudeShown(s) : s);
    const pointer = `  ${ESC}[38;5;153m❯${ESC}[39m 3. `;
    const rows = bottom === null ? ['  2. گزینه دوم', '     توضیح کوتاه', pointer + v(top)] : ['  2. گزینه دوم', pointer + v(top), `       ${v(bottom)}`];
    const at = cup(3, 8 + [...(bottom ?? top)].length);
    return frame(rows.map((l, i) => `${cup(i + 1, 1)}${ESC}[2K${l}`).join('') + at);
  };
  const shown = (visual, typed, [top, bottom]) => {
    const r = new Relay({ cols, rows: 4, visual });
    if (typed) r.input(Buffer.from(`${top} ${bottom}`));
    const t = screen(Buffer.concat([r.push(Buffer.from(draw(visual, top, null))), r.push(Buffer.from(draw(visual, top, bottom))), r.tick()]), cols, 4);
    return [t.row(2), t.row(3)];
  };
  const linux = shown(false, false, persian);
  assert.ok(linux[0].endsWith(`${joined('این')} .3 ❮`), linux[0]);
  for (const typed of [true, false]) assert.deepEqual(shown(true, typed, persian), linux, `typed ${typed}`);
  assert.deepEqual(shown(true, true, english), shown(false, false, english));
});

test('a Persian paragraph whose first line is mostly an English quotation reads right to left on every line', () => {
  const lines = ['Atlas ثبت شد. سایت نوشت «Thank you. Your request has been received and ', 'saved.» و ایمیل «Atlas Request Received» هم به ایمیل شما رسید.'];
  const draw = (visual) => [lines.map((l, i) => `${cup(i + 1, 1)}${i ? '  ' : '● '}${visual ? claudeShown(l) : l}`).join('') + cup(4, 1)];
  const linux = screen(relayed(draw(false), 80, 4), 80, 4);
  const windows = screen(relayed(draw(true), 80, 4, { visual: true }), 80, 4);
  assert.ok(linux.row(1).endsWith(`${joined('ثبت')} Atlas ●`), linux.row(1));
  assert.ok(linux.row(2).endsWith('«.saved'), linux.row(2));
  for (const y of [1, 2]) assert.equal(windows.row(y), linux.row(y));
  const english = screen(relayed([`${cup(1, 1)}● He wrote «سلام دنیا» in the note and left.`], 80, 2), 80, 2).row(1);
  assert.equal(english, `● He wrote «${joined('سلام دنیا')}» in the note and left.`);
});

test('the tabs of a question keep their order and highlight in the layout of Claude Code 2.1.353, also with one question', () => {
  for (const visual of [false, true]) {
    const fa = (s) => (visual ? rev(s) : s);
    const tabs = screen(relayed([`${cup(1, 1)}  ${ESC}[1mAsk${ESC}[22m ${ESC}[1;7m ${fa('میوه')} ${ESC}[22;27m  ${fa('رنگ')}   Submit${cup(3, 1)}`], 40, 3, { visual }), 40, 3);
    assert.equal(tabs.row(1), `  Ask  ${joined('میوه')}   ${joined('رنگ')}   Submit`, `visual ${visual}`);
    assert.ok([6, 7, 10, 11].every((x) => tabs.term.scr[0].at[x].st.v) && !tabs.term.scr[0].at[14].st.v);
    const one = screen(relayed([`${cup(1, 1)}  ${ESC}[1mAsk${ESC}[22m${ESC}[38;5;248m · ${ESC}[39m${fa('میوه')}${cup(3, 1)}`], 40, 3, { visual }), 40, 3);
    assert.equal(one.row(1), `  Ask · ${joined('میوه')}`, `visual ${visual}`);
  }
});

test('Claude Code on Windows: the answers listed before Submit read as on Linux', () => {
  const row = (visual) => [`${cup(1, 1)}  ${ESC}[1m${visual ? rev('میوه:') : 'میوه:'}${ESC}[22m  ${ESC}[38;5;248mNot answered${ESC}[39m${cup(3, 1)}`];
  const linux = screen(relayed(row(false), 40, 3), 40, 3).row(1);
  assert.ok(linux.endsWith(`Not answered  :${joined('میوه')}`), linux);
  assert.equal(screen(relayed(row(true), 40, 3, { visual: true }), 40, 3).row(1), linux);
});

test('Claude Code on Windows: a number stays in its own column after a cell that starts with an English word and a Persian plural ending', () => {
  const cells = [['مورد', 'مقدار'], ['appهای تازه', '14.2'], ['GPUها', '24 GB'], ['fileهای قدیمی', '۱۲٫۵'], ['نسخه اصلی', '15.0']];
  const w = cells[0].map((_, i) => Math.max(...cells.map((r) => [...r[i]].length)));
  const line = (l, m, r) => l + w.map((n) => '─'.repeat(n + 2)).join(m) + r;
  const row = (r) => '│' + r.map((c, i) => ` ${c}${' '.repeat(w[i] - [...c].length)} `).join('│') + '│';
  const rows = [line('┌', '┬', '┐'), row(cells[0]), line('├', '┼', '┤')];
  cells.slice(1).forEach((r, k) => rows.push(row(r), line(...(k < cells.length - 2 ? ['├', '┼', '┤'] : ['└', '┴', '┘']))));
  const draw = (visual) => rows.map((r, y) => `${cup(y + 1, 1)}  ${visual ? claudeRow(r) : r}`).join('');
  const n = rows.length + 1;
  const linux = screen(relayed([draw(false)], 60, n), 60, n);
  for (const truth of [null, truthOf(cells.map((r) => `| ${r.join(' | ')} |`))]) {
    const windows = screen(relayed([draw(true)], 60, n, { visual: true, truth }), 60, n);
    for (let y = 1; y <= rows.length; y++) assert.equal(windows.row(y), linux.row(y), rows[y - 1]);
  }
  assert.ok(linux.row(4).endsWith(`${joined('های تازه')}app │ 14.2  │`), linux.row(4));
  assert.ok(linux.row(6).endsWith(` ${joined('ها')}GPU │ 24 GB │`), linux.row(6));
  assert.ok(linux.row(8).endsWith(`${joined('های قدیمی')}file │ ۱۲٫۵  │`), linux.row(8));
});

test('Claude Code on Windows: a number after an English word with a Persian plural ending stays at the end, as it is typed and in a side chat', () => {
  const moved = ['appهای تازه: 14.2', 'GPUهای ما: 24 GB', 'GPUها ۲', `app${HALF}های تازه: ۱۴٫۲`];
  const kept = ['S20 و S21 هر دو آماده اند.', 'D1 در برنامه نیست.', 'GPT4 خوب است.', 'X100 با قیمت $9.99 رسید.'];
  for (const text of [...moved, ...kept]) {
    for (const truth of [null, truthOf([`- ${text}`])]) {
      const { linux, windows } = both(text, 60, truth);
      assert.equal(stripped(windows), stripped(linux), text);
    }
  }
  assert.ok(both('GPUها ۲').linux.endsWith(`۲ ${joined('ها')}GPU -`), both('GPUها ۲').linux);
  assert.ok(both('S20 و S21 هر دو آماده اند.').linux.endsWith(`S21 ${joined('و')} S20 -`));
  const typing = (typed, v) => [...typed].map((_, i) => frame(`${cup(2, 1)}${ESC}[2K❯ ${v([...typed].slice(0, i + 1).join(''))}${cup(2, 4 + i)}`));
  for (const typed of ['GPUها 2', 'appهای تازه: 14.2']) {
    const linux = screen(relayed(typing(typed, (s) => s), 40, 3), 40, 3).row(2);
    assert.ok(linux.endsWith(`GPU ❮`) || linux.endsWith(`app ❮`), linux);
    for (const keys of [true, false]) {
      const r = new Relay({ cols: 40, rows: 3, visual: true });
      if (keys) r.input(Buffer.from(typed));
      const t = screen(Buffer.concat([...typing(typed, claudeShown).map((f) => r.push(Buffer.from(f))), r.tick()]), 40, 3);
      assert.equal(t.row(2), linux, `${typed} typed ${keys}`);
    }
  }
  const answer = (v) => [`● ${v('GPUها ۲')}`, `  - ${v('appهای تازه: 14.2')}`];
  const side = (visual) => {
    const { bytes, height } = sideChat({ answer: answer(visual ? claudeShown : (s) => s) });
    const t = screen(relayed([bytes], 60, height, { visual }), 60, height);
    return [t.row(4), t.row(5)];
  };
  assert.ok(side(false)[0].includes(`۲ ${joined('ها')}GPU ●`), side(false)[0]);
  assert.deepEqual(side(true), side(false));
});
