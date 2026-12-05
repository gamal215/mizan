// ميزان — إخراج التقرير (نص للطرفية + Markdown + JSON)
const SEV_LABEL = { error: 'خطأ', review: 'مراجعة', info: 'ملاحظة', pass: 'سليم' };
const STATUS_LABEL = {
  exact: 'مطابق',
  partial: 'جزئي',
  mismatch: 'مخالف',
  not_found: 'غير موجود',
  verified: 'موثّق',
  'missing-source': 'بلا مرجع',
  'missing-number': 'بلا رقم',
  'missing-grade': 'بلا حكم',
  'text-not-found': 'النص غير موجود',
  'text-approximate': 'لفظ مختلف',
  'book-mismatch': 'كتاب مختلف',
  'citation-mismatch': 'إسناد غير مطابق',
  'rakats-mismatch': 'ركعات مخالفة',
  'wudu-order': 'ترتيب مخالف',
  'adhan-count': 'عدد مخالف',
  'corpus-missing': 'مدونة غير محمّلة',
  'reviewer-error': 'تعذّر الفحص',
};

export function label(status) {
  return STATUS_LABEL[status] || status;
}

export function summaryLines(result) {
  const lines = [];
  lines.push(`ميزان ${result.version} — ${result.unitsChecked} وحدة نصية`);
  for (const r of result.reports) {
    const c = r.counts;
    lines.push(
      `  ${r.reviewer}: خطأ ${c.error} · مراجعة ${c.review} · ملاحظة ${c.info} · سليم ${c.pass}  (${r.durationMs}ms)`,
    );
  }
  lines.push(`القرار: ${result.decision.label} — ${result.decision.reason}`);
  return lines;
}

export function toMarkdown(result, opts = {}) {
  const out = [];
  out.push(`# تقرير لجنة مراجعة النصوص الدينية — ميزان ${result.version}`);
  out.push('');
  out.push(`- بدأ: ${result.startedAt}`);
  out.push(`- انتهى: ${result.finishedAt}`);
  if (opts.target) out.push(`- المجلد المفحوص: \`${opts.target}\``);
  out.push(`- الوحدات النصية: ${result.unitsChecked}`);
  out.push('');
  out.push(`## القرار: ${result.decision.label}`);
  out.push('');
  out.push(result.decision.reason);
  out.push('');
  out.push(`> ${result.decision.rule}`);
  out.push('');
  out.push('## أعضاء اللجنة');
  out.push('');
  out.push('| العضو | المدى | عدد الأخطاء | بنود للمراجعة | وقت الفحص |');
  out.push('|---|---|---|---|---|');
  for (const r of result.reports) {
    out.push(`| ${r.reviewer} | ${r.scope} | ${r.counts.error} | ${r.counts.review} | ${r.durationMs}ms |`);
  }
  out.push('');
  for (const r of result.reports) {
    out.push(`## ${r.reviewer}`);
    out.push('');
    out.push(`**المدى:** ${r.scope}`);
    out.push('');
    out.push('**المصادر المعلنة:**');
    for (const s of r.sources) out.push(`- ${s}`);
    out.push('');
    out.push(`**المخرَج:** ${r.output}`);
    out.push('');
    out.push(`**تاريخ الفحص:** ${r.ranAt}`);
    out.push('');
    const bad = r.findings.filter((f) => f.severity === 'error' || f.severity === 'review' || f.severity === 'info');
    if (!bad.length) {
      out.push('لا ملاحظات. ✅');
      out.push('');
      continue;
    }
    for (const f of bad) {
      out.push(`### [${SEV_LABEL[f.severity] || f.severity}] ${label(f.status)} — \`${f.file}:${f.line}\``);
      out.push('');
      out.push(`- النص: ${String(f.quote || '').replace(/\n/g, ' ').slice(0, 300)}`);
      if (f.reference) out.push(`- المرجع: ${f.reference}`);
      if (f.referenceText) out.push(`- النص المعتمد: ${f.referenceText}`);
      if (f.message) out.push(`- المشكلة: ${f.message}`);
      if (f.diff?.length) {
        out.push(`- الفروق: ${f.diff.map((d) => `${d.kind === 'word-changed' ? 'تغيّرت' : d.kind === 'missing-in-quote' ? 'ناقصة' : 'زايدة'} «${d.reference ?? d.corpus ?? ''}»${d.quote ? ` مقابل «${d.quote}»` : ''}`).join(' · ')}`);
      }
      if (f.suggestion) out.push(`- التصحيح المقترح: ${f.suggestion}`);
      out.push('');
    }
  }
  out.push('---');
  out.push('');
  out.push('© جمال أيمن · Gamal Ayman — MIT License');
  return out.join('\n');
}

export function toConsole(result) {
  const lines = summaryLines(result);
  const bad = result.findings.filter((f) => f.severity === 'error' || f.severity === 'review');
  if (bad.length) {
    lines.push('');
    for (const f of bad.slice(0, 200)) {
      lines.push(`[${SEV_LABEL[f.severity]}] ${label(f.status)} ${f.file}:${f.line}`);
      lines.push(`   النص: ${String(f.quote || '').replace(/\n/g, ' ').slice(0, 160)}`);
      if (f.reference) lines.push(`   المرجع: ${f.reference}`);
      if (f.referenceText) lines.push(`   المعتمد: ${String(f.referenceText).slice(0, 200)}`);
      if (f.message) lines.push(`   ${f.message}`);
      if (f.suggestion) lines.push(`   التصحيح: ${f.suggestion}`);
    }
    if (bad.length > 200) lines.push(`… و${bad.length - 200} بندًا آخر (شوف تقرير Markdown)`);
  }
  return lines.join('\n');
}
