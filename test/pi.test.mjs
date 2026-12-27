import test from 'node:test';
import assert from 'node:assert/strict';
import { Relay, titleText } from '../src/relay.mjs';
import { inputPath } from '../src/pointer.mjs';
import { preShapeArabic } from '../src/shaping.mjs';
import { isPi } from '../src/pi.mjs';
import { piOrNot } from '../src/tui.mjs';

const ESC = '\x1b';
const END = `${ESC}[0m${ESC}]8;;\x07`;
const LIT = `${ESC}[7m`;
const DIM = `${ESC}[27m`;
const PAPER = `${ESC}[48;2;23;42;84m`;
const LINE = '\u2500';
const BAR = '\u2502';
const THUMB = '\u2503';
const HALF = '\u200c';
const COLS = 60;

const bare = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\]8;;\x07/g, '');
const width = (s) => [...bare(s).replace(/[\u200c\u200e\u064b-\u0654]/g, '')].length;
const joined = (word) => [...preShapeArabic(word)].reverse().join('');
const pad = (s, cols = COLS) => s + ' '.repeat(Math.max(0, cols - width(s)));
const place = (y, s) => `${ESC}[${y + 1};1H${ESC}[2K${s}${END}`;
const caret = ([y, x]) => `${ESC}[${y + 1};${x + 1}H`;
const frame = (rows, at = [rows.length - 1, 0]) => `${ESC}[?2026h${rows.map((s, y) => (s === null ? '' : place(y, s))).join('')}${caret(at)}${ESC}[?25l${ESC}[?2026l`;
const rule = (cols = COLS) => LINE.repeat(cols);
const barred = (s, sign = BAR, cols = COLS) => `${pad(s, cols).slice(0, -1)}${END}${ESC}[90m${sign}${ESC}[39m`;
const over = (s, x, note, cols = COLS) => {
  const line = pad(s, cols);
  return `${line.slice(0, x)}${END}${note}${END}${line.slice(x + width(note))}`;
};

function pi({ cols = COLS, rows = 20, ...more } = {}) {
  const r = new Relay({ cols, rows, pi: true, ...more });
  const view = new Relay({ cols, rows, pi: false });
  view._flush = () => '';
  const show = (bytes) => view.push(Buffer.from(bytes));
  const draw = (list, at) => {
    show(r.push(Buffer.from(frame(list, at), 'utf8')));
    show(r.tick());
  };
  const row = (y) => view.scr[y].ch.join('').replace(/\u200e/g, '');
  return { r, view, draw, row, shown: (y) => row(y).trim(), all: (n) => Array.from({ length: n }, (_, y) => row(y)) };
}

const right = (line) => line.length - line.trimEnd().length;

test('Pi: a Persian quote carries its bar on the right, on every line of the quote, and an English quote on the left', () => {
  const p = pi();
  p.draw([
    pad(` ${BAR} نقل${HALF}قول فارسی`),
    pad(` ${BAR}`),
    pad(` ${BAR} - مورد اول`),
    pad(` ${BAR} - Central Park`),
    pad(` ${BAR}`),
    pad(` ${BAR} ${BAR} نقل${HALF}قول تو در تو`),
    pad(''),
    pad(` ${BAR} An English quote`),
    pad(` ${BAR}`),
    pad(` ${BAR} Second paragraph`),
  ]);
  for (const y of [0, 1, 2, 3, 4, 5]) assert.equal(p.row(y)[COLS - 2], BAR, `line ${y}: ${p.row(y)}`);
  assert.equal(p.shown(1), BAR);
  assert.equal(p.shown(3), `Central Park - ${BAR}`);
  assert.equal(p.row(5).slice(-4), `${BAR} ${BAR} `);
  assert.equal(p.shown(7), `${BAR} An English quote`);
  for (const y of [7, 8, 9]) assert.equal(p.row(y)[1], BAR);
});

