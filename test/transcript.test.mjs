import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync, realpathSync, utimesSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transcript, signature, shape, textsOf } from '../src/transcript.mjs';

function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rtlfix-tr-')));
  const cwd = join(root, 'work');
  const cfg = join(root, 'cfg');
  const dir = join(cfg, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(dir, { recursive: true });
  return { cwd, cfg, dir, env: { CLAUDE_CONFIG_DIR: cfg }, done: () => rmSync(root, { recursive: true, force: true }) };
}

const line = (o) => `${JSON.stringify(o)}\n`;
const answer = (text) => line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });

test('a signature keeps only letters and digits, and a link keeps its text but not its address', () => {
  assert.equal(signature('Alpha-100: 120 در [فروشگاه شمال](https://example.com/a) است.'), 'alpha100120درفروشگاهشمالاست');
  assert.equal(signature('**2. Beta  X** — ok'), '2betaxok');
  assert.equal(shape('**2. Beta X**: 155 [شمال](https://example.com) «این»'), '2.betax:155شمال«این»');
  assert.equal(shape('مثلا' + String.fromCodePoint(0x64b) + ' (x' + String.fromCodePoint(0x200c, 0xfe0f) + ')'), 'مثلا(x)');
});

test('the text of answers, thinking, prompts, tool calls and tool results is collected', () => {
  assert.deepEqual(textsOf({ type: 'user', message: { role: 'user', content: 'یک سؤال کوتاه' } }), ['یک سؤال کوتاه']);
  assert.deepEqual(textsOf({
    type: 'assistant',
    message: {
      content: [
        { type: 'thinking', thinking: 'فکر' },
        { type: 'text', text: 'پاسخ' },
        { type: 'tool_use', name: 'AskUserQuestion', input: { questions: [{ question: 'کدام؟', options: [{ label: 'الف' }] }] } },
      ],
    },
  }), ['فکر', 'پاسخ', 'کدام؟', 'الف']);
  assert.deepEqual(textsOf({ type: 'user', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: 'خروجی' }] }] } }), ['خروجی']);
  assert.deepEqual(textsOf({ type: 'summary', summary: 'خلاصه' }), ['خلاصه']);
  assert.deepEqual(textsOf(null), []);
});

test('the session of the Claude Code that rtlfix started is found and followed as it grows', () => {
  const s = setup();
  try {
    const since = Date.now();
    mkdirSync(join(s.cfg, 'sessions'));
    writeFileSync(join(s.cfg, 'sessions', '4242.json'), JSON.stringify({ pid: 4242, sessionId: 'abc-123', cwd: s.cwd, startedAt: since + 50 }));
    writeFileSync(join(s.cfg, 'sessions', '17.json'), JSON.stringify({ pid: 17, sessionId: 'old-1', cwd: s.cwd, startedAt: since - 3600e3 }));
    writeFileSync(join(s.dir, 'abc-123.jsonl'), answer('سلام دنیا، این یک پیام آزمایشی است.'));
    writeFileSync(join(s.dir, 'old-1.jsonl'), answer('متن یک گفتگوی دیگر که ربطی به این ندارد.'));
    const t = new Transcript({ cwd: s.cwd, env: s.env, since });
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('این یک پیام آزمایشی'), 2);
    assert.equal(t.knows('آزمایشی پیام یک این'), 0);
    assert.equal(t.knows('سلام'), null);
    assert.equal(t.knows('گفتگوی دیگر که ربطی'), 0);
    const version = t.version;
    assert.equal(t.refresh(), false);
    appendFileSync(join(s.dir, 'abc-123.jsonl'), answer('پاسخ دوم با Alpha-100 و قیمت 120 آمد.'));
    assert.equal(t.refresh(), true);
    assert.ok(t.version > version);
    assert.equal(t.knows('پاسخ دوم با Alpha-100 و قیمت 120'), 2);
    assert.equal(t.knows('پاسخ دوم با Alpha-100 و قیمت 120 (آمد'), 1);
    assert.equal(t.knows('قیمت 120 و Alpha-100 با پاسخ دوم'), 0);
    assert.equal(t.knows('پاسخ دوم با Alpha-100 و، قیمت 120'), 1);
  } finally {
    s.done();
  }
});

