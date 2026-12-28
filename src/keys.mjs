const ROWS = [
  ['qwertyuiop[]', '\u0636\u0635\u062b\u0642\u0641\u063a\u0639\u0647\u062e\u062d\u062c\u0686'],
  ["asdfghjkl;'", '\u0634\u0633\u06cc\u0628\u0644\u0627\u062a\u0646\u0645\u06a9\u06af'],
  ['zxcvbnm,', '\u0638\u0637\u0632\u0631\u0630\u062f\u067e\u0648'],
  ['dnmcx;', '\u064a\u0649\u0629\u0624\u0621\u0643'],
  ["ertyuiop", '\u05e7\u05e8\u05d0\u05d8\u05d5\u05df\u05dd\u05e4'],
  ['asdfghjkl;', '\u05e9\u05d3\u05d2\u05db\u05e2\u05d9\u05d7\u05dc\u05da\u05e3'],
  ['zxcvbnm,.', '\u05d6\u05e1\u05d1\u05d4\u05e0\u05de\u05e6\u05ea\u05e5'],
  ['0123456789', '\u06f0\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7\u06f8\u06f9'],
  ['0123456789', '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'],
];
const BASE = new Map(ROWS.flatMap(([keys, letters]) => [...letters].map((c, k) => [c.codePointAt(0), keys.charCodeAt(k)])));
const SHORTCUT = 2 | 4 | 8;
const CTRL = 4;
const LOCKS = 64 | 128;
const KITTY = /^\x1b\[(\d+)(?::\d*)?(?::(\d+))?(?:;(\d+)(?::1)?(?:;[\d:]*)?)?u$/;
export const IDLE = /\x1b\[(?:[IO]|[\d;:]*:3[A-Za-z~])/g;

export function withBaseKey(seq, code, shifted, rest, alternates = true) {
  const base = BASE.get(Number(code));
  const mods = Number(/^;(\d+)/.exec(rest)[1]) - 1;
  if (!base || !(mods & SHORTCUT)) return seq;
  return alternates ? `\x1b[${code}:${shifted || ''}:${base}${rest}u` : `\x1b[${base}${rest}u`;
}

export function shortcut(text) {
  const key = text.replace(IDLE, '');
  if (key === '\x1b') return 'escape';
  if (key.length === 1 && key >= '\x01' && key <= '\x1a') return `ctrl+${String.fromCharCode(key.charCodeAt(0) + 96)}`;
  const m = KITTY.exec(key);
  if (!m) return '';
  const code = Number(m[2]) || BASE.get(Number(m[1])) || Number(m[1]);
  const mods = ((Number(m[3]) || 1) - 1) & ~LOCKS;
  if (code === 27 && !mods) return 'escape';
  return mods === CTRL && code >= 97 && code <= 122 ? `ctrl+${String.fromCharCode(code)}` : '';
}
