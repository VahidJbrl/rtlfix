import test from 'node:test';
import assert from 'node:assert/strict';
import { Relay } from '../src/relay.mjs';
import { inputPath, asPaste } from '../src/pointer.mjs';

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

const KEYS_V = ['\x16', `${ESC}[118;5u`, `${ESC}[1585;5u`, `${ESC}[1585::118;5u`, `${ESC}[1492;5u`];

function paster(found, { pastes = true, picture = `${ESC}v`, blanks = true, flags = 0 } = {}) {
  const r = new Relay({ cols: COLS, rows: 5, visual: true });
  r.push(Buffer.from(`${flags ? `${ESC}[>${flags}u` : ''}${pastes ? `${ESC}[?2004h` : ''}`));
  const sent = [];
  const asked = [];
  const path = inputPath({
    relay: () => r,
    visual: true,
    send: (b) => sent.push(b.toString('utf8')),
    show: (fn) => fn(),
    copy: () => { },
    clipboard: (done) => asked.push(done),
    picture,
    blanks,
    wait: 5,
  });
  const press = (s) => path.feed(Buffer.from(s, 'utf8'));
  return { r, press, sent, asked, answer: () => asked.shift()(found) };
}

test('Windows: Ctrl+V pastes the copied text itself when the terminal sent only the key, in every keyboard layout', () => {
  for (const key of KEYS_V) {
    const p = paster({ text: '\u0633\u0644\u0627\u0645\r\nfile_name', image: false });
    p.press(key);
    assert.deepEqual(p.sent, []);
    p.answer();
    assert.deepEqual(p.sent, [`${ESC}[200~\u0633\u0644\u0627\u0645\rfile_name${ESC}[201~`]);
    assert.equal(p.r.keys.text, '\u0633\u0644\u0627\u0645\nfile_name');
    assert.equal(p.asked.length, 0);
  }
});

test('Windows: keys typed while the clipboard is read stay behind the pasted text', () => {
  const p = paster({ text: 'one', image: false });
  p.press(`a\x16b`);
  p.press('c');
  p.press(`${ESC}[D`);
  assert.deepEqual(p.sent, ['a']);
  p.answer();
  assert.equal(p.sent.join(''), `a${ESC}[200~one${ESC}[201~bc${ESC}[D`);
  p.press('d');
  assert.equal(p.sent.at(-1), 'd');
  p.press('\x16\x16');
  p.answer();
  p.answer();
  assert.equal(p.sent.slice(-2).join(''), `${ESC}[200~one${ESC}[201~`.repeat(2));
});

test('Windows: a key that arrives in two pieces is still one key', () => {
  for (const at of [1, 2, 5, 7, 9]) {
    const key = `${ESC}[1585::118;5u`;
    const p = paster({ text: 'one', image: false });
    p.press(key.slice(0, at));
    p.press(key.slice(at));
    assert.equal(p.asked.length, 1, String(at));
    p.answer();
    assert.deepEqual(p.sent, [`${ESC}[200~one${ESC}[201~`]);
  }
});

test('Windows: with a picture copied, Ctrl+V sends the key the program pastes pictures with', () => {
  const p = paster({ text: '', image: true });
  p.press('\x16');
  p.answer();
  assert.deepEqual(p.sent, [`${ESC}v`]);
  const own = paster({ text: '', image: true }, { picture: '', flags: 7 });
  own.press(`${ESC}[1585;5u`);
  own.answer();
  assert.deepEqual(own.sent, [`${ESC}[1585::118;5u`]);
});

test('Windows: Ctrl+V goes to the program as it came when nothing can be pasted', () => {
  for (const found of [null, { text: '', image: false }]) {
    const p = paster(found);
    p.press(`${ESC}[118;5u`);
    p.answer();
    assert.deepEqual(p.sent, [`${ESC}[118;5u`]);
  }
});

test('Windows: a paste the terminal makes itself passes through, and an empty one means a picture', () => {
  const p = paster({ text: '', image: true });
  p.press(`${ESC}[200~a\x16b${ESC}[201~`);
  p.press(`${ESC}[200~`);
  p.press('a\x16b');
  p.press(`${ESC}[201~`);
  assert.equal(p.asked.length, 0);
  assert.equal(p.sent.join(''), `${ESC}[200~a\x16b${ESC}[201~`.repeat(2));
  for (const parts of [[`${ESC}[200~${ESC}[201~`], [`${ESC}[200~`, `${ESC}[201~`]]) {
    p.sent.length = 0;
    for (const part of parts) p.press(part);
    assert.equal(p.sent.join(''), `${ESC}[200~${ESC}[201~`);
    p.answer();
    assert.equal(p.sent.join(''), `${ESC}[200~${ESC}[201~${ESC}v`);
  }
  const other = paster({ text: '', image: true }, { blanks: false });
  other.press(`${ESC}[200~${ESC}[201~`);
  assert.equal(other.asked.length, 0);
});

test('pasted text cannot end the paste early or press keys', () => {
  assert.equal(asPaste(`a${ESC}[201~\x03b\tc\nd`, true), `${ESC}[200~a\u241b[201~b\tc\rd${ESC}[201~`);
  assert.equal(asPaste('a\r\nb', false), 'a\rb');
  const p = paster({ text: 'x\ny', image: false }, { pastes: false });
  p.press('\x16');
  p.answer();
  assert.deepEqual(p.sent, ['x\ry']);
});

test('Claude Code on Windows: Ctrl+C copies the selected text and leaves the prompt alone, in every form and layout', () => {
  for (const key of ['\x03', `${ESC}[99;5u`, `${ESC}[1586;5u`, `${ESC}[1586::99;5u`]) {
    const r = prompt();
    const { type, copies } = rig(r);
    type(mouse(0, shownAt(r, 2, WORD[0])));
    type(mouse(32, shownAt(r, 2, WORD[1])));
    type(mouse(0, shownAt(r, 2, WORD[1]), 'm'));
    assert.equal(r.selectedText(), 'متن');
    assert.equal(type(key), '', JSON.stringify(key));
    assert.equal(r.sel, null);
    assert.deepEqual(copies, ['متن', 'متن']);
    assert.equal(type(key), key);
  }
});

test('Claude Code on Windows: Esc and Ctrl+X keep the selection in the form newer terminals send them', () => {
  const r = prompt();
  const { type } = rig(r);
  type(mouse(0, shownAt(r, 2, WORD[0])));
  type(mouse(32, shownAt(r, 2, WORD[1])));
  type(mouse(0, shownAt(r, 2, WORD[1]), 'm'));
  for (const key of [`${ESC}[27u`, `${ESC}[120;5u`, `${ESC}[1591;5u`]) {
    assert.equal(type(key), key);
    assert.equal(r.selectedText(), 'متن');
  }
});
