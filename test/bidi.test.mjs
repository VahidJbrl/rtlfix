import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reorderLine, resolveLevels, resolveClasses, bidiClass, isRtlLetter, needsLtrMark, paragraphLevel, mirrorOf, fromVisual, visualOrder, leansRtl,
  R, AL, L, EN, AN, ON, BN, CLASS_NAMES,
} from '../src/bidi.mjs';

const levels = (s, pl, opts) => [...resolveLevels([...s].map((c) => c.codePointAt(0)), pl, opts)];
const cls = (names) => Uint8Array.from(names.split(' ').map((n) => CLASS_NAMES.indexOf(n)));

test('RTL paragraph: Persian reversed, English and numbers stay left-to-right', () => {
  assert.equal(reorderLine('سلام world 123'), 'world 123 مالس');
  assert.equal(reorderLine('فایل server.py را ببین.'), '.نیبب ار server.py لیاف');
  assert.equal(reorderLine('نسخه ۲٫۰ آماده است'), 'تسا هدامآ ۲٫۰ هخسن');
});

test('LTR paragraph: only the right-to-left run is reversed', () => {
  assert.equal(reorderLine('Python یک زبان است'), 'Python تسا نابز کی');
  assert.equal(reorderLine('abc שלום def'), 'abc םולש def');
  assert.equal(reorderLine('hello سلام 123 world'), 'hello 123 مالس world');
});

test('a sentence that starts with a number is still right-to-left', () => {
  assert.equal(paragraphLevel([...'۳ فایل تغییر کرد'].map((c) => c.codePointAt(0))), 1);
  assert.equal(paragraphLevel([...'2026 سال خوبی بود'].map((c) => c.codePointAt(0))), 1);
  assert.equal(reorderLine('۳ فایل'), 'لیاف ۳');
});

test('brackets are mirrored only at right-to-left levels', () => {
  assert.equal(reorderLine('سلام (دنیا) test خوب'), 'بوخ test (ایند) مالس');
  assert.equal(reorderLine('سلام foo(bar) خوب'), 'بوخ foo(bar) مالس');
  assert.equal(reorderLine('test (سلام) test'), 'test (مالس) test');
  assert.equal(reorderLine('«سلام» گفت'), 'تفگ «مالس»');
  assert.equal(mirrorOf('≤'.codePointAt(0)), '≥'.codePointAt(0));
});

test('an empty call pair stays with its function name', () => {
  assert.equal(reorderLine('از dict.get() استفاده کن'), 'نک هدافتسا dict.get() زا');
  assert.equal(reorderLine('از sorted() یا list.sort() استفاده کن'), 'نک هدافتسا list.sort() ای sorted() زا');
  assert.equal(reorderLine('سلام () خوب'), 'بوخ () مالس');
  assert.deepEqual(levels('از f() کن', 1, { glue: false }), [1, 1, 1, 2, 1, 1, 1, 1, 1]);
});

test('explicit marks, embeddings and isolates', () => {
  assert.deepEqual(levels('ab\u200fcd', 0), [0, 0, 1, 0, 0]);
  assert.deepEqual(levels('\u2067ab\u2069 x', 0), [0, 2, 2, 0, 0, 0]);
  assert.deepEqual([...resolveClasses(cls('L RLE L PDF L'), 0)], [0, 0, 2, 2, 0]);
  assert.deepEqual([...resolveClasses(cls('AN RLE NSM'), 0)], [2, 2, 1]);
  assert.deepEqual([...resolveClasses(cls('R LRO R R PDF'), 1)], [1, 1, 2, 2, 1]);
});

test('character classes come from the Unicode data', () => {
  assert.equal(bidiClass('a'.codePointAt(0)), L);
  assert.equal(bidiClass('س'.codePointAt(0)), AL);
  assert.equal(bidiClass('ש'.codePointAt(0)), R);
  assert.equal(bidiClass(0x0661), AN);
  assert.equal(bidiClass(0x06f1), EN);
  assert.equal(bidiClass(0x061c), AL);
  assert.equal(bidiClass(0x00bd), ON);
  assert.equal(bidiClass(0x200d), BN);
  for (const cp of [0xfb50, 0xfdf2, 0xfe70, 0xfefc]) assert.ok(isRtlLetter(cp), cp.toString(16));
  assert.equal(isRtlLetter('۱'.codePointAt(0)), false);
  assert.equal(isRtlLetter(0xfdff), false);
});

