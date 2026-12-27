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

export function withBaseKey(seq, code, shifted, rest) {
  const base = BASE.get(Number(code));
  const mods = Number(/^;(\d+)/.exec(rest)[1]) - 1;
  return base && mods & SHORTCUT ? `\x1b[${code}:${shifted || ''}:${base}${rest}u` : seq;
}
