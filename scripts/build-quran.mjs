#!/usr/bin/env node
// يبني data/quran.json من استجابة api.alquran.cloud (نص إملائي مبسّط + رسم عثماني)
// الاستخدام: node scripts/build-quran.mjs <simple.json> [uthmani.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const simplePath = process.argv[2];
const uthmaniPath = process.argv[3];
if (!simplePath) {
  console.error('الاستخدام: node scripts/build-quran.mjs <quran-simple.json> [quran-uthmani.json]');
  process.exit(1);
}

const simple = JSON.parse(readFileSync(simplePath, 'utf8'));
const uthmani = uthmaniPath ? JSON.parse(readFileSync(uthmaniPath, 'utf8')) : null;

const uMap = new Map();
if (uthmani) {
  for (const surah of uthmani.data.surahs) {
    for (const ayah of surah.ayahs) {
      uMap.set(`${surah.number}:${ayah.numberInSurah}`, ayah.text.replace(/\uFEFF/g, '').trim());
    }
  }
}

const ayahs = [];
for (const surah of simple.data.surahs) {
  for (const ayah of surah.ayahs) {
    const key = `${surah.number}:${ayah.numberInSurah}`;
    ayahs.push({
      s: surah.number,
      a: ayah.numberInSurah,
      sn: surah.name.replace(/^سُورَةُ\s*/, ''),
      t: ayah.text.replace(/\uFEFF/g, '').trim(),
      u: uMap.get(key) || undefined,
    });
  }
}

const out = {
  meta: {
    source: 'api.alquran.cloud — quran-simple (نص إملائي) + quran-uthmani (رسم عثماني)',
    edition: simple.data.edition,
    uthmaniEdition: uthmani?.data?.edition ?? null,
    count: ayahs.length,
    builtAt: new Date().toISOString(),
  },
  ayahs,
};

mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'data', 'quran.json'), JSON.stringify(out), 'utf8');
console.log(`تم بناء data/quran.json — ${ayahs.length} آية`);
