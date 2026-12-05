// ميزان — English console output
// Renders the same result object as src/report.mjs, in English.
// Used by `mizan check <dir> --lang en` so the tool is readable outside Arabic.

const SEV_LABEL = { error: 'ERROR', review: 'REVIEW', info: 'NOTE', pass: 'PASS' };

const STATUS_LABEL = {
  exact: 'matches',
  partial: 'partial match',
  mismatch: 'mismatch',
  not_found: 'not found',
  verified: 'verified',
  'missing-source': 'no source',
  'missing-number': 'no number',
  'missing-grade': 'no grading',
  'text-not-found': 'text not found',
  'text-approximate': 'wording differs',
  'book-mismatch': 'wrong book',
  'citation-mismatch': 'citation mismatch',
  'rakats-mismatch': 'rakat count',
  'wudu-order': 'wudu order',
  'adhan-count': 'adhan count',
  'corpus-missing': 'corpus missing',
  'reviewer-error': 'reviewer failed',
};

const MESSAGE = {
  mismatch: (f) => `Quoted verse does not match the mushaf (${(f.diff || []).length} difference${(f.diff || []).length === 1 ? '' : 's'})`,
  not_found: () => 'Attributed to the Quran, but the text is not in the mushaf',
  partial: () => 'Partial quote matches the mushaf (part of a verse) — check the cut does not change the meaning',
  exact: () => 'Matches the mushaf exactly',
  verified: () => 'Hadith is documented with book, number and grading',
  'missing-source': () => 'Hadith is in the six books but is quoted with no book, number or grading',
  'missing-number': () => 'Hadith is cited without a number',
  'missing-grade': () => 'Hadith is cited without a grading',
  'text-not-found': () => 'Hadith text not found in the six books',
  'text-approximate': () => 'Hadith wording differs from the corpus',
  'book-mismatch': () => 'Hadith is not in the book it is attributed to',
  'citation-mismatch': () => 'Cited number does not match the corpus',
  'rakats-mismatch': () => 'Rakat count contradicts the fiqh table',
  'wudu-order': () => 'Wudu step order contradicts the order held by the majority',
  'adhan-count': () => 'Adhan phrase count contradicts the table',
  'corpus-missing': () => 'Corpus not loaded — run npm run sources:quran / sources:hadith',
  'reviewer-error': () => 'Reviewer could not run',
};

const REVIEWER_EN = { quran: 'Quran reviewer', hadith: 'Hadith reviewer', fiqh: 'Fiqh reviewer' };

const SUGGESTION = {
  mismatch: (f) => (f.referenceText ? `Use the canonical text: ${f.referenceText}` : 'Use the canonical text'),
  not_found: () => 'Drop the attribution, or find the correct verse before publishing',
  'missing-source': () => 'Add the citation: book, number and grading',
  'rakats-mismatch': () => 'Correct the count (unless the sentence is a true/false question where the error is intentional)',
  'wudu-order': () => 'Reorder the steps to match the reference order',
};

export function statusLabel(status) {
  return STATUS_LABEL[status] || status;
}

export function englishMessage(f) {
  const fn = MESSAGE[f.status];
  return fn ? fn(f) : f.message || '';
}

function englishSuggestion(f) {
  const fn = SUGGESTION[f.status];
  if (fn) return fn(f);
  return f.suggestion && /[\u0600-\u06FF]/.test(f.suggestion) ? '' : f.suggestion || '';
}

export function summaryLinesEn(result) {
  const errors = result.findings.filter((f) => f.severity === 'error').length;
  const reviews = result.findings.filter((f) => f.severity === 'review').length;
  const decision =
    errors > 0
      ? `REJECTED (${errors} error${errors === 1 ? '' : 's'} block publication: ${[...new Set(result.findings.filter((f) => f.severity === 'error').map((f) => f.status))].join(', ')})`
      : reviews > 0
        ? `NEEDS FIX (${reviews} item${reviews === 1 ? '' : 's'} need a human look before publishing)`
        : 'ACCEPTED: no verse mismatch, no undocumented hadith, no fiqh contradiction';

  const lines = [`mizan ${result.version} · ${result.unitsChecked} text units`];
  for (const r of result.reports) {
    const c = r.counts;
    lines.push(`  ${REVIEWER_EN[r.reviewerId] || r.reviewerId || r.reviewer}: ${c.error} error · ${c.review} review · ${c.info} note · ${c.pass} pass  (${r.durationMs}ms)`);
  }
  lines.push(`Decision: ${decision}`);
  return lines;
}

export function toConsoleEn(result) {
  const lines = summaryLinesEn(result);
  const bad = result.findings.filter((f) => f.severity === 'error' || f.severity === 'review');
  if (bad.length) {
    lines.push('');
    for (const f of bad.slice(0, 200)) {
      lines.push(`[${SEV_LABEL[f.severity] || f.severity}] ${statusLabel(f.status)}  ${f.file}:${f.line}`);
      lines.push(`   quote:     ${String(f.quote || '').replace(/\n/g, ' ').slice(0, 160)}`);
      if (f.reference) lines.push(`   reference: ${f.reference}`);
      if (f.referenceText) lines.push(`   canonical: ${String(f.referenceText).slice(0, 200)}`);
      const msg = englishMessage(f);
      if (msg) lines.push(`   ${msg}`);
      const sug = englishSuggestion(f);
      if (sug) lines.push(`   fix: ${sug}`);
    }
    if (bad.length > 200) lines.push(`… and ${bad.length - 200} more (see the Markdown report)`);
  }
  return lines.join('\n');
}
