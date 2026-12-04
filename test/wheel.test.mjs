import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Wheel, wheelFor, vscodeWheel, speedSet, settingsFiles } from '../src/wheel.mjs';
import { Relay } from '../src/relay.mjs';

const ESC = '\x1b';
const XTVERSION = `${ESC}P>|xterm.js(6.1.0-beta.304)${ESC}\\`;
const VSCODE = { TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.146.0' };
const wheelUp = (x = 20, y = 10, mods = 0) => `${ESC}[<${64 + mods};${x};${y}M`;
const wheelDown = (x = 20, y = 10) => `${ESC}[<65;${x};${y}M`;
const count = (buf, seq) => buf.toString('latin1').split(seq).length - 1;
const RULE = '\u2500';
const PROMPT = '\u276f';
const NBSP = '\u00a0';

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'rtlfix-wheel-'));
  mkdirSync(join(dir, 'config'));
  mkdirSync(join(dir, 'project'));
  return { dir, env: { ...VSCODE, CLAUDE_CONFIG_DIR: join(dir, 'config') }, cwd: join(dir, 'project'), settings: join(dir, 'config', 'settings.json') };
}

function burst(make, gap, n = 10) {
  const w = new Wheel([]);
  let t = 10000;
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += make(w, t);
    t += gap;
  }
  return total;
}

function screen(lines, cols = 60) {
  const r = new Relay({ cols, rows: lines.length, cursor: [0, 0] });
  r.push(Buffer.from(`${ESC}[?1049h${ESC}[H` + lines.map((l, y) => `${ESC}[${y + 1};1H${l}`).join(''), 'utf8'));
  return r;
}

test('the scroll profile Claude Code uses in VS Code applies where Claude Code itself would choose it', () => {
  assert.equal(vscodeWheel(VSCODE), true);
  assert.equal(vscodeWheel({ TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.105.0' }), true);
  assert.equal(vscodeWheel({ TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.91.1' }), true);
  assert.equal(vscodeWheel({ TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.100.2' }), false);
  assert.equal(vscodeWheel({ TERM_PROGRAM: 'vscode' }), false);
  assert.equal(vscodeWheel({ TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.5.0' }), false);
  assert.equal(vscodeWheel({ ...VSCODE, CURSOR_TRACE_ID: 'abc' }), false);
  assert.equal(vscodeWheel({ ...VSCODE, VSCODE_GIT_ASKPASS_MAIN: '/opt/cursor-server/bin/askpass-main.js' }), false);
  assert.equal(speedSet('0.5'), true);
  assert.equal(speedSet('5'), true);
  assert.equal(speedSet(''), false);
  assert.equal(speedSet('0'), false);
  assert.equal(speedSet('fast'), false);
  const f = folder();
  try {
    assert.ok(wheelFor(f.env, f.cwd));
    assert.equal(wheelFor({ ...f.env, CLAUDE_CODE_SCROLL_SPEED: '5' }, f.cwd), null);
    assert.equal(wheelFor({ ...f.env, TERM_PROGRAM: undefined }, f.cwd), null);
    assert.deepEqual(settingsFiles(f.env, f.cwd, 'linux').slice(0, 3), [f.settings, join(f.cwd, '.claude', 'settings.json'), join(f.cwd, '.claude', 'settings.local.json')]);
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test('wheel notches scroll three lines each when slow and speed up when the wheel spins fast', () => {
  assert.equal(burst((w, t) => w.rows(-1, t), 150), 30);
  assert.equal(burst((w, t) => w.rows(-1, t), 60), 152);
  assert.equal(burst((w, t) => w.rows(-1, t), 30), 219);
  assert.equal(burst((w, t) => w.rows(-1, t), 15), 249);
  assert.equal(burst((w, t) => w.copies(-1, t), 150), 10);
  assert.equal(burst((w, t) => w.copies(-1, t), 60), 132);
  assert.equal(burst((w, t) => w.copies(-1, t), 30), 217);
  assert.equal(burst((w, t) => w.copies(-1, t), 15), 247);
  const w = new Wheel([]);
  assert.equal(w.rows(-1, 0), 3);
  assert.equal(w.rows(-1, 30) > 3, true);
  assert.equal(w.rows(1, 60), 3);
  assert.equal(w.rows(1, 62), 1);
});

test('wheel events are repeated only after the terminal says it is xterm.js, and not while a Claude Code dialog is open', () => {
  const w = new Wheel([]);
  assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 1000), wheelUp()), 1);
  assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 1030), wheelUp()), 1);
  w.input(Buffer.from(XTVERSION, 'latin1'), () => true, 1100);
  assert.equal(w.ready, true);
  assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 3000), wheelUp()), 1);
  assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 3030), wheelUp()), 8);
  assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => false, 3060), wheelUp()), 1);
  assert.equal(count(w.input(Buffer.from(wheelUp(5, 5, 16), 'latin1'), () => true, 3090), wheelUp(5, 5, 16)) > 1, true);
  const other = `${ESC}[<66;20;10M${ESC}[<0;20;10M${ESC}[<0;20;10mab${ESC}[A`;
  assert.equal(w.input(Buffer.from(other, 'latin1'), () => true, 3120).toString('latin1'), other);
  const both = w.input(Buffer.from(wheelDown() + 'x', 'latin1'), () => true, 9000).toString('latin1');
  assert.equal(both, wheelDown() + 'x');
});