test('Pi: a table and a box keep their lines where they are', () => {
  const p = pi();
  const table = [` \u250c${LINE.repeat(8)}\u252c${LINE.repeat(6)}\u2510`, ` ${BAR} نام    ${BAR} 57.8 ${BAR}`, ` \u2514${LINE.repeat(8)}\u2534${LINE.repeat(6)}\u2518`];
  const box = [` \u256d${LINE.repeat(6)}`, ` ${BAR} متن کوتاه`, ` ${BAR}`, ` \u2570${LINE.repeat(6)}`];
  p.draw([...table, '', ...box].map((s) => pad(s)));
  assert.deepEqual([...p.row(1)].flatMap((c, x) => (c === BAR ? [x] : [])), [1, 10, 17]);
  assert.equal(p.row(5)[1], BAR);
  assert.equal(p.row(6)[1], BAR);
});

test('Pi: the scrollbar comes and goes without moving a line', () => {
  const full = ` ${'سلام '.repeat(12).slice(0, COLS - 2)}`;
  const lines = [' راهنمای نصب:', ' 1. فایل را باز کنید', ' 2. Fast Mode', full, ' Docker', '   - Large files (بیشتر از 2 GB)', ` ${BAR} نقل${HALF}قول`, ` ${BAR}`, ' An English line'];
  assert.equal(width(full), COLS - 1);
  const p = pi();
  p.draw(lines.map((s) => pad(s)));
  const before = p.all(lines.length).map((s) => s.slice(0, -1));
  for (const sign of [BAR, THUMB, '\u2588']) {
    p.draw(lines.map((s, y) => barred(s, y % 3 ? BAR : sign)));
    const now = p.all(lines.length);
    assert.deepEqual(now.map((s) => s.slice(0, -1)), before);
    assert.deepEqual(now.map((s) => s.at(-1)), lines.map((_, y) => (y % 3 ? BAR : sign)));
  }
  p.draw(lines.map((s) => pad(s)));
  assert.deepEqual(p.all(lines.length).map((s) => s.slice(0, -1)), before);
});

test('Pi: the scrollbar keeps its column beside a line whose emoji Pi counts wider than the terminal does', () => {
  const p = pi();
  const line = ' نسخهٔ تازه \u26a0\ufe0f آماده است';
  p.draw([pad(line)]);
  const before = p.row(0);
  const cut = pad(line).slice(0, -2);
  p.draw([`${cut}${END}${THUMB}`]);
  assert.equal(p.row(0).trimEnd().at(-1), THUMB);
  assert.equal(p.row(0).slice(0, -2), before.slice(0, -2));
});

test('Pi: a note on top of a Persian line stays whole and in its place, and the line does not move', () => {
  const p = pi();
  const line = ' این خط فارسی تا آخر پر است و Docker هم در آن آمده است ببین';
  p.draw([pad(line)]);
  const before = p.row(0);
  p.draw([over(line, COLS - 9, `${LIT} Copied! ${DIM}`)]);
  assert.equal(p.row(0).slice(-9), ' Copied! ');
  assert.equal(p.row(0).slice(0, COLS - 9), before.slice(0, COLS - 9));
  p.draw([pad(line)]);
  assert.equal(p.row(0), before);
  const pill = ' \u2193 Jump to latest message ';
  const x = Math.floor((COLS - pill.length) / 2);
  const q = pi();
  q.draw([pad(''), over(' متن', x, `${PAPER}${pill}`)]);
  assert.equal(q.row(1).slice(x, x + pill.length), pill);
  assert.equal(q.row(1).slice(-5), ` ${joined('متن')} `);
});

test('Pi: the search box stays in its corner over Persian lines, and the lines read on beside it', () => {
  const p = pi();
  const [a, b] = [30, 58];
  const box = [`\u250c${LINE.repeat(26)}\u2510`, `${BAR} نسخه${LIT} ${DIM}${' '.repeat(15)} 1/4 ${BAR}`, `\u2514${LINE.repeat(26)}\u2518`];
  assert.equal(width(box[1]), b - a);
  p.draw([pad(''), over(' راهنمای نصب', a, box[0]), over(' این برنامه برای کار', a, box[1]), over(' متن سوم', a, box[2])], [2, a + 6]);
  assert.deepEqual([1, 3].map((y) => p.row(y).slice(a, b)), [box[0], box[2]]);
  assert.equal(p.row(2).slice(a, b), `${BAR} 1/4 ${' '.repeat(16)}${joined('نسخه')} ${BAR}`);
  assert.equal(p.row(1).slice(0, a), ` ${joined('راهنمای نصب')} `.padStart(a));
  assert.equal(p.row(3).slice(0, a), ` ${joined('متن سوم')} `.padStart(a));
  const typed = p.r.input(Buffer.from(`${ESC}[D`)).toString();
  assert.equal(typed, `${ESC}[C`);
});

