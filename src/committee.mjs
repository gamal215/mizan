// ميزان — لجنة المراجعة: أعضاء بمصادر معلنة، ومنسّق يخرج القرار
import { reviewUnitForQuran } from './checks/quran.mjs';
import { reviewHadith } from './checks/hadith.mjs';
import { reviewFiqh } from './checks/fiqh.mjs';

export const VERSION = '1.0.0';

/** أعضاء اللجنة: كل عضو له مصادر معلنة ومخرَج مكتوب */
export function committeeMembers(ctx = {}) {
  return [
    {
      id: 'quran',
      name: 'مُدقّق القرآن',
      scope: 'كل نص قرآني في المحتوى: مطابقة حرفية مع المصحف بعد تجريد التشكيل، وكشف النقص أو الزيادة أو تغيير حرف',
      sources: [
        'نص المصحف الإملائي المعتمد: api.alquran.cloud — edition quran-simple',
        'الرسم العثماني للمقارنة: api.alquran.cloud — edition quran-uthmani',
        'نسخة مثبتة داخل المستودع: data/quran.json (6236 آية)',
      ],
      output: 'لكل اقتباس: الحالة (مطابق/جزئي/مخالف/غير موجود) + السورة والآية + النص المعتمد + قائمة الفروق كلمة بكلمة',
      run: (unit) => reviewUnitForQuran(ctx.quran, unit, { hadith: ctx.hadith }),
    },
    {
      id: 'hadith',
      name: 'مُدقّق الحديث',
      scope: 'كل حديث: وجود الكتاب والرقم والحكم، ومطابقة اللفظ مع المدونة، وكشف نسبة الحديث لكتاب أو رقم غير صحيح',
      sources: [
        'الكتب الستة بنصوصها وأرقامها وأحكام المحدّثين: fawazahmed0/hadith-api (نصوص sunnah.com)',
        'نسخة مثبتة داخل المستودع: data/hadith-index.json.gz (34153 حديثًا)',
        'قاعدة الصحيحين: الحكم صحيح بحكم الكتاب نفسه',
      ],
      output: 'لكل حديث: الكتاب + الرقم + الحكم، والحالة (موثّق/رقم غير مطابق/نص غير موجود/بلا مرجع) + النص من المدونة',
      run: (unit) => reviewHadith(ctx.hadith, unit.text, { file: unit.file, line: unit.line, col: unit.col, fields: unit.fields }),
    },
    {
      id: 'fiqh',
      name: 'مُراجع الفقه',
      scope: 'عدد ركعات الفرائض، ترتيب خطوات الوضوء، عدد جمل الأذان — على رأي الجمهور',
      sources: [
        'بداية المجتهد — ابن رشد (ركعات الفرائض)',
        'المجموع — النووي، المغني — ابن قدامة (صفة الوضوء)',
        'الفقه على المذاهب الأربعة — الجزيري',
        'دار الإفتاء المصرية (التسمية وسنن الوضوء)',
        'جدول القواعد المعلن: data/fiqh.json',
      ],
      output: 'لكل مسألة: ما ورد في المحتوى، وما يقوله المرجع، والفارق',
      run: (unit) => reviewFiqh(ctx.fiqh, unit),
    },
  ];
}

const SEV_ORDER = { error: 0, review: 1, info: 2, pass: 3 };

export function decide(findings) {
  const errors = findings.filter((f) => f.severity === 'error');
  const reviews = findings.filter((f) => f.severity === 'review');
  if (errors.length) {
    return {
      code: 'reject',
      label: 'مرفوض',
      reason: `${errors.length} خطأً يمنع النشر: ${[...new Set(errors.map((e) => e.status))].join('، ')}`,
    };
  }
  if (reviews.length) {
    return { code: 'fix', label: 'يحتاج تصحيح', reason: `${reviews.length} بندًا يحتاج مراجعة بشرية قبل النشر` };
  }
  return { code: 'accept', label: 'مقبول', reason: 'لا خطأ في النص القرآني، ولا حديث بلا مرجع، ولا مخالفة فقهية' };
}

/**
 * تشغيل اللجنة على وحدات نصية.
 * كل تقرير يُسجَّل بتاريخه واسم الفاحص ومصادره، عشان يبقى فيه أثر.
 */
export function runCommittee(units, ctx) {
  const startedAt = new Date().toISOString();
  const members = committeeMembers(ctx);
  const reports = [];
  const allFindings = [];

  for (const m of members) {
    const t0 = Date.now();
    const findings = [];
    for (const unit of units) {
      if (unit.error) continue;
      if (!unit.text || unit.text.length < 3) continue;
      let out = [];
      try {
        out = m.run(unit) || [];
      } catch (err) {
        out = [{
          check: m.id,
          severity: 'review',
          status: 'reviewer-error',
          file: unit.file,
          line: unit.line,
          quote: unit.text.slice(0, 120),
          message: `تعذّر الفحص: ${err.message}`, stack: String(err.stack || '').split('\n').slice(1, 3).join(' | '),
        }];
      }
      findings.push(...out);
    }
    findings.sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9));
    const report = {
      reviewerId: m.id,
      reviewer: m.name,
      scope: m.scope,
      sources: m.sources,
      output: m.output,
      ranAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      unitsChecked: units.length,
      counts: {
        error: findings.filter((f) => f.severity === 'error').length,
        review: findings.filter((f) => f.severity === 'review').length,
        info: findings.filter((f) => f.severity === 'info').length,
        pass: findings.filter((f) => f.severity === 'pass').length,
      },
      findings,
    };
    reports.push(report);
    allFindings.push(...findings);
  }

  const decision = decide(allFindings);
  return {
    tool: 'mizan',
    version: VERSION,
    startedAt,
    finishedAt: new Date().toISOString(),
    unitsChecked: units.length,
    reports,
    decision: {
      ...decision,
      decidedBy: 'المنسّق',
      decidedAt: new Date().toISOString(),
      rule: 'أي خطأ في نص قرآني أو حديث بلا مرجع أو مخالفة فقهية = مرفوض. أي بند يحتاج مراجعة بشرية = يحتاج تصحيح. غير ذلك = مقبول.',
    },
    findings: allFindings,
  };
}