const rev = (s) => [...s].reverse().join('');
const shown = (s, pl) => {
  const cps = [...s].map((c) => c.codePointAt(0));
  return String.fromCodePoint(...visualOrder(resolveLevels(cps, pl, { glue: false })).map((k) => cps[k]));
};
const readBack = (s, pl) => {
  const cps = [...s].map((c) => c.codePointAt(0));
  const r = fromVisual(cps, pl);
  return { text: String.fromCodePoint(...visualOrder(r.levels).map((k) => cps[k])), ok: r.ok, pen: r.pen };
};
const worse = (a, b) => !a.ok || a.pen > b.pen;

test('a line put in display order without mirrored brackets is read back', () => {
  const lines = [
    [`Goodreads 4.3 · )The Hobbit، 1937( ${rev('کتاب')}`, `${'کتاب'} (The Hobbit، 1937) · Goodreads 4.3`],
    [`.${rev('هم هستند')} )95%`, '95%) هم هستند.'],
    [`${rev('دنیا')} %95 ${rev('سلام')}`, 'سلام 95% دنیا'],
    [`${rev('بعدی')} و )RT 92% / 96% ،2025( 2 ${rev('نسخه')}`, 'نسخه 2 (2025، RT 92% / 96%) و بعدی'],
    [`${rev('است')} 100$ ${rev('قیمت')}`, 'قیمت $100 است'],
  ];
  for (const [visual, logical] of lines) {
    assert.equal(shown(logical, 1), visual);
    const back = readBack(visual, 1);
    assert.deepEqual([back.text, back.ok], [logical, true]);
    assert.ok(worse(readBack(visual, 0), back), visual);
  }
});

test('an English line keeps its order when read back', () => {
  const visual = `The Hobbit (1937 ،${rev('هابیت')}) · 5 ${rev('از')} 4.3 ${rev('امتیاز')}`;
  const logical = 'The Hobbit (هابیت، 1937) · امتیاز 4.3 از 5';
  assert.equal(shown(logical, 0), visual);
  const back = readBack(visual, 0);
  assert.deepEqual([back.text, back.ok], [logical, true]);
  assert.ok(worse(readBack(visual, 1), back));
});

test('a number between English and Persian is read back where it belongs', () => {
  const lines = [
    [`Mary Smith 2025 ${rev('در')} Python ${rev('را یاد گرفت')}.`, 'Mary Smith در 2025 Python را یاد گرفت.', 0],
    [`PDF 10 ${rev('قسط')} ${rev('آخرین')} ،${rev('فاکتور')} June 2026`, 'PDF فاکتور، آخرین قسط 10 June 2026', 0],
    [`Python 3.12 ${rev('بهتر از')} Java ${rev('است')}`, 'Python 3.12 بهتر از Java است', 0],
    [`UTF-8 ${rev('را همین حالا فعال کنید')}.`, 'UTF-8 را همین حالا فعال کنید.', 0],
    [`.${rev('برسد')} Nov 30 ${rev('بسته باید تا')}`, 'بسته باید تا Nov 30 برسد.', 1],
    [`${rev('را ببینید')} E Main St 12 ${rev('آدرس')}`, 'آدرس 12 E Main St را ببینید', 1],
    [`${rev('است')} Green Lot 1 ${rev('پارکینگ')}`, 'پارکینگ Green Lot 1 است', 1],
    [`.Misc ۴ و Notes ۱، Photos ۲ ،۱ ${rev('پوشه اصلی')}`, 'پوشه اصلی ۱، Notes ۱، Photos ۲ و Misc ۴.', 1],
    [`.${rev('آمد')} Linux ${rev('برای')} Windows 11 ${rev('نسخه')}`, 'نسخه Windows 11 برای Linux آمد.', 1],
  ];
  for (const [visual, logical, pl] of lines) {
    assert.equal(shown(logical, pl), visual);
    const back = readBack(visual, pl);
    assert.deepEqual([back.text, back.ok], [logical, true]);
  }
});

