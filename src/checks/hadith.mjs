// ميزان — مُدقّق الحديث: مرجع + رقم + حكم، ومطابقة النص بالمدونة
// القاعدة: نبحث عن النص في الكتب الستة أولًا. لو النص موجود فيها فهو حديث فعلًا،
// وساعتها أي نقص في التوثيق (كتاب/رقم/حكم) خطأ. ولو مش موجود ومافيش توثيق،
// فده بند للمراجعة البشرية مش خطأ قاطع.
import { findHadith, classifyGrade, BOOK_NAMES, SAHIH_BY_BOOK } from '../sources/hadith.mjs';

const BOOK_PATTERNS = [
  { key: 'bukhari', re: /البخاري|bukhari/i },
  { key: 'muslim', re: /مسلم|muslim/i },
  { key: 'abudawud', re: /أبي\s*داود|أبو\s*داود|ابو\s*داود|abudawud|abu\s*dawud/i },
  { key: 'tirmidhi', re: /الترمذي|tirmidhi/i },
  { key: 'nasai', re: /النسائي|nasai/i },
  { key: 'ibnmajah', re: /ابن\s*ماجه|ibnmajah/i },
];

const ATTRIBUTION = /(قال\s+رسول\s+الله|قال\s+النبي|عن\s+النبي|عن\s+رسول\s+الله|ﷺ|صلى\s+الله\s+عليه\s+وسلم)/;
const CITATION_AFTER = /(رواه|أخرجه|متفق\s+عليه|البخاري|مسلم|أبو\s*داود|الترمذي|النسائي|ابن\s*ماجه)/;
const GRADE_RE = /(صحيح|حسن|ضعيف|موضوع|حسن\s+صحيح)[^،.\n]{0,40}/;
const MIN_WORDS = 4;
const MIN_WORDS_SPAN = 5;
const CTX_BEFORE = 80;
const CTX_AFTER = 80;
const CTX_WINDOW = 200;

function words(s) {
  return String(s || '').trim().split(/\s+/).filter(Boolean).length;
}

/** يستخرج المرشّحين لأحاديث من وحدة نصية */
export function findHadithCandidates(unitText, fields = {}) {
  const cands = [];
  const push = (quote, at, min = MIN_WORDS) => {
    const clean = String(quote || '').trim();
    if (words(clean) < min) return;
    if (/\(\s*حديث|حديث\s+(صحيح|حسن|ضعيف)\s*\)/.test(clean)) return; // وسم مش حديث
    if (cands.some((c) => c.quote === clean)) return;
    cands.push({ quote: clean, at });
  };

  // حقل صريح: {t:"...", src:"صحيح مسلم", no:"234"}
  if (fields.t && (fields.src || fields.grade || fields.no)) push(fields.t, 0);

  const re = /«([^»]{6,900})»|"([^"]{6,900})"/g;
  let m;
  while ((m = re.exec(unitText))) {
    const quote = m[1] || m[2];
    const before = unitText.slice(Math.max(0, m.index - CTX_BEFORE), m.index);
    const after = unitText.slice(m.index + quote.length, m.index + quote.length + CTX_AFTER);
    if (ATTRIBUTION.test(before) || CITATION_AFTER.test(after)) push(quote, m.index, MIN_WORDS_SPAN);
  }
  return cands;
}