test('Pi: a slash command stays in front of the sentence after it, typed and sent', () => {
  const p = pi();
  const say = `/skill:notes API چطور کار می${HALF}کند؟`;
  p.draw([
    `${PAPER}${pad('')}${ESC}[49m`,
    `${PAPER}${pad(` ${say}`)}${ESC}[49m`,
    `${PAPER}${pad('')}${ESC}[49m`,
    rule(),
    pad(`${say}${LIT} ${DIM}`),
    rule(),
    '~/work',
  ], [4, width(say)]);
  assert.ok(p.shown(1).endsWith('API /skill:notes'), p.shown(1));
  assert.ok(p.shown(4).endsWith('API /skill:notes'), p.shown(4));
  p.draw([null, null, null, `${LINE.repeat(2)} \u280b Working ${LINE.repeat(COLS - 13)}`], [4, width(say)]);
  p.r._touch(p.r.scr[4]);
  p.draw([], [4, width(say)]);
  assert.ok(p.shown(4).endsWith('API /skill:notes'), p.shown(4));
});

const question = (title, options, pointed = 0) => [
  rule(), '', ` ${title}`, '',
  ...options.map((s, k) => ` ${k === pointed ? '\u2192' : ' '} ${s}`),
  '', ' \u2191\u2193 navigate  enter select', '', rule(), '~/work',
].map((s) => (s.startsWith(LINE) ? s : pad(s)));

test('Pi: the choices of a Persian question follow it, whichever one is pointed at', () => {
  const options = ['پروژهٔ اول', 'Central Park', 'فقط Docker', 'Yes'];
  const p = pi();
  for (let k = 0; k < options.length; k++) {
    p.draw(question('Python برای کدام پروژه نصب شود؟', options, k));
    options.forEach((_, y) => assert.equal(right(p.row(4 + y)), y === k ? 1 : 3, p.row(4 + y)));
    assert.equal(p.row(4 + k).trimEnd().slice(-2), ' \u2190');
    assert.equal(p.shown(5).replace(' \u2190', ''), 'Central Park');
    assert.ok(p.row(9).startsWith(' \u2191\u2193 navigate'));
  }
  p.draw(question('Which project?', options, 1));
  assert.ok(p.row(5).startsWith(' \u2192 Central Park'));
  assert.equal(right(p.row(4)), 3);
});

test('Pi: the answer field of a Persian question starts on the right, and its cursor stays after an English answer', () => {
  const p = pi();
  const ask = (answer) => p.draw([rule(), '', pad(' نام پروژه را بنویسید'), '', pad(`> ${answer}${LIT} ${DIM}`), '', pad(' enter submit'), '', rule(), '~/work'], [4, 2 + width(answer)]);
  ask('');
  assert.equal(p.shown(4), '<');
  assert.equal(right(p.row(4)), 0);
  ask('Atlas');
  assert.equal(p.shown(4), 'Atlas <');
  assert.equal(p.view.scr[4].at.findIndex((a) => a.st.v), COLS - 2);
  assert.equal(p.r.input(Buffer.from(`${ESC}[D`)).toString(), `${ESC}[D`);
  ask('پروژهٔ Atlas');
  assert.equal(p.r.input(Buffer.from(`${ESC}[D`)).toString(), `${ESC}[C`);
});

test('Pi: in a list without a text cursor the arrow keys keep their meaning', () => {
  const p = pi();
  p.draw(question('Python برای کدام پروژه نصب شود؟', ['پروژهٔ اول', 'پروژهٔ دوم'], 1), [5, 15]);
  assert.equal(p.r.input(Buffer.from(`${ESC}[1;5D`)).toString(), `${ESC}[1;5D`);
});

