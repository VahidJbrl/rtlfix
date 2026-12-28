import { existsSync, statSync, readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync, rmSync, copyFileSync } from 'node:fs';
import { join, extname, dirname, win32 } from 'node:path';
import { homedir, release } from 'node:os';
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';

const SOURCE = new URL('./conpty.cs', import.meta.url);
const META = /([()\][%!^"`<>&|;, *?])/g;
const BARE = /^[\w.:\\/@+-]+$/;
const CONSOLE_FILES = ['conpty.dll', 'OpenConsole.exe'];

const envGet = (env, name) => {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
};

export function findProgram(name, env = process.env) {
  const exts = (envGet(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase());
  const ext = extname(name).toLowerCase();
  const withPath = /[\\/]/.test(name);
  const dirs = withPath ? [''] : (envGet(env, 'PATH') || '').split(';').filter(Boolean);
  for (const dir of dirs) {
    const base = withPath ? name : join(dir, name);
    for (const candidate of exts.includes(ext) ? [base] : exts.map((e) => base + e)) {
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch { }
    }
  }
  return null;
}

export function quoteArg(arg) {
  if (arg !== '' && !/[\s"]/.test(arg)) return arg;
  let out = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === '\\') {
      slashes++;
    } else if (ch === '"') {
      out += '\\'.repeat(slashes * 2 + 1) + '"';
      slashes = 0;
    } else {
      out += '\\'.repeat(slashes) + ch;
      slashes = 0;
    }
  }
  return out + '\\'.repeat(slashes * 2) + '"';
}

function cmdArg(arg) {
  if (BARE.test(arg)) return arg;
  const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`.replace(META, '^$1');
  return arg.includes('"') ? quoted.replace(META, '^$1') : quoted;
}

export function isBatch(program) {
  return /\.(cmd|bat)$/i.test(program);
}

export function comspec(env = process.env) {
  return envGet(env, 'COMSPEC') || join(envGet(env, 'SYSTEMROOT') || 'C:\\Windows', 'System32', 'cmd.exe');
}

export function batchLine(program, args) {
  return `/d /s /c "${[program.replace(META, '^$1'), ...args.map(cmdArg)].join(' ')}"`;
}

export function commandLine(program, args, env = process.env) {
  if (isBatch(program)) return `${quoteArg(comspec(env))} ${batchLine(program, args)}`;
  return [program, ...args].map(quoteArg).join(' ');
}

export function compiler(env = process.env) {
  const root = envGet(env, 'SYSTEMROOT') || envGet(env, 'WINDIR') || 'C:\\Windows';
  for (const framework of ['Framework64', 'FrameworkArm64', 'Framework']) {
    const csc = join(root, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe');
    if (existsSync(csc)) return csc;
  }
  return null;
}

export function cacheDir(env = process.env) {
  return envGet(env, 'RTLFIX_CACHE') || join(envGet(env, 'LOCALAPPDATA') || join(homedir(), 'AppData', 'Local'), 'rtlfix');
}

export function hostName(program) {
  const file = String(program || '');
  const stem = win32.basename(file, win32.extname(file)).replace(/[^A-Za-z0-9._-]/g, '').replace(/^[.-]+/, '').slice(0, 40);
  return stem ? `${stem} (rtlfix).exe` : 'rtlfix.exe';
}

export function conptyHost(env = process.env, program = '') {
  const source = readFileSync(SOURCE);
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
  const dir = cacheDir(env);
  const home = join(dir, `host-${hash}`);
  const built = join(home, 'rtlfix.exe');
  if (!existsSync(built)) build(source, home, built, env);
  for (const name of readdirSync(dir)) {
    if (!/^(conpty-[0-9a-f]{12}\.exe|host-[0-9a-f]{12})$/.test(name) || join(dir, name) === home) continue;
    try { rmSync(join(dir, name), { recursive: true, force: true }); } catch { }
  }
  const exe = join(home, hostName(program));
  if (existsSync(exe)) return exe;
  const tmp = `${built.slice(0, -4)}-${process.pid}.tmp`;
  try {
    copyFileSync(built, tmp);
    renameSync(tmp, exe);
  } catch {
    rmSync(tmp, { force: true });
  }
  return existsSync(exe) ? exe : built;
}

export function readClipboard(host, done) {
  execFile(host, ['clipboard'], { encoding: 'utf8', timeout: 4000, maxBuffer: 1 << 28, windowsHide: true }, (error, out) => {
    const nl = error ? -1 : out.indexOf('\n');
    const kind = out.slice(0, Math.max(nl, 0));
    done(nl < 0 ? null : { text: kind === 'text' ? out.slice(nl + 1) : '', image: kind === 'image' });
  });
}

function build(source, dir, exe, env) {
  const csc = compiler(env);
  if (!csc) throw new Error('the C# compiler that comes with Windows (.NET Framework 4) was not found');
  mkdirSync(dir, { recursive: true });
  const stem = exe.slice(0, -4);
  const cs = `${stem}-${process.pid}.cs`;
  const tmp = `${stem}-${process.pid}.exe`;
  writeFileSync(cs, source);
  try {
    execFileSync(csc, ['/nologo', '/optimize+', '/target:exe', `/out:${tmp}`, cs], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) {
    rmSync(tmp, { force: true });
    throw new Error(`compiling the pseudo console helper failed: ${String(e.stdout || e.message).trim().split('\n')[0]}`);
  } finally {
    rmSync(cs, { force: true });
  }
  try {
    renameSync(tmp, exe);
  } catch {
    rmSync(tmp, { force: true });
    if (!existsSync(exe)) throw new Error('could not store the pseudo console helper');
  }
}

export function editorConpty(env = process.env) {
  if (envGet(env, 'TERM_PROGRAM') !== 'vscode') return null;
  const roots = [];
  const askpass = envGet(env, 'VSCODE_GIT_ASKPASS_NODE');
  if (askpass) roots.push(dirname(askpass));
  const local = envGet(env, 'LOCALAPPDATA');
  const programs = [envGet(env, 'PROGRAMFILES'), local && join(local, 'Programs')].filter(Boolean);
  for (const base of programs) {
    for (const name of ['Microsoft VS Code', 'Microsoft VS Code Insiders', 'cursor', 'Windsurf', 'VSCodium']) roots.push(join(base, name));
  }
  for (const root of roots) {
    for (const app of [root, ...versions(root)]) {
      for (const modules of ['node_modules', 'node_modules.asar.unpacked']) {
        const dir = join(app, 'resources', 'app', modules, 'node-pty', 'build', 'Release', 'conpty');
        if (CONSOLE_FILES.every((name) => existsSync(join(dir, name)))) return join(dir, 'conpty.dll');
      }
    }
  }
  return null;
}

function versions(root) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[0-9a-f]{6,40}$/.test(entry.name))
      .map((entry) => join(root, entry.name))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  } catch {
    return [];
  }
}

export function privateConpty(library, env = process.env) {
  try {
    const from = dirname(library);
    const stamp = CONSOLE_FILES.map((name) => {
      const file = statSync(join(from, name));
      return `${name}:${file.size}:${file.mtimeMs}`;
    }).join(';');
    const dir = cacheDir(env);
    const home = join(dir, `console-${createHash('sha256').update(stamp).digest('hex').slice(0, 12)}`);
    if (!CONSOLE_FILES.every((name) => existsSync(join(home, name)))) {
      const tmp = `${home}-${process.pid}`;
      mkdirSync(tmp, { recursive: true });
      for (const name of CONSOLE_FILES) copyFileSync(join(from, name), join(tmp, name));
      try {
        renameSync(tmp, home);
      } catch {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    for (const name of readdirSync(dir)) {
      if (!/^console-[0-9a-f]{12}$/.test(name) || join(dir, name) === home) continue;
      try { rmSync(join(dir, name), { recursive: true, force: true }); } catch { }
    }
    return CONSOLE_FILES.every((name) => existsSync(join(home, name))) ? join(home, 'conpty.dll') : library;
  } catch {
    return library;
  }
}

export function windowsBuild() {
  const m = /^10\.0\.(\d+)/.exec(release());
  return m ? Number(m[1]) : 0;
}