test('a scroll speed set in Claude Code settings leaves the wheel to Claude Code, also when it is saved during the session', () => {
  const f = folder();
  try {
    writeFileSync(f.settings, JSON.stringify({ env: { CLAUDE_CODE_SCROLL_SPEED: '4' } }));
    const w = wheelFor(f.env, f.cwd);
    w.input(Buffer.from(XTVERSION, 'latin1'), () => true, 0);
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 5000), wheelUp()), 1);
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 5030), wheelUp()), 1);
    writeFileSync(f.settings, JSON.stringify({ theme: 'dark' }));
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 9000), wheelUp()), 1);
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 9030), wheelUp()) > 1, true);
    writeFileSync(f.settings, JSON.stringify({ env: { CLAUDE_CODE_SCROLL_SPEED: '2' }, theme: 'dark' }));
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 12000), wheelUp()), 1);
    assert.equal(count(w.input(Buffer.from(wheelUp(), 'latin1'), () => true, 12030), wheelUp()), 1);
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test('with wheel acceleration turned off in Claude Code settings, every notch scrolls three lines', () => {
  const f = folder();
  try {
    mkdirSync(join(f.cwd, '.claude'));
    writeFileSync(join(f.cwd, '.claude', 'settings.json'), JSON.stringify({ wheelScrollAccelerationEnabled: false }));
    const w = wheelFor(f.env, f.cwd);
    assert.equal(w.accel, false);
    assert.deepEqual([0, 30, 60, 90].map((t) => w.copies(1, t)), [1, 3, 3, 3]);
    writeFileSync(join(f.cwd, '.claude', 'settings.local.json'), JSON.stringify({ wheelScrollAccelerationEnabled: true }));
    assert.equal(wheelFor(f.env, f.cwd).accel, true);
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test('a dialog counts as open when Claude Code draws its top edge, and a question or the input box does not', () => {
  const rule = RULE.repeat(60);
  const edge = '\u2594'.repeat(60);
  const tail = ['  - item one', '  - item two', ''];
  assert.equal(screen([...tail, rule, `${PROMPT}${NBSP}hello there`, rule, '  footer']).panelShown(), false);
  assert.equal(screen([...tail, rule, ' Pick', 'Which option should we use?', `${PROMPT} 1. First option`, '  2. Second option', rule, '  3. Chat about this', 'Enter to select']).panelShown(), false);
  assert.equal(screen([...tail, rule, '  Showing detailed transcript']).panelShown(), false);
  assert.equal(screen(['  - item one', edge, '  Settings  Status   Config', `  ${PROMPT} Auto-compact      on`, '    \u2193 22 more', '  Esc to close']).panelShown(), true);
  assert.equal(screen(['  - item one', edge, '  Resume session (1 of 30)', `  ${PROMPT} topic number 1`, '  Esc to close']).panelShown(), true);
  assert.equal(screen(['  - item one', '  \u2594\u2594\u2594 short', '  - item two', '']).panelShown(), false);
});
