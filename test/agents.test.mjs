import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFile, ownAgents, addAgent, removeAgent } from '../src/agents.mjs';

const BIN = fileURLToPath(new URL('../bin/rtlfix.cjs', import.meta.url));
const windows = process.platform === 'win32';

function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rtlfix-test-')));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const env = { ...process.env, RTLFIX_CONFIG: join(root, 'config') };
  delete env.RTLFIX_TUI;
  const path = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  env[path] = `${bin}${delimiter}${env[path]}`;
  const program = (name) => {
    if (windows) writeFileSync(join(bin, `${name}.cmd`), `@echo off\r\necho ran ${name} %~1 %~2\r\n`);
    else writeFileSync(join(bin, name), `#!/bin/sh\necho "ran ${name} $*"\n`, { mode: 0o755 });
  };
  const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env });
  return { env, program, run, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('a launcher of your own gets its own shortcut', () => {
  const s = sandbox();
  try {
    s.program('mine');
    assert.equal(s.run('mine').stdout.trim(), 'mine');
    assert.equal(s.run('add', 'mine').status, 0);
    assert.match(s.run('mine', '-c', 'now').stdout, /^ran mine -c now/);
    assert.match(s.run('add', 'mine').stdout, /already/);
    assert.match(s.run('doctor').stdout, /mine\s+\S*mine/);
    assert.equal(s.run('remove', 'mine').status, 0);
    assert.equal(s.run('mine').stdout.trim(), 'mine');
    assert.equal(s.run('remove', 'mine').status, 1);
    assert.ok(!existsSync(listFile(s.env)));
  } finally {
    s.done();
  }
});

test('pi has a shortcut of its own, and words after add that are not a program name are printed', () => {
  const s = sandbox();
  try {
    s.program('pi');
    assert.match(s.run('pi', '--version').stdout, /^ran pi --version/);
    assert.match(s.run('add', 'pi').stdout, /already/);
    assert.ok(!existsSync(listFile(s.env)));
    assert.equal(s.run('add', 'two', 'words').stdout.trim(), 'add two words');
    assert.match(s.run('add', '\u0633\u0644\u0627\u0645').stdout, / add\n$/);
  } finally {
    s.done();
  }
});

test('the list of launchers is kept in the settings folder of the system', () => {
  assert.equal(listFile({ XDG_CONFIG_HOME: '/x' }, 'linux'), join('/x', 'rtlfix', 'agents'));
  assert.equal(listFile({ APPDATA: '/roaming' }, 'win32'), join('/roaming', 'rtlfix', 'agents'));
  assert.equal(listFile({ RTLFIX_CONFIG: '/own' }, 'darwin'), join('/own', 'agents'));
  const s = sandbox();
  try {
    assert.ok(addAgent('one', s.env) && addAgent('two', s.env) && !addAgent('one', s.env) && !addAgent('claude', s.env));
    assert.deepEqual(ownAgents(s.env), ['one', 'two']);
    assert.ok(removeAgent('one', s.env) && !removeAgent('one', s.env));
    assert.deepEqual(ownAgents(s.env), ['two']);
  } finally {
    s.done();
  }
});