test('Persian digits read in Persian order next to English words, Latin digits stay with the English words', () => {
  const cases = [
    ['از Atlas ۲٫۴ تا ۲٫۸ برابر', `${rev('برابر')} ۲٫۸ ${rev('تا')} ۲٫۴ Atlas ${rev('از')}`],
    ['حجم ۱۲ MB است', `${rev('است')} MB ۱۲ ${rev('حجم')}`],
    ['پوشه Notes ۱، Photos ۲ خالی', `${rev('خالی')} ۲ Photos ،۱ Notes ${rev('پوشه')}`],
    ['متن it is ۳ here است', `${rev('است')} it is ۳ here ${rev('متن')}`],
    ['مدل GPT-۴ و ۷B است', `${rev('است')} ۷B ${rev('و')} GPT-۴ ${rev('مدل')}`],
    ['کارت GPU 1 آزاد', `${rev('آزاد')} GPU 1 ${rev('کارت')}`],
    ['آدرس 12 E Main St است', `${rev('است')} 12 E Main St ${rev('آدرس')}`],
  ];
  for (const [logical, visual] of cases) assert.equal(reorderLine(logical, 1), visual);
  assert.equal(reorderLine('it has ۳ items', 0), 'it has ۳ items');
  assert.equal(shown('از Atlas ۲٫۴ تا', 1), `${rev('تا')} Atlas ۲٫۴ ${rev('از')}`);
});

test('a number joined to an English word by a sign stays whole, and so does a range in front of an English word', () => {
  for (const whole of ['4-bit', '03_notes.pdf', '12(b)', '$1.99/lb', '25°C', '-5°C', '+5°C', '10/12/data.csv', '8-10GB', '3-4 PM', '2×32 GB']) {
    assert.equal(reorderLine(`مدل ${whole} است`), `${rev('است')} ${whole} ${rev('مدل')}`, whole);
  }
  assert.equal(reorderLine('نسخه 3.5 است'), `${rev('است')} 3.5 ${rev('نسخه')}`);
  assert.equal(reorderLine('بازه 5-داده است'), `${rev('است')} ${rev('داده')}-5 ${rev('بازه')}`);
});

test('a number in Latin digits keeps its signs, parts and groups in the order they are written', () => {
  const whole = ['2030-04-15', '212-555-1234', '(212) 555-1234', '+1 212 555 1234', '0912 345 6789', '1234 5678 1234 5678', '2001-2015', '2003\u20132005', '24\u00d736', '30 \u00d7 20 \u00d7 10',
    '7.5\u21926.5', '7.5 \u2192 6.5', '-4.25', '+0.25%', '\u22120.5%', '\u00b10.5', '~20', '<5', '$99.99', '-$5.5', '$10-$20', '95%', '#1123', '25\u00b0', '3/8', '10:30'];
  for (const n of whole) {
    assert.equal(reorderLine(`سود ${n} است`), `${rev('است')} ${n} ${rev('سود')}`, n);
    assert.equal(reorderLine(`سود «${n}»، خوب`), `${rev('خوب')} ،«${n}» ${rev('سود')}`, n);
    assert.equal(reorderLine(`The word سود ${n} is`, 0), `The word ${n} ${rev('سود')} is`, n);
  }
  assert.equal(reorderLine('سود \u25b2+2.5% است'), `${rev('است')} +2.5%\u25b2 ${rev('سود')}`);
  assert.equal(reorderLine('تخفیف 50% Beta Store رد شد'), `${rev('رد شد')} 50% Beta Store ${rev('تخفیف')}`);
  const rest = [
    ['1- مورد اول', `${rev('مورد اول')} -1`],
    ['ضرر 0.5%- و $250- بود', `${rev('بود')} -$250 ${rev('و')} -0.5% ${rev('ضرر')}`],
    ['از 1، 2، 3 و 4.', `.4 ${rev('و')} 3 ،2 ،1 ${rev('از')}`],
    ['سال 2024 (30 نفر)', `(${rev('نفر')} 30) 2024 ${rev('سال')}`],
    ['صفحه ۲۵-۳۰ و دقت ۹۵٪ است', `${rev('است')} ٪۹۵ ${rev('و دقت')} ۳۰-۲۵ ${rev('صفحه')}`],
  ];
  for (const [logical, visual] of rest) assert.equal(reorderLine(logical, 1), visual);
  assert.equal(shown('سود 2030-04-15 است', 1), `${rev('است')} 15-04-2030 ${rev('سود')}`);
});