test('a line is only read once it is complete, and a rewritten file is read again', () => {
  const s = setup();
  try {
    const since = Date.now();
    mkdirSync(join(s.cfg, 'sessions'));
    writeFileSync(join(s.cfg, 'sessions', '9.json'), JSON.stringify({ pid: 9, sessionId: 's-1', cwd: s.cwd, startedAt: since }));
    const file = join(s.dir, 's-1.jsonl');
    const full = answer('یک پاسخ که در دو تکه نوشته می\u200cشود.');
    writeFileSync(file, full.slice(0, 40));
    const t = new Transcript({ cwd: s.cwd, env: s.env, since });
    assert.equal(t.refresh(), false);
    assert.equal(t.knows('پاسخ که در دو تکه'), 0);
    appendFileSync(file, full.slice(40));
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('پاسخ که در دو تکه'), 2);
    writeFileSync(file, answer('متن تازه پس از بازنویسی'));
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('متن تازه پس از بازنویسی'), 2);
  } finally {
    s.done();
  }
});

test('without a session record, the session files written since rtlfix started are followed', () => {
  const s = setup();
  try {
    const since = Date.now();
    writeFileSync(join(s.dir, 'new.jsonl'), answer('این پاسخ پس از شروع نوشته شد.'));
    writeFileSync(join(s.dir, 'old.jsonl'), answer('این پاسخ خیلی قبل نوشته شده بود.'));
    utimesSync(join(s.dir, 'new.jsonl'), new Date(since - 500), new Date(since - 500));
    utimesSync(join(s.dir, 'old.jsonl'), new Date(since - 86400e3), new Date(since - 86400e3));
    const t = new Transcript({ cwd: s.cwd, env: s.env, since });
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('این پاسخ پس از شروع'), 2);
    assert.equal(t.knows('این پاسخ خیلی قبل'), 0);
  } finally {
    s.done();
  }
});

const filler = (n) => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'x'.repeat(n) }] } });

test('an answer from earlier in a long session is found as rtlfix reads back through the file', () => {
  const s = setup();
  try {
    const since = Date.now();
    mkdirSync(join(s.cfg, 'sessions'));
    writeFileSync(join(s.cfg, 'sessions', '31.json'), JSON.stringify({ pid: 31, sessionId: 'long-1', cwd: s.cwd, startedAt: since }));
    const file = join(s.dir, 'long-1.jsonl');
    writeFileSync(file, answer('پاسخ قدیمی درباره نصب برنامه روی سرور اول.'));
    for (let k = 0; k < 12; k++) appendFileSync(file, filler(1024 * 1024));
    appendFileSync(file, answer('پاسخ تازه درباره همان برنامه.'));
    let now = since;
    const t = new Transcript({ cwd: s.cwd, env: s.env, since, clock: () => now });
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('پاسخ تازه درباره همان برنامه'), 2);
    assert.equal(t.knows('پاسخ قدیمی درباره نصب برنامه'), 0);
    let told = 0;
    for (let k = 0; k < 6; k++) {
      now += 1000;
      if (t.refresh()) told++;
    }
    assert.equal(told, 1);
    assert.equal(t.knows('پاسخ قدیمی درباره نصب برنامه'), 2);
    assert.equal(t.knows('پاسخ قدیمی درباره نصب برنامه، روی سرور اول'), 1);
  } finally {
    s.done();
  }
});