test('Pi: the columns of a list keep their order in a line that reads right to left', () => {
  const p = pi();
  p.draw([
    rule(), pad(`/f${LIT} ${DIM}`), rule(),
    pad('\u2192 fa-one     [u] انتخاب یک گزینه'), pad('  fa-second  [u] فهرست'), '~/work',
  ], [1, 2]);
  assert.ok(p.row(3).endsWith('    fa-one \u2190'), p.row(3));
  assert.ok(p.row(4).endsWith(' [u]  fa-second  '), p.row(4));
  assert.equal(p.row(3).lastIndexOf('[u]'), p.row(4).lastIndexOf('[u]'));
  const q = pi();
  q.draw([rule(), '', pad(' Resume Session'), '', `  راهنمای نصب در Linux${' '.repeat(COLS - 26)}7 5m`, '', rule()]);
  assert.ok(q.row(4).startsWith('7 5m '), q.row(4));
  assert.ok(q.row(4).trimEnd().endsWith(`Linux ${joined('راهنمای نصب در')}`), q.row(4));
});

test('Pi: the name of a session keeps its order in the footer and in the tab title', () => {
  const p = pi();
  p.draw([rule(), pad(`${LIT} ${DIM}`), rule(), pad('~/work (main) \u2022 راهنمای نصب در Linux'), pad('0.0%/262k')], [1, 0]);
  assert.equal(p.shown(3), `~/work (main) \u2022 Linux ${joined('راهنمای نصب در')}`);
  assert.equal(titleText('\u03c0 - راهنمای نصب در Linux - work'), '\u03c0 - \u2067راهنمای نصب در Linux\u2069 - work');
  assert.equal(titleText('\u03c0 - پوشهٔ کار'), '\u03c0 - \u2067پوشهٔ کار\u2069');
  assert.equal(titleText('\u03c0 - English name - work'), '\u03c0 - English name - work');
});

test('Pi: the short last word of a wrapped Persian line stays with its paragraph', () => {
  const p = pi({ cols: 40 });
  const first = ' قیمت این چند وسیله شد حدود';
  const row = first + '.'.repeat(33 - width(first));
  p.draw([pad(row, 40), pad(' $99.98', 40)]);
  assert.equal(p.row(1).slice(-8), ' $99.98 ');
  p.draw([pad(first, 40), pad(' $5', 40)]);
  assert.ok(p.row(1).startsWith(' $5'));
});

test('Pi: what is typed keeps its own direction, line by line, as in the prompt of Claude Code', () => {
  const p = pi();
  p.draw([rule(), pad('مورد اول:'), pad('- آب'), pad(`- Central Park${LIT} ${DIM}`), rule(), '~/work'], [3, 14]);
  assert.ok(p.row(3).startsWith('- Central Park'));
});

test('Pi is known by its command, and by its title when another launcher starts it', () => {
  assert.ok(isPi(['pi']) && isPi(['/opt/bin/pi']) && isPi(['C:\\tools\\pi.cmd']) && isPi(['node', '/x/pi-coding-agent/dist/bundle/cli.js']));
  assert.ok(!isPi(['pip']) && !isPi(['rpi']) && !isPi(['claude']));
  assert.deepEqual([['pi'], ['claude'], ['qwen'], ['mine']].map(piOrNot), [true, false, false, null]);
  const lines = frame([pad(` ${BAR} نقل${HALF}قول`)]);
  const bar = (r) => r.push(Buffer.from(lines, 'utf8')) && r.scr[0].dir;
  const guessed = new Relay({ cols: COLS, rows: 4 });
  guessed.push(Buffer.from(`${ESC}]0;\u03c0 - work\x07`, 'utf8'));
  assert.equal(bar(guessed), 1);
  const other = new Relay({ cols: COLS, rows: 4 });
  other.push(Buffer.from(`${ESC}]0;work\x07`, 'utf8'));
  assert.equal(bar(other), 0);
  const told = new Relay({ cols: COLS, rows: 4, pi: false });
  told.push(Buffer.from(`${ESC}]0;\u03c0 - work\x07`, 'utf8'));
  assert.equal(bar(told), 0);
});

test('a held arrow key moves on in the direction the line is drawn, whichever way the terminal reports it', () => {
  const r = new Relay({ cols: 30, rows: 3 });
  r.push(Buffer.from(`${ESC}[1;1Hسلام دنیا${ESC}[1;5H`, 'utf8'));
  for (const [sent, got] of [['D', 'C'], ['1;1:2D', '1;1:2C'], ['1;1:3C', '1;1:3D'], ['1;5:2C', '1;5:2D'], ['1;5D', '1;5C']]) {
    assert.equal(r.input(Buffer.from(`${ESC}[${sent}`)).toString(), `${ESC}[${got}`);
  }
});