test('a number that a direction mark set apart from the English word before it is read back with the mark', () => {
  const drop = (s, pl) => {
    const cps = [...s].map((c) => c.codePointAt(0));
    return String.fromCodePoint(...visualOrder(resolveLevels(cps, pl, { glue: false })).map((k) => cps[k]).filter((cp) => cp !== 0x200f));
  };
  for (const [text, pl] of [['از Atlas \u200f2.4 تا 2.8 برابر', 1], ['Atlas \u200f2.4 تا 2.8 برابر کمتر', 0], ['از Atlas \u200f۲٫۴ تا و Nova \u200f۵٫۱ تا', 1]]) {
    const cps = [...drop(text, pl)].map((c) => c.codePointAt(0));
    const r = fromVisual(cps, pl);
    const order = visualOrder(r.levels);
    assert.equal(String.fromCodePoint(...order.map((k) => cps[k])), text.replace(/\u200f/g, ''));
    assert.equal(r.ok, true);
    const marks = [...text].map((c, j) => (c === '\u200f' ? j : -1)).filter((j) => j >= 0).map((j, n) => j - n);
    assert.deepEqual(r.turns.map((k) => order.indexOf(k)), marks);
  }
  const plain = [...shown('از Atlas 2.4 تا 2.8 برابر', 1)].map((c) => c.codePointAt(0));
  assert.deepEqual(fromVisual(plain, 1).turns, []);
});

test('an English date stays whole when read back, and a long number is not taken for its day', () => {
  const lines = [
    ['شماره سفارش E5TRK2 است، تحویل تا May 12, 2027.', 1],
    ['نسخه جدید S3 است و پشتیبانی تا January 15, 2028.', 1],
    ['Oak Street, Apt 12, Springfield, IL 62704. این نشانی از March 2025 ثبت شده و از آن موقع', 0],
  ];
  for (const [logical, pl] of lines) {
    const visual = shown(logical, pl);
    const back = readBack(visual, pl);
    assert.deepEqual([back.text, back.ok], [logical, true]);
    assert.ok(worse(readBack(visual, 1 - pl), back), logical);
  }
});

test('a Persian line that starts with an English word leans right to left, English and code do not', () => {
  const lean = (s) => leansRtl([...s].map((c) => c.codePointAt(0)));
  for (const s of ['Python یک زبان ساده است', 'Node 18 برای Linux Mint الان Stable است.', 'VS Code ممکن است کند شود:']) assert.ok(lean(s), s);
  for (const s of ['The word for hello is سلام', 'Hello سلام world', 'print("سلام دنیا")', 'x = 1  # مقدار اولیه']) assert.ok(!lean(s), s);
});

test('right-to-left letters and Arabic digits need a left-to-right mark to keep their drawn order, nothing else does', () => {
  for (const cp of [0x05d0, 0x0627, 0x06cc, 0xfeb3, 0xfefb, 0x0661]) assert.ok(needsLtrMark(cp), cp.toString(16));
  for (const cp of [0x41, 0x31, 0x06f1, 0x20, 0x28, 0x064b, 0x060c, 0x200c, 0x2502]) assert.ok(!needsLtrMark(cp), cp.toString(16));
});