test('a line too long to read back is skipped, and the answers around it are still found', () => {
  const s = setup();
  try {
    const since = Date.now();
    const file = join(s.dir, 'long-2.jsonl');
    writeFileSync(file, answer('نخستین پاسخ این گفتگو درباره تنظیمات است.'));
    appendFileSync(file, line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'گزارش بسیار بلند '.repeat(200000) }] } }));
    appendFileSync(file, answer('دومین پاسخ این گفتگو درباره پشتیبان\u200cگیری است.'));
    for (let k = 0; k < 5; k++) appendFileSync(file, filler(1024 * 1024));
    appendFileSync(file, answer('آخرین پاسخ این گفتگو.'));
    let now = since;
    const t = new Transcript({ cwd: s.cwd, env: s.env, since, clock: () => now });
    t.refresh();
    for (let k = 0; k < 8; k++) {
      now += 1000;
      t.refresh();
    }
    assert.equal(t.knows('آخرین پاسخ این گفتگو'), 2);
    assert.equal(t.knows('دومین پاسخ این گفتگو درباره پشتیبان'), 2);
    assert.equal(t.knows('نخستین پاسخ این گفتگو درباره تنظیمات'), 2);
    assert.equal(t.knows('گزارش بسیار بلند گزارش بسیار بلند'), 0);
  } finally {
    s.done();
  }
});

test('the line that the last four megabytes of the file start inside is read whole', () => {
  const s = setup();
  try {
    const since = Date.now();
    const file = join(s.dir, 'long-3.jsonl');
    const cut = answer('این پاسخ درست روی مرز خواندن فایل نوشته شده و باید کامل خوانده شود. '.repeat(40));
    const last = answer('پاسخ پایانی همین گفتگو.');
    const MB = 1024 * 1024;
    let rest = 4 * MB - Math.floor(cut.length / 2) - Buffer.byteLength(last);
    writeFileSync(file, filler(MB));
    appendFileSync(file, cut);
    const over = Buffer.byteLength(filler(0));
    while (rest > 0) {
      const n = Math.min(MB, rest) - over;
      appendFileSync(file, filler(n));
      rest -= n + over;
    }
    appendFileSync(file, last);
    const edge = statSync(file).size - 4 * MB;
    const head = Buffer.byteLength(filler(MB));
    assert.ok(edge > head + 1000 && edge < head + Buffer.byteLength(cut) - 1000);
    let now = since;
    const t = new Transcript({ cwd: s.cwd, env: s.env, since, clock: () => now });
    for (let k = 0; k < 3; k++) {
      now += 1000;
      t.refresh();
    }
    assert.equal(t.knows('این پاسخ درست روی مرز خواندن فایل'), 2);
    assert.equal(t.knows('پاسخ پایانی همین گفتگو'), 2);
  } finally {
    s.done();
  }
});

test('read back from earlier in a session, thinking and tool text keep only their start, and an answer is kept whole', () => {
  const entry = {
    type: 'assistant',
    message: {
      content: [
        { type: 'thinking', thinking: 'فکر '.repeat(20) },
        { type: 'text', text: 'پاسخ '.repeat(20) },
        { type: 'tool_use', name: 'Write', input: { file_path: 'a.txt', content: 'متن '.repeat(20) } },
      ],
    },
  };
  assert.deepEqual(textsOf(entry, 12).map((t) => t.length), [12, 100, 5, 12]);
  assert.deepEqual(textsOf(entry).map((t) => t.length), [80, 100, 5, 80]);
});

test('bytes the file does not hold yet are read again later, and stray zero bytes do not hide the answer after them', () => {
  const { cwd, cfg, dir, env, done } = setup();
  try {
    const since = Date.now();
    mkdirSync(join(cfg, 'sessions'), { recursive: true });
    writeFileSync(join(cfg, 'sessions', '7.json'), JSON.stringify({ sessionId: 's7', cwd, startedAt: since }));
    const file = join(dir, 's7.jsonl');
    writeFileSync(file, answer('اولین پاسخ آزمایشی همین جاست'));
    const t = new Transcript({ cwd, env, since });
    t.refresh();
    assert.equal(t.knows('اولین پاسخ آزمایشی'), 2);
    const before = [...t.files.values()][0].offset;
    appendFileSync(file, Buffer.alloc(64));
    t.refresh();
    assert.equal([...t.files.values()][0].offset, before);
    appendFileSync(file, answer('دومین پاسخ بعد از صفرها آمده است'));
    t.refresh();
    assert.equal(t.knows('دومین پاسخ بعد از صفرها'), 2);
  } finally {
    done();
  }
});

