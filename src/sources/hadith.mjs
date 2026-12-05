// ميزان — فهرس الأحاديث والبحث في الكتب الستة
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokens } from '../normalize.mjs';
import { alignQuote } from './quran.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const HADITH_PATH = join(here, '..', '..', 'data', 'hadith-index.json.gz');

export const BOOK_NAMES = {
  bukhari: 'صحيح البخاري',
  muslim: 'صحيح مسلم',
  abudawud: 'سنن أبي داود',
  tirmidhi: 'سنن الترمذي',
  nasai: 'سنن النسائي',
  ibnmajah: 'سنن ابن ماجه',
};

// الصحيحان: الحكم من الكتاب نفسه
export const SAHIH_BY_BOOK = new Set(['bukhari', 'muslim']);

const STOP_DF = 4000; // كلمات شائعة لا تصلح للفهرسة

export function loadHadith(path = HADITH_PATH) {
  if (!existsSync(path)) return null;
  const raw = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
  const items = raw.items.map((it, i) => ({ ...it, i, toks: tokens(it.t) }));
  const postings = new Map();
  for (const it of items) {
    const seen = new Set(it.toks);
    for (const w of seen) {
      let arr = postings.get(w);
      if (!arr) postings.set(w, (arr = []));
      if (arr.length <= STOP_DF) arr.push(it.i);
    }
  }
  for (const [w, arr] of postings) if (arr.length > STOP_DF) postings.delete(w);
  return { meta: raw.meta, items, postings };
}

/** يبحث عن نص حديث في الكتب الستة ويعيد أفضل مطابقة، مع تفضيل الكتاب المذكور */
export function findHadith(idx, quoteText, opts = {}) {
  if (!idx) return { status: 'unavailable', quote: quoteText };
  const q = tokens(quoteText);
  if (q.length < 3) return { status: 'too_short', quote: quoteText };

  const votes = new Map();
  for (const w of new Set(q)) {
    const arr = idx.postings.get(w);
    if (!arr) continue;
    const weight = Math.max(1, Math.round(8 / Math.log2(arr.length + 2)));
    for (const i of arr) votes.set(i, (votes.get(i) || 0) + weight);
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([i]) => i);
  if (!ranked.length) return { status: 'not_found', quote: quoteText, q };

  const align = (i) => {
    const it = idx.items[i];
    const al = alignQuote(it.toks, q);
    const matches = al.ops.filter((o) => o.op === '=').length;
    return { item: it, purity: matches / q.length, ops: al.ops };
  };

  let best = null;
  for (const i of ranked.slice(0, 10)) {
    const c = align(i);
    if (!best || c.purity > best.purity) best = c;
  }
  // تفضيل الكتاب المذكور لو النص موجود فيه بنفس القدرة
  if (opts.book) {
    const inBook = ranked.filter((i) => idx.items[i].b === opts.book).slice(0, 10);
    for (const i of inBook) {
      const c = align(i);
      if (c.purity >= 0.9 && (!best || c.purity >= best.purity - 0.05)) { best = c; break; }
    }
  }

  const diffs = best.ops.filter((o) => o.op !== '=');
  return {
    status: best.purity >= 0.92 ? 'found' : best.purity >= 0.6 ? 'partial' : 'not_found',
    quote: quoteText,
    q,
    book: best.item.b,
    bookName: BOOK_NAMES[best.item.b],
    number: best.item.n,
    arabicNumber: best.item.ar,
    grades: best.item.g,
    text: best.item.t,
    purity: Number(best.purity.toFixed(3)),
    diff: diffs.slice(0, 12).map((d) => ({
      kind: d.op === '~' ? 'word-changed' : d.op === '+' ? 'missing-in-quote' : 'extra-in-quote',
      corpus: d.ref,
      quote: d.q,
    })),
  };
}

/** يقرأ حكمًا عربيًا/إنجليزيًا من نص حر ويصنّفه */
export function classifyGrade(text) {
  const s = String(text || '');
  if (!s.trim()) return null;
  if (/ضعيف|ضعيفة|موضوع|منكر|شاذ|Da'?if|Dhaif|Weak|Mawdu/i.test(s)) return 'daif';
  if (/حسن\s*صحيح|Hasan\s*Sahih|Sahih\s*Lighairihi|حسن لغيره/i.test(s)) return 'hasan-sahih';
  if (/صحيح|Sahih/i.test(s)) return 'sahih';
  if (/حسن|Hasan/i.test(s)) return 'hasan';
  return 'unknown';
}
