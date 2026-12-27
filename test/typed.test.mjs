import test from 'node:test';
import assert from 'node:assert/strict';
import { Typed } from '../src/typed.mjs';

const fed = (...parts) => {
  const t = new Typed();
  for (const p of parts) t.feed(Buffer.isBuffer(p) ? p : Buffer.from(p, 'utf8'));
  return t;
};

test('typed text is kept as it is typed, with erased letters taken out', () => {
  assert.equal(fed('سلام', ' دنیا').text, 'سلام دنیا');
  assert.equal(fed('سلامم\x7f دنیا').text, 'سلام دنیا');
  assert.equal(fed('یک دو سه\x17چهار').text, 'یک دو چهار');
  assert.equal(fed('خط اول\rخط دوم\x15خط سوم').text, 'خط اول\nخط سوم');
});

test('keys, mouse reports and pasted text are told apart', () => {
  assert.equal(fed('اب\x1b[Dج\x1b[<0;12;5M\x1b[<0;12;5mد\x1bOAه').text, 'ابجده');
  assert.equal(fed('متن \x1b[200~چسبانده\r\nشده\x1b[201~ تمام').text, 'متن چسبانده\nشده تمام');
  assert.equal(fed('\x1b[200~نیمه', ' دوم\x1b[2', '01~ آخر').text, 'نیمه دوم آخر');
  assert.equal(fed('الف\x1b[', '<0;3;4M', 'ب').text, 'الفب');
});

test('a letter split between two reads is joined again', () => {
  const bytes = Buffer.from('کتاب', 'utf8');
  assert.equal(fed(bytes.subarray(0, 3), bytes.subarray(3)).text, 'کتاب');
});

test('only text long enough to tell apart, and typed in that order, counts as known', () => {
  const t = fed('این بخش مهم است و با style رسمی نوشته شد');
  assert.equal(t.knows('با style رسمی نوشته'), 2);
  assert.equal(t.knows('با style، رسمی نوشته'), 1);
  assert.equal(t.knows('رسمی نوشته style با'), 0);
  assert.equal(t.knows('مهم'), null);
  assert.equal(new Typed().knows('این بخش مهم است'), 0);
});

test('a selection deleted with one key leaves the rest of the typed text as it is', () => {
  const t = fed('این یک متن ساده است');
  t.cut('متن');
  t.feed(Buffer.from('\x7f', 'latin1'));
  assert.equal(t.text, 'این یک  ساده است');
  t.feed(Buffer.from('\x7f', 'latin1'));
  assert.equal(t.text, 'این یک  ساده اس');
  const z = fed('می\u200cخواهم این را بنویسم');
  z.cut('میخواهم این');
  z.feed(Buffer.from('\x1b[3~', 'latin1'));
  z.feed(Buffer.from('\x7f', 'latin1'));
  assert.equal(z.text, ' را بنویس');
  const n = fed('چیزی دیگر');
  n.cut('ناپیدا');
  n.feed(Buffer.from('\x7f', 'latin1'));
  assert.equal(n.text, 'چیزی دیگر');
});

test('a short line counts as known only when it was typed as a whole line', () => {
  const t = fed('سلام API\rAPI چیه');
  assert.equal(t.knows('API چیه'), 2);
  assert.equal(t.knows('سلام API'), 2);
  assert.equal(t.knows('API سلام'), null);
  assert.equal(t.knows('چیه API'), null);
  assert.equal(new Typed().knows('سلام'), 0);
});

test('half-spaces are found again where they were typed', () => {
  const t = fed('این می\u200cشود و کتاب\u200cها');
  assert.deepEqual(t.halves('میشود و'), [1]);
  assert.deepEqual(t.halves('❯ این میشود و کتابها'), [7, 17]);
  assert.equal(t.halves('چیز دیگر'), null);
  assert.equal(fed('متن ساده').halves('متن'), null);
});
