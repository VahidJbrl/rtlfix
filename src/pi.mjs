import { isBox, isColumnRule, isEdge, isJunction, isSpace } from './cells.mjs';

const LINE = '\u2500';
const BAR = '\u2502';
const POINTER = '\u2192';
const THUMBS = '\u2502\u2503\u2588';
const PLACE = /^(?:~|\/|[A-Za-z]:[\\/])/;

const gap = (c) => c === '' || isSpace(c);

export const isPi = (cmd) =>
  cmd.slice(0, 3).some((a) => /(^|[/\\])pi(\.exe|\.cmd|\.js|\.mjs)?$|[/\\]pi-coding-agent[/\\]/i.test(String(a)));

export const isPiTitle = (body) => /^[02];\u03c0 - /.test(body);

export function layersOf(ch, cuts) {
  const tops = [];
  let bar = -1;
  if (!cuts || cuts.length < 2 || cuts.some((c, k) => k && c < cuts[k - 1])) return { tops, bar };
  for (let k = 0; k + 1 < cuts.length; k += 2) {
    const [a, b] = [cuts[k], cuts[k + 1]];
    if (b === a + 1 && a > ch.length - 5 && THUMBS.includes(ch[a])) bar = a;
    else if (b > a) tops.push([a, b]);
  }
  return { tops, bar };
}

export function isBorder(ch) {
  const n = ch.length;
  if (n < 4 || ch[0] !== LINE || ch[1] !== LINE || ch[n - 1] !== LINE) return false;
  let lines = 0;
  for (const c of ch) if (c === LINE) lines++;
  return 2 * lines > n;
}

export function quoteOf(ch, end) {
  let x = 0;
  while (x < end && gap(ch[x])) x++;
  const bars = [];
  while (x < end && ch[x] === BAR && (x + 1 >= end || gap(ch[x + 1]))) {
    bars.push(x);
    const next = x + 2;
    x++;
    while (x < end && gap(ch[x])) x++;
    if (x !== next) break;
  }
  if (!bars.length) return null;
  let last = end - 1;
  while (last > x && gap(ch[last])) last--;
  if (x < end && (isBox(ch[x]) || isEdge(ch[last]))) return null;
  return { bars, from: x < end ? x : -1 };
}

export function framed(rowAt, y, x) {
  for (const step of [-1, 1]) {
    for (let k = y + step; Math.abs(k - y) < 200; k += step) {
      const ch = rowAt(k);
      if (!ch) break;
      if (isColumnRule(ch[x])) continue;
      if (isJunction(ch[x])) return true;
      break;
    }
  }
  return false;
}

export function pointerAt(ch) {
  let x = 0;
  while (x < ch.length && gap(ch[x])) x++;
  return x < 4 && ch[x] === POINTER && gap(ch[x + 1] ?? ' ') ? x : -1;
}

export function gapsIn(ch, a, b, least) {
  let out = null;
  for (let x = a; x < b; x++) {
    if (!gap(ch[x])) continue;
    let e = x;
    while (e < b && gap(ch[e])) e++;
    if (x > a && e < b && e - x >= least) for (let k = x; k < e; k++) (out ??= new Set()).add(k);
    x = e;
  }
  return out;
}

export function nameAt(ch, end) {
  if (!PLACE.test(ch.slice(0, 3).join(''))) return -1;
  for (let x = 3; x + 3 < end; x++) if (ch[x] === '\u2022' && isSpace(ch[x - 1]) && isSpace(ch[x + 1])) return x + 2;
  return -1;
}

export function titleParts(text) {
  const m = /^(\u03c0 - )(?:([\s\S]+)( - ))?([\s\S]*)$/.exec(text);
  return m ? [m[1], m[2] ?? '', m[3] ?? '', m[4]] : null;
}
