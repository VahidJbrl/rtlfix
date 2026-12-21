import test from 'node:test';
import assert from 'node:assert/strict';
import { Relay } from '../src/relay.mjs';
import { inputPath } from '../src/pointer.mjs';

const ESC = '\x1b';
const cup = (y, x) => `${ESC}[${y};${x}H`;
const rev = (s) => [...s].reverse().join('');
const COLS = 40;
const RULE = '\u2500'.repeat(COLS);
const TYPED = 'این یک متن ساده است';
const WORD = [9, 11];
const mouse = (b, [y, x], end = 'M') => `${ESC}[<${b};${x + 1};${y + 1}${end}`;
const click = (at) => mouse(0, at) + mouse(0, at, 'm');
const base64 = (s) => Buffer.from(s, 'utf8').toString('base64');

function prompt({ visual = true, chat = 'سلام دنیا خوب است' } = {}) {
  const r = new Relay({ cols: COLS, rows: 5, visual });
  const shown = (s) => (visual ? rev(s) : s);
  r.push(Buffer.from(`${cup(1, 1)}  ${shown(chat)}${cup(2, 1)}${RULE}${cup(3, 1)}\u276f ${shown(TYPED)}${cup(4, 1)}${RULE}${cup(3, 3 + [...TYPED].length)}`, 'utf8'));
  r.tick();
  return r;
}

function rig(r, visual = true) {
  let now = 10000;
  const copies = [];
  const fixes = [];
  const sent = [];
  const path = inputPath({
    relay: () => r,
    visual,
    send: (b) => sent.push(b.toString('latin1')),
    show: (fn) => fn(),
    copy: (t) => copies.push(t),
    fix: (from, to) => fixes.push([from, to]),
    clock: () => now,
    wait: 5,
  });
  const type = (s) => path.input(Buffer.from(s, 'latin1')).toString('latin1');
  return { path, type, copies, fixes, sent, later: (ms) => { now += ms; } };
}

const shownAt = (r, y, l) => [y, Array.from(r.scr[y].lmap).indexOf(l)];
const handed = (y, a, b) => mouse(0, [y, a]) + mouse(32, [y, b]) + mouse(0, [y, b], 'm');

test('Claude Code on Windows: typed text selected with the mouse is deleted by Backspace or Delete, as on Linux', () => {
  for (const key of ['\x7f', '\x08', `${ESC}[3~`]) {
    const r = prompt();
    const { type, copies, path, fixes } = rig(r);
    assert.equal(type(Buffer.from(TYPED, 'utf8').toString('latin1')), Buffer.from(TYPED, 'utf8').toString('latin1'));
    assert.equal(r.keys.knows(TYPED), 2);
    assert.equal(type(mouse(0, shownAt(r, 2, WORD[0]))), '');
    assert.equal(type(mouse(32, shownAt(r, 2, 10))), '');
    assert.equal(type(mouse(32, shownAt(r, 2, WORD[1]))), '');
    assert.equal(type(mouse(0, shownAt(r, 2, WORD[1]), 'm')), '');
    assert.equal(r.selectedText(), 'متن');
    assert.deepEqual(copies, ['متن']);
    assert.equal(type(key), handed(2, ...WORD) + key);
    assert.equal(r.sel, null);
    assert.equal(r.keys.knows('این یک  ساده است'), 2);
    const copy = path.copied(`${ESC}]52;c;${base64('ساده')}`);
    assert.equal(copy, `${ESC}]52;c;${base64('متن')}`);
    assert.deepEqual(fixes, [['ساده', 'متن']]);
    assert.equal(path.copied(`${ESC}]52;c;${base64('ساده')}`), `${ESC}]52;c;${base64('ساده')}`);
  }
});

test('Claude Code on Windows: a double click selects the word under the mouse and a triple click the line', () => {
  const r = prompt();
  const { type, copies, later } = rig(r);
  const at = shownAt(r, 2, 10);
  assert.equal(type(click(at)), click([2, 10]));
  later(120);
  assert.equal(type(click([at[0], at[1] + 1])), '');
  assert.equal(r.selectedText(), 'متن');
  later(120);
  assert.equal(type(click(at)), '');
  assert.equal(r.selectedText(), `\u276f ${TYPED}`);
  assert.deepEqual(copies, ['متن', `\u276f ${TYPED}`]);
  assert.equal(type('\x7f'), handed(2, 0, COLS - 1) + '\x7f');

  const s = prompt();
  const two = rig(s);
  const space = shownAt(s, 2, 8);
  two.type(click(space));
  two.later(100);
  two.type(click(space));
  assert.deepEqual(s._span(), [[2, 8], [2, 8]]);
  assert.equal(two.type('\x7f'), mouse(0, [2, 8]) + mouse(32, [2, 9]) + mouse(32, [2, 8]) + mouse(0, [2, 8], 'm') + '\x7f');
});

