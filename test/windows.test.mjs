import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { quoteArg, batchLine, commandLine, comspec, findProgram, editorConpty, privateConpty, cacheDir, conptyHost, hostName, readClipboard } from '../src/windows.mjs';

function tree(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rtlfix-win-')));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('arguments are quoted the way Windows programs split them', () => {
  assert.equal(quoteArg(''), '""');
  assert.equal(quoteArg('abc'), 'abc');
  assert.equal(quoteArg('a b'), '"a b"');
  assert.equal(quoteArg('a"b'), '"a\\"b"');
  assert.equal(quoteArg('a\\'), 'a\\');
  assert.equal(quoteArg('a b\\'), '"a b\\\\"');
  assert.equal(quoteArg('a\\"b'), '"a\\\\\\"b"');
  assert.equal(
    commandLine('C:\\Program Files\\nodejs\\node.exe', ['-e', 'console.log("hi")', ''], {}),
    '"C:\\Program Files\\nodejs\\node.exe" -e "console.log(\\"hi\\")" ""',
  );
});

test('batch files run through cmd.exe with every special character escaped', () => {
  assert.equal(
    batchLine('C:\\npm\\claude.cmd', ['a&b', 'c"d', '100%']),
    '/d /s /c "C:\\npm\\claude.cmd ^"a^&b^" ^^^"c\\^^^"d^^^" ^"100^%^""',
  );
  assert.equal(
    commandLine('C:\\npm\\claude.cmd', ['-c'], { ComSpec: 'C:\\Windows\\system32\\cmd.exe' }),
    'C:\\Windows\\system32\\cmd.exe /d /s /c "C:\\npm\\claude.cmd -c"',
  );
});

