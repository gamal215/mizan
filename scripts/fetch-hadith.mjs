#!/usr/bin/env node
// ينزّل الكتب الستة ويبني فهرس الأحاديث المضغوط data/hadith-index.json.gz
// المصدر: fawazahmed0/hadith-api (نسخة مثبتة) — النصوص من sunnah.com
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokens } from '../src/normalize.mjs';

const PIN = 'fawazahmed0/hadith-api@1';
const BOOKS = [
  { key: 'bukhari', id: 'ara-bukhari', name: 'صحيح البخاري' },
  { key: 'muslim', id: 'ara-muslim', name: 'صحيح مسلم' },
  { key: 'abudawud', id: 'ara-abudawud', name: 'سنن أبي داود' },
  { key: 'tirmidhi', id: 'ara-tirmidhi', name: 'سنن الترمذي' },
  { key: 'nasai', id: 'ara-nasai', name: 'سنن النسائي' },
  { key: 'ibnmajah', id: 'ara-ibnmajah', name: 'سنن ابن ماجه' },
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

const items = [];
for (const book of BOOKS) {
  const url = `https://cdn.jsdelivr.net/gh/${PIN}/editions/${book.id}.min.json`;
  process.stdout.write(`تنزيل ${book.name}… `);
  const data = await getJson(url);
  let added = 0;
  for (const h of data.hadiths) {
    const text = String(h.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    items.push({
      b: book.key,
      n: String(h.hadithnumber ?? ''),
      ar: String(h.arabicnumber ?? ''),
      g: (h.grades || []).map((x) => `${x.name}: ${x.grade}`).join(' | '),
      t: text,
    });
    added++;
  }
  console.log(`${added} حديث`);
}

const payload = {
  meta: {
    source: `https://cdn.jsdelivr.net/gh/${PIN}/editions/ara-<book>.min.json`,
    books: BOOKS.map((b) => ({ key: b.key, name: b.name })),
    count: items.length,
    builtAt: new Date().toISOString(),
  },
  items,
};

mkdirSync(join(root, 'data'), { recursive: true });
const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 });
writeFileSync(join(root, 'data', 'hadith-index.json.gz'), gz);
console.log(`تم: ${items.length} حديث — ${(gz.length / 1048576).toFixed(1)} ميجا مضغوطة`);

// فهرس كلمات سريع للاختبار
let tokCount = 0;
for (const it of items) tokCount += tokens(it.t).length;
console.log(`كلمات المدونة: ${tokCount}`);
