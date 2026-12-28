import test from 'node:test';
import assert from 'node:assert/strict';
import { shortcut } from '../src/keys.mjs';
import { Relay } from '../src/relay.mjs';

const ESC = '\x1b';
const code = (c) => c.codePointAt(0);
const LAYOUTS = {
  Persian: { c: '\u0632', v: '\u0631', x: '\u0637', a: '\u0634' },
  Arabic: { c: '\u0624', v: '\u0631', x: '\u0621', a: '\u0634' },
  Hebrew: { c: '\u05d1', v: '\u05d4', x: '\u05e1', a: '\u05e9' },
};

test('a shortcut is the same one in every form a terminal can send it and in every keyboard layout', () => {
  assert.equal(shortcut('\x16'), 'ctrl+v');
  assert.equal(shortcut('\x03'), 'ctrl+c');
  assert.equal(shortcut(`${ESC}[118;5u`), 'ctrl+v');
  assert.equal(shortcut(`${ESC}[118;5:1u`), 'ctrl+v');
  assert.equal(shortcut(`${ESC}[118;69u`), 'ctrl+v');
  assert.equal(shortcut(`${ESC}[I${ESC}[99;5u`), 'ctrl+c');
  assert.equal(shortcut(ESC), 'escape');
  assert.equal(shortcut(`${ESC}[27u`), 'escape');
  for (const [layout, keys] of Object.entries(LAYOUTS)) {
    for (const [key, letter] of Object.entries(keys)) {
      assert.equal(shortcut(`${ESC}[${code(letter)};5u`), `ctrl+${key}`, layout);
      assert.equal(shortcut(`${ESC}[${code(letter)}::${code(key)};5u`), `ctrl+${key}`, layout);
    }
  }
});

test('other keys are not taken for a shortcut', () => {
  for (const key of ['v', '\u0631', '', `${ESC}v`, `${ESC}[118;3u`, `${ESC}[118;6u`, `${ESC}[1585:1572:118;6u`, `${ESC}[118;5:3u`, `${ESC}[127;5u`, `${ESC}[D`, `${ESC}[200~`]) {
    assert.equal(shortcut(key), '', JSON.stringify(key));
  }
});

test('shortcuts reach a program as Latin letters when it cannot be told the keyboard layout', () => {
  const press = (mode, seq) => {
    const r = new Relay({ cols: 40, rows: 5 });
    if (mode) r.push(Buffer.from(`${ESC}[>${mode}u`));
    return r.input(Buffer.from(seq)).toString();
  };
  for (const keys of Object.values(LAYOUTS)) {
    for (const [key, letter] of Object.entries(keys)) {
      for (const mods of [5, 3]) {
        const seq = `${ESC}[${code(letter)};${mods}u`;
        assert.equal(press(1, seq), `${ESC}[${code(key)};${mods}u`);
        assert.equal(press(5, seq), `${ESC}[${code(letter)}::${code(key)};${mods}u`);
        assert.equal(press(0, seq), seq);
      }
      assert.equal(press(1, `${ESC}[${code(letter)};2u`), `${ESC}[${code(letter)};2u`);
      assert.equal(press(1, letter), letter);
    }
  }
});