test('a batch file reads its arguments as if they were typed at the prompt, and hands them on unchanged', { skip: process.platform !== 'win32' }, () => {
  const t = tree([]);
  try {
    const node = `"${process.execPath}" "%~dp0args.mjs"`;
    writeFileSync(join(t.root, 'args.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)));');
    writeFileSync(join(t.root, 'my tool.cmd'), `@echo off\r\n${node} %*\r\n`);
    writeFileSync(join(t.root, 'one.cmd'), `@echo off\r\nif "%1"=="second" ${node} "%~2"\r\n`);
    const start = (name, args) => JSON.parse(spawnSync(comspec(), [batchLine(join(t.root, name), args)], { encoding: 'utf8', windowsVerbatimArguments: true }).stdout);
    const run = (...args) => start('my tool.cmd', args);
    const plain = ['-c', 'now', 'a b', '', '100%', '%PATH%', 'a&b|c<d>e', '(x)', 'a^b', '--model=x', 'a,b;c', '!x!', '*?', '\u0633\u0644\u0627\u0645 \u062f\u0646\u06cc\u0627'];
    const quoted = ['c"d', 'say "a & b" now', '"', 'C:\\my dir\\', 'x\\"y z\\'];
    const all = [...plain, ...quoted];
    assert.deepEqual(run(...all), all);
    assert.deepEqual(run(...[...all].reverse()), [...all].reverse());
    for (const arg of all) assert.deepEqual(run(arg), [arg]);
    for (const arg of plain) assert.deepEqual(start('one.cmd', ['second', arg]), [arg]);
  } finally {
    t.done();
  }
});

test('programs are found on PATH with PATHEXT, as cmd.exe finds them', () => {
  const t = tree(['bin/tool.cmd', 'bin/other.exe', 'here/tool.exe']);
  try {
    const env = { Path: join(t.root, 'bin'), PATHEXT: '.EXE;.CMD' };
    assert.equal(findProgram('tool', env), join(t.root, 'bin', 'tool.cmd'));
    assert.equal(findProgram('tool.cmd', env), join(t.root, 'bin', 'tool.cmd'));
    assert.equal(findProgram(join(t.root, 'bin', 'other'), env), join(t.root, 'bin', 'other.exe'));
    assert.equal(findProgram('missing', env), null);
  } finally {
    t.done();
  }
});

test('the console host that VS Code and similar editors ship is used when it is there', () => {
  const dir = join('resources', 'app', 'node_modules', 'node-pty', 'build', 'Release', 'conpty');
  const t = tree([join('Code', dir, 'conpty.dll'), join('Code', dir, 'OpenConsole.exe'), join('Half', dir, 'conpty.dll')]);
  try {
    const env = { TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: join(t.root, 'Code', 'Code.exe') };
    assert.equal(editorConpty(env), join(t.root, 'Code', dir, 'conpty.dll'));
    assert.equal(editorConpty({ ...env, TERM_PROGRAM: 'WezTerm' }), null);
    assert.equal(editorConpty({ TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: join(t.root, 'Half', 'Code.exe') }), null);
  } finally {
    t.done();
  }
});

test('a VS Code that keeps its app in a versioned folder is found, newest version first', () => {
  const dir = join('resources', 'app', 'node_modules.asar.unpacked', 'node-pty', 'build', 'Release', 'conpty');
  const files = (version) => [join('Code', version, dir, 'conpty.dll'), join('Code', version, dir, 'OpenConsole.exe')];
  const t = tree([join('Code', 'Code.exe'), ...files('e646868227'), ...files('c4453f8ea4')]);
  try {
    utimesSync(join(t.root, 'Code', 'e646868227'), 1000, 1000);
    const env = { TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: join(t.root, 'Code', 'Code.exe') };
    assert.equal(editorConpty(env), join(t.root, 'Code', 'c4453f8ea4', dir, 'conpty.dll'));
  } finally {
    t.done();
  }
});

test('an editor console host is used from a private copy, so the editor stays free to update itself', () => {
  const t = tree(['editor/conpty.dll', 'editor/OpenConsole.exe', 'cache/console-0123456789ab/conpty.dll', 'cache/keep.txt']);
  try {
    const env = { RTLFIX_CACHE: join(t.root, 'cache') };
    const from = join(t.root, 'editor', 'conpty.dll');
    const copy = privateConpty(from, env);
    assert.notEqual(copy, from);
    assert.equal(dirname(dirname(copy)), join(t.root, 'cache'));
    assert.ok(existsSync(copy) && existsSync(join(dirname(copy), 'OpenConsole.exe')));
    assert.ok(!existsSync(join(t.root, 'cache', 'console-0123456789ab')));
    assert.ok(existsSync(join(t.root, 'cache', 'keep.txt')));
    assert.equal(privateConpty(from, env), copy);
    const missing = join(t.root, 'gone', 'conpty.dll');
    assert.equal(privateConpty(missing, env), missing);
  } finally {
    t.done();
  }
});

test('the helper is kept in the local app data folder unless told otherwise', () => {
  assert.equal(cacheDir({ RTLFIX_CACHE: join('x', 'cache') }), join('x', 'cache'));
  assert.equal(cacheDir({ LOCALAPPDATA: join('x', 'Local') }), join('x', 'Local', 'rtlfix'));
});

test('the helper takes the name of the program it runs, so a terminal tab names that program', () => {
  assert.equal(hostName('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd'), 'claude (rtlfix).exe');
  assert.equal(hostName('C:/tools/qwen-local.cmd'), 'qwen-local (rtlfix).exe');
  assert.equal(hostName('C:\\Program Files\\nodejs\\node.exe'), 'node (rtlfix).exe');
  assert.equal(hostName('python'), 'python (rtlfix).exe');
  assert.equal(hostName('C:\\tools\\my tool!.bat'), 'mytool (rtlfix).exe');
  assert.equal(hostName('C:\\tools\\\u0627\u0628\u0632\u0627\u0631.exe'), 'rtlfix.exe');
  assert.equal(hostName(''), 'rtlfix.exe');
  assert.equal(hostName(`C:\\tools\\${'a'.repeat(60)}.exe`), `${'a'.repeat(40)} (rtlfix).exe`);
});

test('the helper is built once, named after the program, and older builds are cleared away', { skip: process.platform !== 'win32' }, () => {
  const t = tree(['conpty-0123456789ab.exe', 'host-0123456789ab/rtlfix.exe', 'console-0123456789ab/conpty.dll', 'keep.txt']);
  try {
    const env = { ...process.env, RTLFIX_CACHE: t.root };
    const named = conptyHost(env, process.execPath);
    assert.equal(basename(named), 'node (rtlfix).exe');
    assert.equal(basename(dirname(dirname(named))), basename(t.root));
    assert.match(basename(dirname(named)), /^host-[0-9a-f]{12}$/);
    assert.ok(existsSync(join(dirname(named), 'rtlfix.exe')));
    assert.ok(!existsSync(join(t.root, 'conpty-0123456789ab.exe')));
    assert.ok(!existsSync(join(t.root, 'host-0123456789ab')));
    assert.ok(existsSync(join(t.root, 'console-0123456789ab', 'conpty.dll')));
    assert.ok(existsSync(join(t.root, 'keep.txt')));
    assert.equal(conptyHost(env, process.execPath), named);
    assert.equal(conptyHost(env), join(dirname(named), 'rtlfix.exe'));
  } finally {
    t.done();
  }
});

test('the pseudo console helper builds, runs a program and passes on its exit code', { skip: process.platform !== 'win32' }, () => {
  const t = tree([]);
  try {
    const env = { ...process.env, RTLFIX_CACHE: t.root };
    const host = conptyHost(env, process.execPath);
    const r = spawnSync(host, [], {
      encoding: 'utf8',
      input: '\x1b[1;1R',
      timeout: 60000,
      env: { ...env, RTLFIX_COMMAND: commandLine(process.execPath, ['-e', 'console.log("rtlfix-ok"); process.exit(3)'], env) },
    });
    assert.equal(r.status, 3, r.stderr);
    assert.match(r.stdout, /^rtlfix-conpty \d+ \d+ \d+ \d+ [01]\n/);
    assert.match(r.stdout, /rtlfix-ok/);
    assert.equal(conptyHost(env, process.execPath), host);
  } finally {
    t.done();
  }
});

test('the helper hands over the copied text, and says so when there is none', { skip: process.platform !== 'win32' || !process.env.CI }, async (t) => {
  const box = tree([]);
  try {
    const host = conptyHost({ ...process.env, RTLFIX_CACHE: box.root }, process.execPath);
    const copy = (script) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { encoding: 'utf8' }).status === 0;
    const read = () => new Promise((done) => readClipboard(host, done));
    if (!copy("Set-Clipboard -Value ([string][char]0x633 + 'a_b' + [char]0x200c + [char]0x645)")) return t.skip('no clipboard here');
    assert.deepEqual(await read(), { text: '\u0633a_b\u200c\u0645', image: false });
    assert.ok(copy('Add-Type -AssemblyName System.Windows.Forms, System.Drawing; [Windows.Forms.Clipboard]::SetImage((New-Object Drawing.Bitmap 8, 8))'));
    assert.deepEqual(await read(), { text: '', image: true });
    assert.ok(copy('Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Clipboard]::Clear()'));
    assert.deepEqual(await read(), { text: '', image: false });
    assert.equal(await new Promise((done) => readClipboard(join(box.root, 'missing.exe'), done)), null);
  } finally {
    box.done();
  }
});

test('a process the program leaves running in the background outlives it', { skip: process.platform !== 'win32' }, async () => {
  const t = tree([]);
  try {
    const env = { ...process.env, RTLFIX_CACHE: t.root };
    const mark = join(t.root, 'mark.txt');
    const later = `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(mark)}, 'ok'), 1500)`;
    const start = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(later)}], { detached: true, stdio: 'ignore', windowsHide: true }).unref()`;
    const r = spawnSync(conptyHost(env), [], {
      encoding: 'utf8',
      input: '\x1b[1;1R',
      timeout: 60000,
      env: { ...env, RTLFIX_COMMAND: commandLine(process.execPath, ['-e', start], env) },
    });
    assert.equal(r.status, 0, r.stderr);
    await new Promise((done) => setTimeout(done, 3000));
    assert.ok(existsSync(mark));
  } finally {
    t.done();
  }
});