test('Claude Code on Windows: clicks far apart in time or place stay single clicks', () => {
  const r = prompt();
  const { type, later } = rig(r);
  const at = shownAt(r, 2, 10);
  assert.equal(type(click(at)), click([2, 10]));
  later(600);
  assert.equal(type(click(at)), click([2, 10]));
  later(100);
  const far = shownAt(r, 2, 4);
  assert.equal(type(click(far)), click([2, 4]));
  assert.ok(!r.sel);
});

test('Claude Code on Windows: keys pressed while text is selected act as they do on Linux', () => {
  const r = prompt();
  const { type } = rig(r);
  const select = () => {
    type(mouse(0, shownAt(r, 2, WORD[0])));
    type(mouse(32, shownAt(r, 2, WORD[1])));
    type(mouse(0, shownAt(r, 2, WORD[1]), 'm'));
    assert.equal(r.selectedText(), 'متن');
  };
  select();
  assert.equal(type('\x03'), '');
  assert.equal(r.sel, null);
  assert.equal(type('\x03'), '\x03');
  select();
  assert.equal(type(ESC), ESC);
  assert.equal(r.selectedText(), 'متن');
  assert.equal(type('\x18'), '\x18');
  assert.equal(r.selectedText(), 'متن');
  assert.equal(type(`${ESC}[I`), `${ESC}[I`);
  assert.equal(r.selectedText(), 'متن');
  assert.equal(type(`${ESC}[3~`), handed(2, ...WORD) + `${ESC}[3~`);
  select();
  assert.equal(type('x'), 'x');
  assert.equal(r.sel, null);
  select();
  assert.equal(type(`${ESC}[D`), `${ESC}[C`);
  assert.equal(r.sel, null);
});

test('Claude Code on Windows: text selected outside the typing box is only copied', () => {
  const r = prompt();
  const { type, copies } = rig(r);
  const row = Array.from(r.scr[0].lmap);
  type(mouse(0, [0, row.indexOf(2)]));
  type(mouse(32, [0, row.indexOf(5)]));
  type(mouse(0, [0, row.indexOf(5)], 'm'));
  assert.equal(r.selectedText(), 'سلام');
  assert.deepEqual(copies, ['سلام']);
  assert.equal(type('\x7f'), '\x7f');
  assert.equal(r.sel, null);
});

test('a mouse report split across reads is put back together before it is mapped', async () => {
  const r = prompt();
  const { path, sent } = rig(r);
  const at = shownAt(r, 2, 10);
  const whole = click(at);
  path.feed(Buffer.from(ESC, 'latin1'));
  path.feed(Buffer.from(whole.slice(1, 7), 'latin1'));
  path.feed(Buffer.from(whole.slice(7), 'latin1'));
  assert.deepEqual(sent, [click([2, 10])]);
  path.feed(Buffer.from(ESC, 'latin1'));
  assert.deepEqual(sent, [click([2, 10])]);
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(sent, [click([2, 10]), ESC]);
  path.feed(Buffer.from(`ab${ESC}[A`, 'latin1'));
  assert.deepEqual(sent.slice(2), [`ab${ESC}[A`]);
  path.stop();
});

test('on Linux and macOS the program keeps its own selection', () => {
  const r = prompt({ visual: false });
  const { type, copies } = rig(r, false);
  const from = [2, Array.from(r.scr[2].vmap).indexOf(WORD[0])];
  const to = [2, Array.from(r.scr[2].vmap).indexOf(WORD[1])];
  assert.equal(type(mouse(0, from)), mouse(0, [2, WORD[0]]));
  assert.equal(type(mouse(32, to)), mouse(32, [2, WORD[1]]));
  assert.equal(type(mouse(0, to, 'm')), mouse(0, [2, WORD[1]], 'm'));
  assert.ok(!r.sel);
  assert.deepEqual(copies, []);
  assert.equal(type('\x03'), '\x03');
  assert.equal(type('\x7f'), '\x7f');
});
