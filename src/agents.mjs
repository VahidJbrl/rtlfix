import { mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const AGENTS = ['claude', 'qwen', 'pi'];
export const NAME = /^\w[\w.+-]*$/;

export function listFile(env = process.env, platform = process.platform) {
  const base = platform === 'win32'
    ? env.APPDATA || join(homedir(), 'AppData', 'Roaming')
    : env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(env.RTLFIX_CONFIG || join(base, 'rtlfix'), 'agents');
}

export function ownAgents(env = process.env) {
  try {
    return readFileSync(listFile(env), 'utf8').split(/\r?\n/).filter((name) => NAME.test(name));
  } catch {
    return [];
  }
}

function save(names, env) {
  const file = listFile(env);
  if (names.length) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${names.join('\n')}\n`);
    return;
  }
  rmSync(file, { force: true });
  try { rmdirSync(dirname(file)); } catch { }
}

export function addAgent(name, env = process.env) {
  const names = ownAgents(env);
  if (AGENTS.includes(name) || names.includes(name)) return false;
  save([...names, name], env);
  return true;
}

export function removeAgent(name, env = process.env) {
  const names = ownAgents(env);
  if (!names.includes(name)) return false;
  save(names.filter((n) => n !== name), env);
  return true;
}