export function reviewHadith(hadithIdx, unitText, opts = {}) {
  const fields = opts.fields || {};
  const issues = [];
  const cands = findHadithCandidates(unitText, fields);
  if (!cands.length) return issues;

  for (const cand of cands) {
    const win = unitText.slice(
      Math.max(0, cand.at - CTX_WINDOW),
      Math.min(unitText.length, cand.at + cand.quote.length + CTX_WINDOW),
    );
    const citation = [fields.src, fields.no, fields.grade, fields.note, fields.url, win].filter(Boolean).join(' ');
    const base = { check: 'hadith', file: opts.file, line: opts.line, col: opts.col, quote: cand.quote.slice(0, 220) };

    const books = BOOK_PATTERNS.filter((b) => b.re.test(citation)).map((b) => b.key);
    const book = books[0];
    const bound = book
      ? citation.match(new RegExp(`(?:${BOOK_PATTERNS.find((b) => b.key === book).re.source})[^\\n]{0,30}?(\\d{1,5})`, 'i'))
      : null;
    const numbers = bound ? [bound[1]] : [...citation.matchAll(/(?:^|[^\d])(\d{1,5})(?=$|[^\d])/g)].map((x) => x[1]);
    const gradeText = (fields.grade || (citation.match(GRADE_RE) || [])[0] || '').trim();
    const grade = classifyGrade(gradeText);

    const found = findHadith(hadithIdx, cand.quote, { book });
    if (found.status === 'unavailable') {
      issues.push({
        ...base,
        severity: 'review',
        status: 'corpus-missing',
        reference: book ? `${BOOK_NAMES[book]} ${numbers[0] || ''}` : undefined,
        message: 'مدونة الأحاديث غير محمّلة — شغّل npm run sources:hadith',
      });
      continue;
    }

    // 1) النص مش في الكتب الستة
    if (found.status === 'not_found') {
      if (!book) {
        issues.push({
          ...base,
          severity: 'info',
          status: 'unverified-quote',
          message: 'نص منسوب للنبي ﷺ وغير موجود في الكتب الستة بهذا اللفظ — راجعه بشريًا',
          suggestion: 'لو حديث بالفعل، أضف الكتاب + الرقم + الحكم',
        });
        continue;
      }
      if (words(cand.quote) < 8) {
        issues.push({
          ...base,
          severity: 'info',
          status: 'unverified-quote',
          reference: `${BOOK_NAMES[book]} ${numbers[0] || ''}`.trim(),
          message: 'نص قصير منسوب للحديث وغير موجود باللفظ ده — راجعه بشريًا',
        });
        continue;
      }
      issues.push({
        ...base,
        severity: 'error',
        status: 'text-not-found',
        reference: `${BOOK_NAMES[book]} ${numbers[0] || ''}`.trim(),
        message: 'النص غير موجود في الكتب الستة كما هو مكتوب',
        suggestion: 'راجع اللفظ مع نص sunnah.com قبل النشر',
      });
      continue;
    }
    if (found.status === 'partial') {
      if (words(cand.quote) < 8 || found.purity < 0.8) continue;
      issues.push({
        ...base,
        severity: 'review',
        status: 'text-approximate',
        reference: `${found.bookName} ${found.number}`,
        referenceText: found.text.slice(0, 300),
        message: 'النص قريب من الحديث لكن فيه اختلاف في الألفاظ',
        diff: found.diff,
        suggestion: 'راجع اللفظ مع نص sunnah.com قبل النشر',
      });
      continue;
    }

    // 2) النص موجود في المدونة — نتحقق من التوثيق
    const suggested = `${found.bookName}، رقم ${found.number}${found.grades ? `، ${found.grades.split('|')[0].trim()}` : '، صحيح'}`;

    if (!book) {
      issues.push({
        ...base,
        severity: 'error',
        status: 'missing-source',
        reference: `الموجود في المدونة: ${found.bookName} ${found.number}`,
        referenceText: found.text.slice(0, 240),
        message: 'حديث موجود في الكتب الستة ومعروض بلا مرجع ولا رقم ولا حكم',
        suggestion: `أضف التوثيق: ${suggested}`,
      });
      continue;
    }
    if (!numbers.length) {
      issues.push({
        ...base,
        severity: 'error',
        status: 'missing-number',
        reference: `${BOOK_NAMES[book]} (بلا رقم) — الموجود في المدونة ${found.bookName} ${found.number}`,
        message: 'الحديث منسوب لكتاب بلا رقم حديث',
        suggestion: `أضف الرقم: ${found.number}`,
      });
      continue;
    }
    if (!grade && !SAHIH_BY_BOOK.has(book)) {
      issues.push({
        ...base,
        severity: 'error',
        status: 'missing-grade',
        reference: `${BOOK_NAMES[book]} ${numbers[0]}`,
        message: 'حديث من غير الصحيحين بلا حكم (صحيح/حسن/ضعيف)',
        suggestion: found.grades ? `أضف الحكم: ${found.grades.split('|')[0].trim()}` : 'أضف حكم المحدّث مع اسمه',
      });
      continue;
    }

    const problems = [];
    const notes = [];
    if (found.book !== book) {
      problems.push(`النص في ${found.bookName} رقم ${found.number} لا في ${BOOK_NAMES[book]}`);
    } else {
      const cited = numbers[0];
      const numMatches = [found.number, found.arabicNumber].filter(Boolean).map(String);
      const numberOk = numMatches.some((n) => n === cited || n.startsWith(cited) || cited.startsWith(n));
      if (!numberOk) {
        notes.push(`الرقم المذكور ${cited} لا يطابق ترقيم المدونة (${found.number}) — قد يكون ترقيم الموقع مختلف، راجع يدويًا`);
      }
    }
    if (SAHIH_BY_BOOK.has(book)) {
      if (grade === 'daif') problems.push('الكتاب من الصحيحين، فلا يصح وصف الحديث بالضعف');
      else if (!grade) notes.push('الصحيحان: الحكم صحيح بحكم الكتاب نفسه');
    } else if (grade && found.grades) {
      const corpus = classifyGrade(found.grades);
      if (grade === 'daif' && (corpus === 'sahih' || corpus === 'hasan' || corpus === 'hasan-sahih')) {
        problems.push(`الحكم المذكور ضعيف، والمدونة تقول: ${found.grades}`);
      }
      if ((grade === 'sahih' || grade === 'hasan') && corpus === 'daif') {
        problems.push(`الحكم المذكور ${gradeText}، والمدونة تقول: ${found.grades}`);
      }
    }

    issues.push({
      ...base,
      severity: problems.length ? 'review' : 'pass',
      status: problems.length ? 'citation-mismatch' : 'verified',
      reference: `${found.bookName} ${found.number}`,
      referenceText: found.text.slice(0, 300),
      message: problems.length ? problems.join(' — ') : notes.join(' — ') || 'النص موجود والمرجع مطابق',
    });
  }
  return issues;
}