test('shortcuts work on a Persian, Arabic or Hebrew keyboard where the terminal reports only the letter', () => {
  const r = new Relay({ cols: 30, rows: 3 });
  const key = (s) => r.input(Buffer.from(`${ESC}[${s}`)).toString().slice(2);
  assert.equal(key('1586;5u'), '1586;5u');
  r.push(Buffer.from(`${ESC}[>7u`));
  assert.equal(key('1586;5u'), '1586::99;5u');
  assert.equal(key('1586;5:3u'), '1586::99;5:3u');
  assert.equal(key('1589;3u'), '1589::119;3u');
  assert.equal(key('1489;5u'), '1489::99;5u');
  assert.equal(key('1776;5u'), '1776::48;5u');
  for (const same of ['1586;1:3u', '1586;2u', '99;5u', '1586::99;5u', '27u', '13;2u']) assert.equal(key(same), same);
  r.push(Buffer.from(`${ESC}[<u`));
  assert.equal(key('1586;5u'), '1586;5u');
});

test('Pi: pointing at the last column reaches the scrollbar behind a Persian line', () => {
  const p = pi();
  p.draw([pad(' سلام دنیا')]);
  const move = `${ESC}[<35;${COLS};1M`;
  assert.equal(p.r.input(Buffer.from(move)).toString(), move);
  assert.notEqual(p.r.input(Buffer.from(`${ESC}[<0;${COLS};1M`)).toString(), `${ESC}[<0;${COLS};1M`);
});

function prompt(lines, at, lit = null) {
  const p = pi();
  const rows = lines.map((s, y) => {
    let line = pad(s);
    const marks = [];
    const [here, from, to] = [at, ...(lit || [[1e3, 0], [-1, 0]])].map(([line, x]) => line * COLS + x);
    const inside = here >= from && here <= to;
    if (y === at[0] && !inside) marks.push([at[1], at[1] + 1]);
    if (lit && y >= lit[0][0] && y <= lit[1][0]) marks.push([y === lit[0][0] ? lit[0][1] : 0, y === lit[1][0] ? lit[1][1] + 1 : COLS]);
    marks.sort((m, n) => n[0] - m[0]);
    for (const [a, b] of marks) line = `${line.slice(0, a)}${LIT}${line.slice(a, b)}${DIM}${line.slice(b)}`;
    return line;
  });
  p.draw([rule(), ...rows, rule(), '~/work'], [at[0] + 1, at[1]]);
  let sent = '';
  let now = 0;
  const path = inputPath({ relay: () => p.r, send: (b) => { sent += b.toString('latin1'); }, show: (f) => f(), copy: () => { }, clock: () => now });
  const column = (y, x) => (p.r.scr[y + 1].shown ? p.r.scr[y + 1].vmap.indexOf(x) : x);
  const mouse = (b, y, x, end = 'M') => path.feed(Buffer.from(`${ESC}[<${b};${column(y, x) + 1};${y + 2}${end}`));
  return {
    drag: (from, to) => { mouse(0, ...from); mouse(32, ...to); mouse(0, ...to, 'm'); now += 200; },
    click: (y, x) => { sent = ''; mouse(0, y, x); mouse(0, y, x, 'm'); now += 200; return sent; },
    pass: (ms) => { now += ms; },
    sent: () => sent,
    key: (s) => { sent = ''; path.feed(Buffer.from(s)); return sent; },
  };
}

const press = (y, x) => `${ESC}[<0;${x + 1};${y + 2}M${ESC}[<0;${x + 1};${y + 2}m`;
const back = '\x7f';
const ahead = '\x1b[3~';

