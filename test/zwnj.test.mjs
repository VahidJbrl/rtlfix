import { test } from 'node:test';
import assert from 'node:assert/strict';
import { halfSpaces, WordBook } from '../src/zwnj.mjs';

const HALF = '\u200c';
const joinedUp = (s) => s.replaceAll('|', '');
const marked = (text, book) => {
  const at = new Set(halfSpaces(text, book));
  return [...text].map((c, i) => (at.has(i) ? `${c}|` : c)).join('');
};
const words = (s) => s.trim().split(/\s+/);

test('a verb gets its half-space back after its prefix', () => {
  for (const w of words(`
    می|شود نمی|شود می|کند می|کنند نمی|کنم می|خواهید می|توانیم می|گیرند می|بینمش می|رفت می|گفتند نمی|دانست می|نویسد می|آید می|آورند
    می|اندازد برمی|گردد برنمی|گردد درمی|آورد می|شه نمی|شه می|کنه می|خوام می|گه می|دونم می|ده می|توان نمی|توان می|یابد می|فهماند
  `)) assert.equal(marked(joinedUp(w)), w);
});

test('a word that only begins like a verb stays whole', () => {
  for (const w of words('میان میانگین میدان میز میزان میهن میل میلاد میلیون میراث میوه میخ میله مینا میهمان میدانی میگو نمیرد')) assert.equal(marked(w), w);
  assert.equal(marked('میدانی چرا'), 'می|دانی چرا');
});

test('plurals, and words that end in a silent he, get their half-space back', () => {
  for (const w of words(`
    کتاب|ها فایل|های بخش|هایی دوست|هایم دستگاه|ها راه|های آن|ها این|ها برنامه|ها نسخه|های پنجره|ی نسخه|ی همه|ی شده|ی آینده|ی داده|ی مقاله|ی
    لحظه|ای نسخه|ای برنامه|ای تازه|ای شده|اند گفته|ایم کرده|ام برنامه|اش همه|شان آماده|اید نرفته|اند
  `)) assert.equal(marked(joinedUp(w)), w);
  for (const w of words('تنها تنهایی انتها نهایی منتها اشتها نهایت گاهی راهی کوتاهی آگاهی گروهی بدهی توجهی الهی ماهی ابهام اتهام سهام جهات روزهای کارهای فرماندهی')) assert.equal(marked(w), w);
});

test('where two nouns share their letters, the word after them decides', () => {
  assert.equal(marked('نامهای تازه'), 'نام|های تازه');
  assert.equal(marked('نامهای که رسید'), 'نامه|ای که رسید');
  assert.equal(marked('حرفهای من'), 'حرف|های من');
  assert.equal(marked('عکاس حرفهای.'), 'عکاس حرفه|ای.');
});

test('compounds and comparisons get their half-space back', () => {
  for (const w of words(`
    نرم|افزار سخت|افزار به|روز به|روزرسانی به|عنوان به|هم|ریخته پیش|بینی پیش|نویس اندازه|گیری برنامه|نویسی برنامه|نویس|ها جمع|بندی ذخیره|سازی پیاده|سازی
    هیچ|کدام همین|طور همان|جا یک|بار سه|شنبه بی|نهایت بی|اثر هم|زمان گفت|وگو جست|وجو ثبت|شده خوانده|نشده تعیین|شده قابل|استفاده نیم|فاصله
    بزرگ|تر مهم|ترین سریع|تر قوی|تر پیچیده|تر آرام|آرام قدم|به|قدم راست|به|چپ بین|المللی پی|دی|اف آی|پی بی|بی|سی درحالی|که
  `)) assert.equal(marked(joinedUp(w)), w);
});

test('ordinary words that look like compounds or comparisons stay whole', () => {
  for (const w of words(`
    بهتر بهترین بیشتر کمتر دفتر دختر مشتری لیتر کیلومتر کلاستر والتر بهار بهانه بهداشت همسر همکار همسایه همانند بیشینه بیمار بیان پیام پیشرفت پیشنهاد
    پیشنهادی ایمیل آیفون جزئیات مالیات خصوصیات سیزده پانزده سیصد هفتصد پسندیده استخوان راهنما راهنمایی شناسنامه پیگیری دستگیری انکار شکار هشدار
    بیدار پایدار مقدار طرفدار قرآن همایش دانشجویی نامهربان اینکه اینجا آنجا سیاست ابتکار اسلایدهای پیشنهادهای رویکردهای
  `)) assert.equal(marked(w), w);
});

test('a word that already has a half-space, short vowels and Arabic letter forms are respected', () => {
  assert.deepEqual(halfSpaces(`می${HALF}شود و کتاب${HALF}هایشان`), []);
  assert.equal(marked('لحظه\u0650ای'), 'لحظه\u0650|ای');
  assert.equal(marked('ميشود'), 'مي|شود');
  assert.deepEqual(halfSpaces('plain English, 12 and سلام'), []);
});

test('a compound seen with its half-space in the conversation is known from then on', () => {
  const book = new WordBook();
  assert.equal(marked('رباتچک'), 'رباتچک');
  book.learn(`یک ربات${HALF}چک تازه و یک پنجره${HALF}`);
  assert.equal(marked('رباتچک', book), 'ربات|چک');
  assert.equal(marked('پنجره', book), 'پنجره');
  book.learn('کار\u200cها');
  assert.equal(book.splits('کارها'), null);
});
