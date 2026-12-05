// ميزان — تطبيع النص العربي للمقارنة
// Normalization used for every comparison. It is deliberately lossless about
// letters that change meaning, and forgiving only about orthographic variance.

const TATWEEL = /\u0640/g;

// حركات وعلامات التشكيل وعلامات الوقف والرموز القرآنية
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\uFE70-\uFE7F]/g;

const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

const BIDI = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** أرقام عربية/فارسية إلى أرقام لاتينية */
export function normalizeDigits(input) {
  return String(input ?? '').replace(AR_DIGITS, (d) => {
    const c = d.codePointAt(0);
    if (c >= 0x0660 && c <= 0x0669) return String(c - 0x0660);
    return String(c - 0x06f0);
  });
}

/**
 * تطبيع للمقارنة: يحذف التشكيل والتطويل ويوحّد الألف والياء،
 * ويحوّل الواو التي تحتها ألف صغيرة (رسم عثماني) إلى ألف.
 */
export function normalizeAr(input) {
  let s = String(input ?? '');
  s = s.replace(BIDI, '');
  s = s.replace(/\u0648\u0670/g, '\u0627'); // وٰ (الصلوٰة) -> ا (الصلوة)
  s = s.replace(/\u0649\u0670/g, '\u0649');
  s = s.replace(/\u064A\u0670/g, '\u064A');
  s = s.replace(TATWEEL, '');
  s = s.replace(MARKS, '');
  s = s.replace(/[\u0622\u0623\u0625\u0671\u0672\u0673]/g, '\u0627'); // آ أ إ ٱ -> ا
  s = s.replace(/\u0649/g, '\u064A'); // ى -> ي
  s = s.replace(/[\u0624]/g, '\u0648'); // ؤ -> و
  s = s.replace(/[\u0626]/g, '\u064A'); // ئ -> ي
  s = s.replace(/\u0621/g, ''); // همزة مفردة
  s = s.replace(/[«»﴿﴾"'“”„‟`]/g, ' ');
  s = s.replace(/[\u060C\u061B\u061F\u0021\u002E\u003A\u061E]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/** كلمات مطبَّعة */
export function tokens(input) {
  const n = normalizeAr(input);
  if (!n) return [];
  return n.split(/[^\u0621-\u064A\u0660-\u0669A-Za-z0-9]+/u).filter(Boolean);
}

/** مفتاح كلمة واحدة بعد التطبيع */
export function tokenKey(w) {
  return normalizeAr(w);
}

export function stripQuranBrackets(input) {
  return String(input ?? '').replace(/[﴿﴾]/g, ' ');
}
