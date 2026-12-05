import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadQuran, findQuote } from '../src/sources/quran.mjs';
import { loadHadith, findHadith } from '../src/sources/hadith.mjs';
import { loadFiqh, reviewRakats, reviewWuduOrder } from '../src/checks/fiqh.mjs';
import { reviewHadith } from '../src/checks/hadith.mjs';
import { reviewUnitForQuran } from '../src/checks/quran.mjs';
import { runCommittee } from '../src/committee.mjs';
import { extractFromDir } from '../src/extract.mjs';

const quran = loadQuran();
const hadith = loadHadith();
const fiqh = loadFiqh();

test('آية مطابقة تمامًا', () => {
  const r = findQuote(quran, 'وَإِلَى الْأَرْضِ كَيْفَ سُطِحَتْ');
  assert.equal(r.status, 'exact');
  assert.equal(r.surah, 88);
  assert.equal(r.ayah, 20);
});

test('آية اتغيّرت فيها كلمة → مخالف', () => {
  const r = findQuote(quran, 'وَإِلَى الْأَرْضِ كَيْفَ بُسِطَتْ');
  assert.equal(r.status, 'mismatch');
  assert.equal(r.diff[0].kind, 'word-changed');
  assert.equal(r.surah, 88);
});

test('اقتباس قصير موجود في آية → مطابق', () => {
  const r = findQuote(quran, 'إِنَّ اللَّهَ مَعَ');
  assert.equal(r.status, 'exact');
  const full = findQuote(quran, 'إِنَّ اللَّهَ مَعَ الصَّابِرِينَ');
  assert.equal(full.status, 'exact');
  assert.equal(full.surah, 2);
});

test('كلمة ناقصة من وسط الآية → مخالف', () => {
  const r = findQuote(quran, 'يَا أَيُّهَا الَّذِينَ آمَنُوا اسْتَعِينُوا بِالصَّبْرِ إِنَّ اللَّهَ مَعَ الصَّابِرِينَ');
  assert.equal(r.status, 'mismatch');
  assert.ok(r.diff.some((d) => d.kind === 'missing-in-quote'));
});

test('نص مش من القرآن', () => {
  const r = findQuote(quran, 'العلم نور والجهل ظلام');
  assert.equal(r.status, 'not_found');
});

test('اقتباس جزئي من آية يُقبل', () => {
  const r = findQuote(quran, 'أَنْ لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ');
  assert.equal(r.status, 'exact');
  assert.equal(r.surah, 21);
});

test('حديث موجود في الكتب الستة بالكتاب والرقم', () => {
  const r = findHadith(hadith, 'في كل كبد رطبة أجر');
  assert.equal(r.status, 'found');
  assert.equal(r.book, 'bukhari');
  assert.equal(r.number, '2363');
});

test('حديث بلا مرجع → خطأ', () => {
  const unit = { file: 'x.md', line: 1, col: 1, text: 'قال رسول الله ﷺ: «إنما الأعمال بالنيات وإنما لكل امرئ ما نوى»' };
  const issues = reviewHadith(hadith, unit.text, { file: unit.file, line: unit.line, col: unit.col });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, 'missing-source');
  assert.equal(issues[0].severity, 'error');
});

test('حديث موثّق بالكتاب والرقم → سليم', () => {
  const unit = {
    file: 'x.md', line: 1, col: 1,
    text: 'قال رسول الله ﷺ: «إنما الأعمال بالنيات وإنما لكل امرئ ما نوى» رواه البخاري رقم 1',
  };
  const issues = reviewHadith(hadith, unit.text, { file: unit.file, line: unit.line, col: unit.col });
  assert.equal(issues[0].status, 'verified');
});

test('ركعات مخالفة', () => {
  const issues = reviewRakats(fiqh, 'صلاة المغرب أربع ركعات', { file: 'x.md', line: 1 });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, 'rakats-mismatch');
});

test('ركعات صحيحة مفيش ملاحظات', () => {
  const issues = reviewRakats(fiqh, 'صلاة المغرب ثلاث ركعات', { file: 'x.md', line: 1 });
  assert.equal(issues.length, 0);
});

test('ترتيب وضوء مخالف', () => {
  const text = 'الوضوء: النية والتسمية، ثم غسل الرجلين، ثم المضمضة، ثم الاستنشاق، ثم غسل الوجه، ثم اليدين إلى المرفقين، ثم مسح الرأس، ثم الأذنين';
  const issues = reviewWuduOrder(fiqh, text, { file: 'x.md', line: 1 });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, 'wudu-order');
});

test('آية مخالفة تمنع النشر (قرار اللجنة)', () => {
  const units = [{ file: 'x.md', line: 1, col: 1, text: 'قال تعالى: ﴿وَإِلَى الْأَرْضِ كَيْفَ بُسِطَتْ﴾' }];
  const res = runCommittee(units, { quran, hadith, fiqh });
  assert.equal(res.decision.code, 'reject');
  const q = res.reports.find((r) => r.reviewerId === 'quran');
  assert.equal(q.counts.error, 1);
  assert.match(q.findings[0].reference || '', /88|الغاشية/);
});

test('محتوى سليم → مقبول', () => {
  const units = [{ file: 'ok.md', line: 1, col: 1, text: 'قال تعالى: ﴿وَإِلَى الْأَرْضِ كَيْفَ سُطِحَتْ﴾' }];
  const res = runCommittee(units, { quran, hadith, fiqh });
  assert.equal(res.decision.code, 'accept');
});

test('استخراج حقول التوثيق من كود JS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mizan-'));
  writeFileSync(join(dir, 'data.js'), 'window.D=[{id:"a",t:"اللهم إني أسألك من فضلك",src:"صحيح مسلم",no:"713",grade:"صحيح"}];', 'utf8');
  const units = extractFromDir(dir);
  const u = units.find((x) => x.fields);
  assert.ok(u, 'لازم يستخرج الكائن بحقوله');
  assert.equal(u.fields.src, 'صحيح مسلم');
  assert.equal(u.fields.no, '713');
});

test('تقرير اللجنة فيه تاريخ واسم كل فاحص ومصادره', () => {
  const res = runCommittee([{ file: 'ok.md', line: 1, col: 1, text: 'نص عادي' }], { quran, hadith, fiqh });
  assert.equal(res.reports.length, 3);
  for (const r of res.reports) {
    assert.ok(r.reviewer);
    assert.ok(r.ranAt);
    assert.ok(r.sources.length > 0);
    assert.ok(r.output);
  }
  assert.ok(res.decision.rule.includes('مرفوض'));
});
