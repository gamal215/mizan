// ميزان — استخراج وحدات النص من ملفات المحتوى
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const TEXT_EXT = new Set(['.md', '.txt', '.html', '.htm', '.csv']);
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.json', '.ts', '.jsx', '.tsx', '.vue']);
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage']);

export function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

export function lineCol(src, offset) {
  let line = 1;
  let last = -1;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src[i] === '\n') { line++; last = i; }
  }
  return { line, col: offset - last };
}

/** يستبدل وسوم HTML بمسافات بنفس الطول حتى لا تدخل في المطابقة ولا تزيح المواضع */
export function blankHtmlTags(text) {
  return text.replace(/<[^>]{0,200}>/g, (m) => ' '.repeat(m.length));
}

/** يستخرج حرفيات النصوص من كود JS/JSON مع مواضعها */
export function stringLiterals(src) {
  const out = [];
  const re = /["'`]/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index;
    // نتأكد أنها ليست داخل حرفية سابقة: نتحقق من عدد الخطوط المائلة قبلها
    let bs = 0;
    for (let k = start - 1; k >= 0 && src[k] === '\\'; k--) bs++;
    if (bs % 2 === 1) continue;
    const quote = src[start];
    let j = start + 1;
    let val = '';
    while (j < src.length) {
      const c = src[j];
      if (c === '\\') { val += src[j + 1] ?? ''; j += 2; continue; }
      if (c === quote) break;
      if (c === '\n' && quote !== '`') break;
      val += c;
      j++;
    }
    if (val.trim().length > 1) out.push({ offset: start, text: val });
    re.lastIndex = j + 1;
  }
  return out;
}

/** نسبة الحروف العربية — لفلترة بقايا الكود اللي بتطلع من ملفات JS المصغّرة */
export function arabicRatio(text) {
  const letters = String(text).match(/[\p{L}]/gu) || [];
  if (!letters.length) return 0;
  const ar = letters.filter((c) => /[\u0621-\u064A]/.test(c)).length;
  return ar / letters.length;
}

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** يعيد وحدات نصية: {file, line, col, text} */
export function extractUnits(file, rootDir) {
  const src = readFileSync(file, 'utf8');
  const ext = extname(file).toLowerCase();
  const rel = rootDir ? relative(rootDir, file) : file;
  const units = [];

  if (CODE_EXT.has(ext)) {
    // 1) كائنات بيانات فيها توثيق: {t:"...", src:"صحيح مسلم", no:"234", grade:"..."}
    const objRe = /\{[^{}]{10,1500}\}/g;
    const withFields = new Set();
    let om;
    while ((om = objRe.exec(src))) {
      const body = om[0];
      if (!/(?:src|grade)\s*:/.test(body) || !/\bt\s*:/.test(body)) continue;
      const fields = {};
      const fRe = /(\w+)\s*:\s*"((?:[^"\\]|\\.)*)"/g;
      let fm;
      while ((fm = fRe.exec(body))) if (!(fm[1] in fields)) fields[fm[1]] = fm[2];
      if (!fields.t || fields.t.length < 4) continue;
      if (arabicRatio(fields.t) < 0.5) continue;
      const { line, col } = lineCol(src, om.index);
      withFields.add(fields.t);
      units.push({ file: rel, line, col, text: blankHtmlTags(fields.t), fields });
    }
    // 2) بقية حرفيات النصوص (مش المكرر من الكائنات)
    for (const lit of stringLiterals(src)) {
      if (withFields.has(lit.text)) continue;
      const text = blankHtmlTags(lit.text);
      // بقايا كود مصغّر مش محتوى: نتخطاها
      if (arabicRatio(text) < 0.5) continue;
      const { line, col } = lineCol(src, lit.offset);
      units.push({ file: rel, line, col, text });
    }
    return units;
  }

  const body = ext === '.html' || ext === '.htm' ? htmlToText(src) : src;
  const lines = body.split('\n');
  lines.forEach((text, idx) => {
    if (text.trim()) units.push({ file: rel, line: idx + 1, col: 1, text });
  });
  return units;
}

export function extractFromDir(dir) {
  const units = [];
  for (const file of walk(dir)) {
    const ext = extname(file).toLowerCase();
    if (!TEXT_EXT.has(ext) && !CODE_EXT.has(ext)) continue;
    try {
      units.push(...extractUnits(file, dir));
    } catch (err) {
      units.push({ file: relative(dir, file), line: 1, col: 1, text: '', error: String(err) });
    }
  }
  return units;
}
