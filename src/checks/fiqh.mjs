// ميزان — مُراجع الفقه: الركعات، ترتيب الوضوء، الأذان
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDigits, normalizeAr } from '../normalize.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const FIQH_PATH = join(here, '..', '..', 'data', 'fiqh.json');

export function loadFiqh(path = FIQH_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const WORD_NUM = {
  'ركعة': 1, 'ركعتان': 2, 'ركعتين': 2, 'ركعتان ': 2,
  'ثلاث': 3, 'ثلاثة': 3, 'أربع': 4, 'أربعة': 4, 'خمس': 5, 'خمسة': 5,
};

function valueOf(word) {
  const w = normalizeDigits(String(word || '').trim());
  const d = w.match(/^\d{1,2}$/);
  if (d) return Number(d[0]);
  return WORD_NUM[w] ?? null;
}

const RAKAT_NUM = '(\\d{1,2}|ركعتان|ركعتين|ركعة|ركعات|ثلاث|أربع|خمس)';
const RAKAT_TAIL = '(ركعة|ركعتان|ركعتين|ركعات|ركعت)';

/** مراجعة عدد ركعات الصلاة المذكورة في نص */
export function reviewRakats(fiqh, unitText, ctx = {}) {
  const issues = [];
  const text = normalizeDigits(unitText);
  for (const p of fiqh.prayers) {
    const names = p.aliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const re = new RegExp(`(${names})[^\\n]{0,30}?${RAKAT_NUM}\\s*${RAKAT_TAIL}?`, 'g');
    let m;
    while ((m = re.exec(text))) {
      const numWord = m[2];
      const tail = m[3];
      // لازم رقم الركعات نفسه أو كلمة ركعة صريحة — مش أي رقم قريب
      if (!tail && !/ركعت|ركعة|ركعات/.test(numWord)) continue;
      const n = valueOf(numWord);
      if (n === null) continue;
      if (n !== p.fard) {
        issues.push({
          check: 'fiqh',
          kind: 'rakats',
          severity: 'review',
          status: 'rakats-mismatch',
          file: ctx.file,
          line: ctx.line,
          col: ctx.col,
          quote: m[0].trim().slice(0, 160),
          message: `${p.name}: المذكور ${n} ركعة، والفرض ${p.fard}`,
          reference: `عدد ركعات ${p.name} المفروضة ${p.fard} — ${p.source}`,
          suggestion: `صحّح إلى ${p.fard} ركعات (إلا لو الجملة سؤال «صح/غلط» فالعمد فيها غلط)`,
        });
      }
    }
  }
  return issues;
}

/** يتحقق من ترتيب خطوات الوضوء إذا ذُكرت متتابعة */
export function reviewWuduOrder(fiqh, unitText, ctx = {}) {
  const issues = [];
  const text = normalizeAr(unitText);
  const hits = [];
  for (const step of fiqh.wudu.order) {
    for (const kw of step.keywords) {
      const k = normalizeAr(kw);
      const idx = text.indexOf(k);
      if (idx >= 0) { hits.push({ id: step.id, name: step.name, idx }); break; }
    }
  }
  if (hits.length < 5) return issues; // ليست قائمة خطوات كاملة
  hits.sort((a, b) => a.idx - b.idx);
  const orderIds = fiqh.wudu.order.map((s) => s.id);
  const seen = hits.map((h) => h.id).filter((id, i, arr) => arr.indexOf(id) === i);
  const expected = orderIds.filter((id) => seen.includes(id));
  if (seen.join(',') !== expected.join(',')) {
    issues.push({
      check: 'fiqh',
      kind: 'wudu',
      severity: 'review',
      status: 'wudu-order',
      file: ctx.file,
      line: ctx.line,
      col: ctx.col,
      quote: hits.map((h) => h.name).join(' ← '),
      message: 'ترتيب خطوات الوضوء مخالف لترتيب الجمهور',
      reference: `الترتيب: ${fiqh.wudu.order.map((s) => s.name).join(' ← ')} — ${fiqh.wudu.source.join(', ')}`,
      suggestion: 'أعد ترتيب الخطوات كما في المرجع',
    });
  }
  return issues;
}

/** يتحقق من عدد جمل الأذان إذا ذُكر رقم صريح */
export function reviewAdhan(fiqh, unitText, ctx = {}) {
  const issues = [];
  const text = normalizeDigits(unitText);
  const m = text.match(/(الأذان|أذان)[^\n.»]{0,40}?(\d{1,2})\s*(جملة|جمل)/);
  if (m) {
    const n = Number(m[2]);
    if (n !== fiqh.adhan.phrases.length) {
      issues.push({
        check: 'fiqh',
        kind: 'adhan',
        severity: 'review',
        status: 'adhan-count',
        file: ctx.file,
        line: ctx.line,
        col: ctx.col,
        quote: m[0].trim(),
        message: `عدد جمل الأذان المذكور ${n}، والجمهور ${fiqh.adhan.phrases.length}`,
        reference: `${fiqh.adhan.note} — ${fiqh.adhan.source.join(', ')}`,
        suggestion: `صحّح إلى ${fiqh.adhan.phrases.length} جملة`,
      });
    }
  }
  return issues;
}

export function reviewFiqh(fiqh, unit, ctx = {}) {
  const c = { file: unit.file, line: unit.line, col: unit.col, ...ctx };
  return [
    ...reviewRakats(fiqh, unit.text, c),
    ...reviewWuduOrder(fiqh, unit.text, c),
    ...reviewAdhan(fiqh, unit.text, c),
  ];
}