test('Pi: Backspace and Delete remove the text selected with the mouse in the prompt', () => {
  for (const key of [back, '\x08', `${ESC}[3~`, `${ESC}[127;2u`]) {
    const p = prompt(['این متن را ببین'], [0, 15], [[0, 4], [0, 6]]);
    p.drag([0, 4], [0, 6]);
    assert.equal(p.key(key), press(0, 6) + ahead + back.repeat(2));
    assert.equal(p.key(key), key);
  }
  const lines = ['سطر یکم است', 'English line', `سطر سوم می${HALF}شود`];
  const p = prompt(lines, [2, 0], [[0, 4], [2, 6]]);
  p.drag([0, 4], [2, 6]);
  assert.equal(p.key(back), press(2, 6) + ahead + back.repeat(7 + 1 + 12 + 1 + 6));
  const q = prompt(['این متن را ببین'], [0, 5], [[0, 4], [0, 6]]);
  q.click(0, 5);
  q.click(0, 5);
  assert.equal(q.key(back), press(-1, 0) + press(0, 6) + ahead + back.repeat(2));
  const r = prompt(['متن [paste #1 +15 lines] بعد'], [0, 28], [[0, 6], [0, 9]]);
  r.drag([0, 6], [0, 9]);
  assert.equal(r.key(back), press(0, 4) + ahead);
});

test('Pi: a selection counts wrapped lines as Pi stores them', () => {
  const word = 'x'.repeat(COLS - 1);
  const p = prompt([word, 'yyy zzz'], [1, 7], [[0, 50], [1, 2]]);
  p.drag([0, 50], [1, 2]);
  assert.equal(p.key(back), press(1, 2) + ahead + back.repeat(9 + 2));
  const q = prompt([word, 'yyy zzz'], [1, 7], [[0, 50], [0, COLS - 1]]);
  q.drag([0, 50], [0, COLS - 1]);
  assert.equal(q.key(back), press(0, COLS - 2) + ahead + back.repeat(8));
});

test('Pi: Ctrl+C with a selection in the prompt keeps the text, and every other key goes to Pi as it is', () => {
  for (const key of ['\x03', `${ESC}[99;5u`]) {
    const p = prompt(['این متن را ببین'], [0, 15], [[0, 4], [0, 6]]);
    p.drag([0, 4], [0, 6]);
    assert.equal(p.key(key), press(0, 15));
    assert.equal(p.key(key), key);
    const word = prompt(['این متن را ببین'], [0, 5], [[0, 4], [0, 6]]);
    word.click(0, 5);
    word.click(0, 5);
    assert.equal(word.key(key), press(-1, 0) + press(0, 5));
  }
  const p = prompt(['این متن را ببین'], [0, 15], [[0, 4], [0, 6]]);
  p.drag([0, 4], [0, 6]);
  assert.equal(p.key(`${ESC}[1;1:3D`), `${ESC}[1;1:3C`);
  assert.equal(p.key('a'), 'a');
  assert.equal(p.key(back), back);
  const q = prompt(['این متن را ببین'], [0, 5]);
  q.click(0, 5);
  assert.equal(q.key(back), back);
});

test('Pi: a double click on the first letter of a word selects the word, and a triple click there the line', () => {
  const at = (x, end) => `${ESC}[<0;${x + 1};2${end}`;
  const p = prompt(['این متن را ببین'], [0, 0]);
  assert.equal(p.click(0, 4), at(4, 'M') + at(4, 'm'));
  assert.equal(p.click(0, 4), at(4, 'M') + at(5, 'm'));
  p.pass(900);
  p.click(0, 6);
  assert.equal(p.click(0, 5), at(5, 'M') + at(5, 'm'));
  p.pass(900);
  assert.equal(p.click(0, 0), at(0, 'M') + at(0, 'm'));
  assert.equal(p.click(0, 0), at(0, 'M') + at(1, 'm'));
  assert.equal(p.click(0, 0), at(0, 'M') + at(1, 'm'));
  const q = prompt(['من و تو در notes/api-list.md'], [0, 0]);
  q.click(0, 3);
  assert.equal(q.click(0, 3), at(3, 'M') + at(3, 'm'));
  q.pass(900);
  q.click(0, 25);
  assert.equal(q.click(0, 11), at(11, 'M') + at(12, 'm'));
});

test('Pi: a key pressed right after a double click waits until Pi has drawn the selection', async () => {
  const p = prompt(['این متن را ببین'], [0, 5], [[0, 4], [0, 6]]);
  p.click(0, 5);
  p.click(0, 5);
  p.pass(-160);
  assert.equal(p.key(back), '');
  assert.equal(p.key('ab'), '');
  p.pass(900);
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(p.sent(), press(-1, 0) + press(0, 6) + ahead + back.repeat(2) + 'ab');
  p.click(0, 5);
  p.pass(-200);
  assert.equal(p.key(back), back);
});
