// ميزان — فهرس النص القرآني والمطابقة الحرفية
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokens } from '../normalize.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const QURAN_PATH = join(here, '..', '..', 'data', 'quran.json');

const MATCH = 2;
const MISS = -1;
const GAP = -1;
const NEG = -1e9;

export function loadQuran(path = QURAN_PATH) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const stream = [];
  const verses = raw.ayahs.map((v, i) => {
    const toks = tokens(v.t);
    const start = stream.length;
    for (const t of toks) stream.push(t);
    return { i, s: v.s, a: v.a, sn: v.sn, text: v.t, uthmani: v.u, start, end: stream.length, toks };
  });
  const index = new Map();
  for (let i = 0; i + 2 < stream.length; i++) {
    const key = stream[i] + ' ' + stream[i + 1] + ' ' + stream[i + 2];
    let arr = index.get(key);
    if (!arr) index.set(key, (arr = []));
    if (arr.length < 30) arr.push(i);
  }
  const verseOf = new Array(stream.length);
  for (const v of verses) for (let i = v.start; i < v.end; i++) verseOf[i] = v;
  return { meta: raw.meta, verses, stream, index, verseOf };
}

/**
 * محاذاة الاقتباس كاملًا على مقطع من المرجع:
 * كل كلمة في الاقتباس لازم تتوضع. بداية المرجع ونهايته حرة (اقتباس جزئي مشروع)،
 * لكن أي كلمة مرجعية تُتخطّى في الوسط = كلمة ناقصة من الاقتباس، وأي كلمة زايدة = خطأ.
 */
export function alignQuote(ref, q) {
  const m = ref.length;
  const n = q.length;
  if (!m || !n) return { score: NEG, refStart: 0, refEnd: 0, ops: [] };
  const D = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  const P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let j = 0; j <= m; j++) D[0][j] = 0;
  for (let i = 1; i <= n; i++) { D[i][0] = i * GAP; P[i][0] = 2; }
  for (let i = 1; i <= n; i++) {
    const qi = q[i - 1];
    for (let j = 1; j <= m; j++) {
      const sc = qi === ref[j - 1] ? MATCH : MISS;
      let val = D[i - 1][j - 1] + sc;
      let dir = 1;
      const up = D[i - 1][j] + GAP;
      if (up > val) { val = up; dir = 2; }
      const left = D[i][j - 1] + GAP;
      if (left > val) { val = left; dir = 3; }
      D[i][j] = val;
      P[i][j] = dir;
    }
  }
  let best = NEG;
  let bestj = 0;
  // عند التساوي نفضّل المحاذاة اللي تفسّر أكبر قدر من المرجع (j أكبر)
  for (let j = 0; j <= m; j++) if (D[n][j] >= best) { best = D[n][j]; bestj = j; }
  const ops = [];
  let i = n;
  let j = bestj;
  while (i > 0) {
    const dir = P[i][j];
    if (dir === 1) {
      ops.push({ op: q[i - 1] === ref[j - 1] ? '=' : '~', ref: ref[j - 1], q: q[i - 1] });
      i--; j--;
    } else if (dir === 2) {
      ops.push({ op: '-', ref: null, q: q[i - 1] });
      i--;
    } else {
      ops.push({ op: '+', ref: ref[j - 1], q: null });
      j--;
    }
  }
  ops.reverse();
  return { score: best, refStart: j, refEnd: bestj, ops };
}

/** يبحث عن نص مقتبس في المصحف ويعيد أفضل مطابقة مع الفروق */
export function findQuote(quran, quoteText) {
  const q = tokens(quoteText);
  if (!q.length) return { status: 'empty', quote: quoteText, q };
  const { stream, index, verseOf, verses } = quran;

  const votes = new Map();
  if (q.length >= 3) {
    for (let i = 0; i + 2 < q.length; i++) {
      const key = q[i] + ' ' + q[i + 1] + ' ' + q[i + 2];
      const hits = index.get(key) || [];
      for (const p of hits) votes.set(p - i, (votes.get(p - i) || 0) + 1);
    }
  }
  let cands = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p]) => p);

  if (!cands.length) {
    const target = q.join(' ');
    const hits = [];
    for (const v of verses) {
      if (v.toks.length >= q.length && v.toks.join(' ').includes(target)) hits.push(v.start);
    }
    cands = hits.slice(0, 8);
  }

  let best = null;
  for (const p of cands) {
    const from = Math.max(0, p - 3);
    const to = Math.min(stream.length, p + q.length + 4);
    const ref = stream.slice(from, to);
    const al = alignQuote(ref, q);
    const matches = al.ops.filter((o) => o.op === '=').length;
    const cand = { ...al, from, purity: matches / q.length };
    if (!best || cand.score > best.score || (cand.score === best.score && cand.purity > best.purity)) best = cand;
  }

  if (!best || best.score <= 0) {
    return { status: 'not_found', quote: quoteText, q, note: 'لم يُعثر على النص في المصحف' };
  }

  const absStart = best.from + best.refStart;
  const absEnd = best.from + Math.max(best.refStart, best.refEnd - 1);
  const v1 = verseOf[absStart];
  const v2 = verseOf[absEnd];
  const diffs = best.ops.filter((o) => o.op !== '=');
  const status = diffs.length === 0 ? 'exact' : best.purity >= 0.5 ? 'mismatch' : 'not_found';

  return {
    status,
    quote: quoteText,
    q,
    surah: v1.s,
    surahName: v1.sn,
    ayah: v1.a,
    ayahEnd: v2.s === v1.s && v2.a !== v1.a ? v2.a : undefined,
    surahEnd: v2.s !== v1.s ? v2.s : undefined,
    referenceText: v1.text,
    referenceTextEnd: v2.i !== v1.i ? v2.text : undefined,
    diff: diffs.map((d) => ({
      kind: d.op === '~' ? 'word-changed' : d.op === '+' ? 'missing-in-quote' : 'extra-in-quote',
      reference: d.ref,
      quote: d.q,
    })),
    purity: Number(best.purity.toFixed(3)),
  };
}

export function ayahRef(r) {
  if (!r || r.surah === undefined) return '';
  const range = r.ayahEnd ? `-${r.ayahEnd}` : '';
  return `سورة ${r.surahName} ${r.surah}:${r.ayah}${range}`;
}
