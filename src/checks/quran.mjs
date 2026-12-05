// ميزان — مُدقّق القرآن: استخراج كل نص قرآني ومطابقته حرفيًا مع النص المعتمد
import { tokens } from '../normalize.mjs';
import { findQuote } from '../sources/quran.mjs';
import { findHadith } from '../sources/hadith.mjs';

const EXPLICIT = [
  { re: /﴿([^﴾]{2,600})﴾/g, kind: 'brackets' },
  { re: /«([^»]{2,600})»/g, kind: 'guillemets' },
];

const QURAN_CUES = /(قال\s+تعالى|قال\s+الله\s+تعالى|الآية|سورة|القرآن\s+الكريم|في\s+كتابه)/;

/** يحوّل مواضع الكلمات إلى مقاطع نصية من الوحدة الأصلية */
function tokenizeWithSpans(text) {
  const spans = [];
  const re = /[\u0621-\u064A\u0660-\u0669\u0670\u064B-\u065F\u0640]+/gu;
  let m;
  while ((m = re.exec(text))) spans.push({ raw: m[0], start: m.index, end: m.index + m[0].length });
  return spans;
}

/**
 * يستخرج المقاطع المرشّحة كنص قرآني من وحدة نصية:
 * 1) ما هو موضوع صريحًا بين ﴿﴾ أو «» وبعده إشارة قرآنية
 * 2) كل مقطع من 4 كلمات أو أكثر يطابق ثلاثياته فهرس المصحف (اكتشاف تلقائي)
 */
export function findQuranCandidates(quran, unitText) {
  const found = [];
  const seen = new Set();

  for (const { re, kind } of EXPLICIT) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(unitText))) {
      const quote = m[1].trim();
      const before = unitText.slice(Math.max(0, m.index - 60), m.index);
      const isCue = QURAN_CUES.test(before);
      const res = findQuote(quran, quote);
      // نتعامل مع «» كقرآن فقط لو فيه إشارة أو النص موجود فعلًا في المصحف
      if (kind === 'guillemets' && !isCue && res.status !== 'exact') continue;
      const key = `q:${quote}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ quote, kind, at: m.index, result: res, explicit: true });
    }
  }

  // اكتشاف تلقائي بلا علامات
  const spans = tokenizeWithSpans(unitText);
  const toks = spans.map((s) => tokens(s.raw)[0] || '');
  const hit = (i) => {
    if (i + 2 >= toks.length) return false;
    const key = toks[i] + ' ' + toks[i + 1] + ' ' + toks[i + 2];
    return quran.index.has(key);
  };
  let i = 0;
  while (i < toks.length) {
    if (!hit(i)) { i++; continue; }
    let start = i;
    let end = i;
    while (end + 1 < toks.length && hit(end + 1)) end += 2; // نمدّ المقطع ما دامت الثلاثيات موجودة
    // نوسّع الكلمات المفردة في النهاية
    while (end + 1 < toks.length && !hit(end + 1) && end - start < 60) {
      const trial = toks.slice(start, end + 2).join(' ');
      if (findQuote(quran, trial).status === 'exact') end++;
      else break;
    }
    const words = spans.slice(start, end + 1);
    if (words.length >= 4) {
      const quote = unitText.slice(words[0].start, words[words.length - 1].end);
      const key = `q:${quote}`;
      if (!seen.has(key)) {
        seen.add(key);
        const res = findQuote(quran, quote);
        found.push({ quote, kind: 'detected', at: words[0].start, result: res, explicit: false });
      }
    }
    i = Math.max(end + 1, i + 1);
  }

  return found;
}

/**
 * يُراجع وحدة نصية واحدة ويعيد قائمة مشكلات.
 * status: exact | partial | mismatch | not_found
 */
export function reviewUnitForQuran(quran, unit, ctx = {}) {
  const issues = [];
  const cands = findQuranCandidates(quran, unit.text);

  for (const c of cands) {
    const r = c.result;
    const base = {
      check: 'quran',
      file: unit.file,
      line: unit.line,
      col: unit.col,
      quote: c.quote,
      detection: c.kind,
    };
    if (r.status === 'not_found') {
      if (!c.explicit) continue; // اكتشاف تلقائي لم يجد شيئًا = ليس قرآنًا
      if (ctx.hadith) {
        const h = findHadith(ctx.hadith, c.quote);
        if (h.status === 'found') continue; // حديث منسوب للقرآن بالغلط → يمسكه مدقق الحديث
      }
      issues.push({
        ...base,
        severity: 'error',
        status: 'not_found',
        message: 'النص منسوب للقرآن لكنه غير موجود في المصحف',
        suggestion: 'احذف النسبة أو ابحث عن الآية الصحيحة قبل النشر',
      });
      continue;
    }
    if (r.status === 'mismatch') {
      // لو النص موجود في مدونة الحديث فهو حديث مش آية (زي أذكار الوضوء)
      if (ctx.hadith) {
        const h = findHadith(ctx.hadith, c.quote);
        if (h.status === 'found' || h.status === 'partial') continue;
      }
      issues.push({
        ...base,
        severity: 'error',
        status: 'mismatch',
        reference: `${r.surahName} ${r.surah}:${r.ayah}${r.ayahEnd ? '-' + r.ayahEnd : ''}`,
        referenceText: r.referenceText,
        referenceTextEnd: r.referenceTextEnd,
        diff: r.diff,
        message: `نص الآية لا يطابق المصحف (${r.diff.length} فرق)`,
        suggestion: `النص المعتمد: ${r.referenceText}`,
      });
      continue;
    }
    if (r.status === 'partial') {
      issues.push({
        ...base,
        severity: 'info',
        status: 'partial',
        reference: `${r.surahName} ${r.surah}:${r.ayah}${r.ayahEnd ? '-' + r.ayahEnd : ''}`,
        referenceText: r.referenceText,
        message: 'اقتباس جزئي مطابق (جزء من آية) — تأكد أن القطع لا يغيّر المعنى',
        suggestion: 'لا خطأ حرفي؛ راجع فقط موضع الوقف',
      });
      continue;
    }
    // exact: نطبعها كمعلومة لطيفة فقط لو كانت إشارة صريحة
    if (c.explicit) {
      issues.push({
        ...base,
        severity: 'pass',
        status: 'exact',
        reference: `${r.surahName} ${r.surah}:${r.ayah}${r.ayahEnd ? '-' + r.ayahEnd : ''}`,
        referenceText: r.referenceText,
        message: 'مطابق للمصحف حرفيًا',
      });
    }
  }
  return issues;
}
