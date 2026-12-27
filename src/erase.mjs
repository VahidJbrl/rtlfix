import { cpWidth } from './width.mjs';
import { isSpace } from './cells.mjs';

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WORDS = new Intl.Segmenter(undefined, { granularity: 'word' });
const JOINERS = '/-+\\~_.';
const PASTED = /\[paste #\d+(?: (?:\+\d+ lines|\d+ chars))?\]/g;
const PICTURE = /\p{Extended_Pictographic}/u;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;

const blank = (c) => c === '' || isSpace(c);
const wide = (c) => Boolean(c) && cpWidth(c.codePointAt(0)) === 2;
const graphemes = (text) => Array.from(GRAPHEMES.segment(text), (s) => s.segment);

function widthOf(grapheme) {
  if (PICTURE.test(grapheme) && /[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}]/u.test(grapheme)) return 2;
  return cpWidth(grapheme.codePointAt(0)) || 0;
}

const columnsOf = (text) => graphemes(text).reduce((n, g) => n + widthOf(g), 0);

function textEnd(ch) {
  let e = ch.length;
  while (e > 0 && blank(ch[e - 1]) && !(ch[e - 1] === '' && wide(ch[e - 2]))) e--;
  return e;
}

function lineOf(ch) {
  const at = [];
  let text = '';
  ch.forEach((c, k) => {
    for (let n = 0; n < c.length; n++) at.push(k);
    text += c;
  });
  return { text, at };
}

export function wordAt(ch, x) {
  const { text, at } = lineOf(ch);
  const parts = Array.from(WORDS.segment(text), ({ segment, index, isWordLike }) => {
    const joins = JOINERS.includes(segment);
    return { a: at[index], z: at[index + segment.length] ?? ch.length, joins, word: joins || isWordLike };
  });
  let a = parts.findIndex((p) => x >= p.a && x < p.z);
  if (a < 0) return [x, x + 1];
  let z = a;
  const joined = (p, q) => p && q && p.word && q.word && (p.joins || q.joins);
  while (joined(parts[a - 1], parts[a])) a--;
  while (joined(parts[z], parts[z + 1])) z++;
  return [parts[a].a, parts[z].z];
}

function pastedAt(ch, x) {
  const { text, at } = lineOf(ch);
  for (const m of text.matchAll(PASTED)) {
    const a = at[m.index];
    const b = at[m.index + m[0].length - 1];
    if (x >= a && x <= b) return [a, b];
  }
  return null;
}

const lengthOf = (text) => graphemes(text.replace(PASTED, '#')).length;

export function eraseSelection(rows, [y1, x1], [y2, x2], caret) {
  const cols = rows[0].length;
  const starts = rows.map((ch) => ch.findIndex((c) => !blank(c))).filter((x) => x >= 0);
  const pad = Math.min(3, caret, ...starts);
  const room = cols - 2 * pad - (pad ? 0 : 1);
  const ends = rows.map((ch) => Math.max(pad, textEnd(ch)));
  const used = rows.map((ch, y) => columnsOf(ch.slice(pad, ends[y]).join('')));
  if (rows.slice(y1, y2 + 1).some((ch) => ch.some((c) => c.includes('\u200d')))) return null;
  const forced = (y) => {
    const next = y + 1 < rows.length ? rows[y + 1].slice(pad) : [' '];
    const text = next.join('');
    const lead = graphemes(text)[0];
    const row = rows[y].slice(pad, ends[y]).join('');
    if (used[y] >= room - (widthOf(lead) === 2 ? 1 : 0) && !/\s\S/.test(row)) return true;
    if (blank(next[0]) || (!UNSPACED.test(lead) && !UNSPACED.test(row.slice(-1)))) return false;
    const word = UNSPACED.test(lead) ? lead : /^\S*/.exec(text)[0];
    const spaced = isSpace(text[word.length] ?? '') && textEnd(next) > columnsOf(word) ? 1 : 0;
    return used[y] + columnsOf(word) + spaced > room;
  };
  const first = pastedAt(rows[y1], x1);
  const last = pastedAt(rows[y2], x2);
  let from = Math.max(pad, first ? first[0] : x1);
  if (rows[y1][from] === '') from--;
  let to = Math.min(ends[y2], (last ? last[1] : x2) + 1);
  if (rows[y2][to] === '') to++;
  let count = 0;
  for (let y = y1; y <= y2; y++) {
    const a = y === y1 ? from : pad;
    const b = y === y2 ? to : ends[y];
    if (b > a) count += lengthOf(rows[y].slice(a, b).join(''));
    if (y < y2 && !forced(y)) count++;
  }
  if (!count) return null;
  if (to <= pad) return { back: count, ahead: 0, at: [y2, pad] };
  let end = last ? Math.max(pad, last[0]) : to - 1;
  while (end > pad && rows[y2][end] === '') end--;
  return { back: count - 1, ahead: 1, at: [y2, pad + columnsOf(rows[y2].slice(pad, end).join(''))] };
}