test('the half-spaces of a saved text are known for any line of it, and unknown for a side chat, which is saved without them', () => {
  const s = setup();
  const HALF = '\u200c';
  try {
    const file = join(s.dir, 'abc-123.jsonl');
    writeFileSync(file, line({ type: 'user', message: { content: 'میشه پنجره ی کناری را باز کنی' } })
      + answer(`این **پنجره${HALF}ی کناری** باز می${HALF}شود و ربات${HALF}چک [تازه${HALF}تر](https://example.com/a) هم هست.`)
      + line({ type: 'system', pluginRow: { data: { value: [{ question: 'الان چطوره', answer: 'اینجا برنامهها هنوز در صف هستند' }] } } }));
    const t = new Transcript({ cwd: s.cwd, env: s.env, since: Date.now() });
    t.refresh();
    const show = (row) => {
      const at = t.halves(row);
      return at && row.split('').map((c, i) => (at.includes(i) ? `${c}|` : c)).join('');
    };
    assert.equal(show('این پنجرهی کناری باز میشود'), 'این پنجره|ی کناری باز می|شود');
    assert.equal(show('رباتچک تازهتر هم هست.'), 'ربات|چک تازه|تر هم هست.');
    assert.equal(show('میشه پنجره ی کناری'), 'میشه پنجره ی کناری');
    assert.equal(show('برنامهها هنوز در صف'), null);
    assert.equal(t.knows('برنامهها هنوز در صف'), 2);
    assert.equal(show('متنی که جایی نیست'), null);
    assert.deepEqual(t.words.splits('رباتچک'), [4]);
    appendFileSync(file, answer(`متنی که جایی نیست و حالا می${HALF}آید`));
    t.refresh();
    assert.equal(show('جایی نیست و حالا میآید'), 'جایی نیست و حالا می|آید');
  } finally {
    s.done();
  }
});

test('a prompt from an earlier session is known from the list of prompts, also one sent a moment ago', () => {
  const s = setup();
  try {
    const list = join(s.cfg, 'history.jsonl');
    writeFileSync(list, line({ display: `Atlas برای این باغ خوب است و می${String.fromCodePoint(0x200c)}ماند`, pastedContents: {}, timestamp: 1, project: '/other' }));
    let now = Date.now();
    const t = new Transcript({ cwd: s.cwd, env: s.env, since: now, clock: () => now });
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('Atlas برای این باغ خوب است'), 2);
    assert.equal(t.knows('برای این باغ خوب است Atlas'), 0);
    assert.deepEqual(t.halves('خوب است و میماند'), [11]);
    appendFileSync(list, line({ display: 'سؤال تازه دربارهٔ Atlas و باغ', pastedContents: {}, timestamp: 2, project: '/other' }));
    now += 3000;
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('تازه دربارهٔ Atlas و باغ'), 2);
  } finally {
    s.done();
  }
});

test('a short line is known in the order it was saved in, and only as a whole line', () => {
  const s = setup();
  try {
    writeFileSync(join(s.dir, 'a.jsonl'), answer('پاسخ:\n\n- API چیه\n- **سیب** A4\n1. فقط فارسی') + line({ type: 'user', message: { role: 'user', content: 'سلام X1' } }));
    const t = new Transcript({ cwd: s.cwd, env: s.env, since: Date.now() - 5000 });
    assert.equal(t.refresh(), true);
    assert.equal(t.knows('API چیه'), 2);
    assert.equal(t.knows('سیب A4'), 2);
    assert.equal(t.knows('سلام X1'), 2);
    assert.equal(t.knows('چیه API'), null);
    assert.equal(t.knows('X1 سلام'), null);
  } finally {
    s.done();
  }
});
