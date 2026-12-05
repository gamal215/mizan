#!/usr/bin/env node
// ميزان — أداة مراجعة النصوص الدينية
// أمر واحد يشغّل الفحص على مجلد محتوى:
//   node bin/mizan.mjs check ./content
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadQuran } from '../src/sources/quran.mjs';
import { loadHadith } from '../src/sources/hadith.mjs';
import { loadFiqh } from '../src/checks/fiqh.mjs';
import { extractFromDir } from '../src/extract.mjs';
import { runCommittee, committeeMembers, decide, VERSION } from '../src/committee.mjs';
import { toMarkdown, toConsole, summaryLines } from '../src/report.mjs';
import { toConsoleEn } from '../src/report-en.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { args[key] = next; i++; }
      else args[key] = true;
    } else args._.push(a);
  }
  return args;
}

const HELP = `ميزان ${VERSION} — لجنة مراجعة النصوص الدينية

الاستخدام:
  node bin/mizan.mjs check <مجلد> [خيارات]
  node bin/mizan.mjs committee
  node bin/mizan.mjs sources

خيارات check:
  --md <ملف>       اكتب تقرير Markdown
  --json <ملف>     اكتب التقرير الكامل JSON
  --audit <مجلد>   سجّل نسخة موقّعة بالتاريخ في المجلد (افتراضي: audit)
  --only <قائمة>   أعضاء فقط: quran,hadith,fiqh
  --quiet          اطبع القرار فقط
  --lang <ar|en>   لغة مخرَج الطرفية (افتراضي: ar)
  --fail-on-error  اخروج بكود 1 عند وجود خطأ (مفيد في CI)

أمثلة:
  node bin/mizan.mjs check ./content
  node bin/mizan.mjs check ./content --md report.md --fail-on-error
`;

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'help';

if (cmd === 'help' || args.help) {
  console.log(HELP);
  process.exit(0);
}

if (cmd === 'committee') {
  const members = committeeMembers({});
  console.log(`أعضاء لجنة ميزان ${VERSION}:\n`);
  for (const m of members) {
    console.log(`## ${m.name} (${m.id})`);
    console.log(`المدى: ${m.scope}`);
    console.log('المصادر:');
    for (const s of m.sources) console.log(`  - ${s}`);
    console.log(`المخرَج: ${m.output}\n`);
  }
  console.log('المنسّق: يجمع التقارير ويخرج قرارًا واحدًا: مقبول / يحتاج تصحيح / مرفوض');
  process.exit(0);
}

if (cmd === 'sources') {
  const quranPath = join(process.cwd(), 'data', 'quran.json');
  const hadithPath = join(process.cwd(), 'data', 'hadith-index.json.gz');
  console.log('مصادر ميزان:');
  console.log(`  القرآن  data/quran.json           ${existsSync(quranPath) ? 'موجود' : 'ناقص — شغّل npm run sources:quran'}`);
  console.log(`  الحديث  data/hadith-index.json.gz ${existsSync(hadithPath) ? 'موجود' : 'ناقص — شغّل npm run sources:hadith'}`);
  console.log('  الفقه   data/fiqh.json           جدول قواعد معلن داخل المستودع');
  process.exit(0);
}

if (cmd !== 'check') {
  console.log(HELP);
  process.exit(2);
}

const target = args._[1];
if (!target) {
  console.error('لازم تحدد مجلد المحتوى: node bin/mizan.mjs check <مجلد>');
  process.exit(2);
}
const dir = resolve(target);
if (!existsSync(dir)) {
  console.error(`المسار غير موجود: ${dir}`);
  process.exit(2);
}

const only = args.only ? String(args.only).split(',').map((s) => s.trim()) : null;

const t0 = Date.now();
process.stderr.write('تحميل المصادر… ');
const quran = loadQuran();
const hadith = loadHadith();
const fiqh = loadFiqh();
process.stderr.write(`تم (${Date.now() - t0}ms)\n`);

process.stderr.write('استخراج وحدات النص… ');
const units = extractFromDir(dir).filter((u) => !u.error);
process.stderr.write(`${units.length} وحدة\n`);

const result = runCommittee(units, { quran, hadith, fiqh });
if (only) {
  result.reports = result.reports.filter((r) => only.includes(r.reviewerId));
  const kept = new Set(result.reports.map((r) => r.reviewerId));
  result.findings = result.findings.filter((f) => kept.has(f.check));
  result.decision = { ...decide(result.findings), decidedBy: 'المنسّق', decidedAt: new Date().toISOString(), rule: result.decision.rule };
}

const lang = String(args.lang || 'ar').toLowerCase();

if (args.quiet) {
  console.log(lang.startsWith('en') ? toConsoleEn(result).split('\n').pop() : `${result.decision.label}: ${result.decision.reason}`);
} else {
  console.log(lang.startsWith('en') ? toConsoleEn(result) : toConsole(result));
}

const stamp = result.startedAt.replace(/[:.]/g, '-');
if (args.md) {
  writeFileSync(resolve(String(args.md)), toMarkdown(result, { target: dir }), 'utf8');
  console.error(`تقرير Markdown: ${resolve(String(args.md))}`);
}
if (args.json) {
  writeFileSync(resolve(String(args.json)), JSON.stringify(result, null, 2), 'utf8');
  console.error(`تقرير JSON: ${resolve(String(args.json))}`);
}
if (args.audit) {
  const auditDir = resolve(String(args.audit));
  mkdirSync(auditDir, { recursive: true });
  const base = join(auditDir, `mizan-${stamp}`);
  writeFileSync(`${base}.json`, JSON.stringify(result, null, 2), 'utf8');
  writeFileSync(`${base}.md`, toMarkdown(result, { target: dir }), 'utf8');
  console.error(`سجل المراجعة: ${base}.md`);
}

if (args['fail-on-error'] && result.decision.code === 'reject') process.exit(1);
