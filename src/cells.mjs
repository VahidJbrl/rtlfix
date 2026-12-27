export const isBox = (ch) => ch >= '\u2500' && ch <= '\u257f';
export const isJunction = (ch) => isBox(ch) && !'\u2500\u2501\u2550\u2504\u2505\u2508\u2509\u254c\u254d\u2574\u2576\u2578\u257a'.includes(ch);

export const isColumnRule = (ch) => ch === '│' || ch === '┃' || ch === '║' || ch === '┆' || ch === '┊';
export const isEdge = (ch) => isColumnRule(ch) || (ch >= '\u2580' && ch <= '\u259f');

export const isSpace = (ch) =>
  ch === ' ' || ch === '\u00a0' || ch === '\u3000' || ch === '\u202f' ||
  ch === '\u205f' || (ch >= '\u2000' && ch <= '\u200a');
