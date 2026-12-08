#!/usr/bin/env node
/**
 * GutenReader catalog builder.
 *
 * Reads Project Gutenberg's public catalog CSV and emits a compact, deduplicated
 * JSON file used by the static app. No dependencies, no build framework — just
 * Node's built-in fetch and fs, so this stays runnable for a long time.
 *
 *   node scripts/build-catalog.mjs
 *   node scripts/build-catalog.mjs --csv=/path/to/pg_catalog.csv
 *
 * Source: https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CSV_URL = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv';
const OUT_DIR = resolve(ROOT, 'public/data');
const OUT_FILE = resolve(OUT_DIR, 'catalog.json');
const MANIFEST_FILE = resolve(OUT_DIR, 'manifest.json');
const SHARD_DIR = resolve(OUT_DIR, 'books');
const SHARD_SIZE = 1000;

const args = process.argv.slice(2);
const localArg = args.find((a) => a.startsWith('--csv='));
const LOCAL_CSV = localArg ? localArg.slice('--csv='.length) : null;

/** RFC 4180 CSV parser (quoted fields, escaped quotes, embedded newlines). */
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      // ignore; \r\n and lone \r both end the field on the following \n
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

/** "Austen, Jane, 1775-1817" -> "Jane Austen". Falls back gracefully. */
function displayAuthor(raw) {
  const parts = raw.split(',').map((p) => p.trim());
  const dateIdx = parts.findIndex((p) => /^\d{3,4}\s*(-\s*\d{0,4})?$/.test(p) || /^ca\.\s*\d/.test(p));
  const nameParts = dateIdx > 0 ? parts.slice(0, dateIdx) : parts;
  if (nameParts.length >= 2) {
    const [last, ...rest] = nameParts;
    // Multi-word given names, initials and suffixes all survive here.
    return clean([...rest, last].join(' '));
  }
  return clean(nameParts[0] || raw);
}

const authorSortKey = (raw) =>
  clean(raw.split(',')[0] || raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Broad Library of Congress class labels for the browse filter. */
const LCC = {
  A: 'General Works',
  B: 'Philosophy & Religion',
  C: 'Auxiliary History',
  D: 'World History',
  E: 'American History',
  F: 'Local American History',
  G: 'Geography & Recreation',
  H: 'Social Sciences',
  J: 'Political Science',
  K: 'Law',
  L: 'Education',
  M: 'Music',
  N: 'Fine Arts',
  P: 'Literature & Language',
  Q: 'Science',
  R: 'Medicine',
  S: 'Agriculture',
  T: 'Technology',
  U: 'Military Science',
  V: 'Naval Science',
  Z: 'Bibliography',
};

/** "Fiction -- History" -> "Fiction"; "Category: X" is not a subject. */
function topSubject(raw) {
  const first = clean(raw.split(';')[0].split('--')[0]);
  if (!first || /^category:/i.test(first)) return '';
  return first;
}

async function loadCSV() {
  if (LOCAL_CSV) {
    process.stdout.write(`Reading local CSV ${LOCAL_CSV}\n`);
    return await readFile(LOCAL_CSV, 'utf8');
  }
  process.stdout.write(`Downloading ${CSV_URL}\n`);
  const res = await fetch(CSV_URL, {
    headers: { 'User-Agent': 'GutenReader-catalog-builder/1.0 (+https://gutenreader.pages.dev)' },
  });
  if (!res.ok) throw new Error(`Catalog download failed: HTTP ${res.status}`);
  return await res.text();
}

async function main() {
  const csv = await loadCSV();
  const rows = parseCSV(csv);
  const header = rows.shift().map((h) => h.trim());
  const col = Object.fromEntries(header.map((h, i) => [h, i]));

  const langs = [];
  const langIdx = new Map();
  const types = [];
  const typeIdx = new Map();
  const authors = [];
  const authorIdx = new Map();
  const subjects = [];
  const subjectIdx = new Map();
  const books = [];

  const counts = { rows: rows.length, skipped: 0, noAuthor: 0, byType: {}, byLang: {} };

  const intern = (value, list, index, payload) => {
    let i = index.get(value);
    if (i === undefined) {
      i = list.length;
      index.set(value, i);
      list.push(payload === undefined ? value : payload);
    }
    return i;
  };

  for (const row of rows) {
    const id = Number.parseInt(row[col['Text#']], 10);
    const title = clean(row[col.Title]);
    if (!Number.isFinite(id) || id <= 0 || !title) {
      counts.skipped++;
      continue;
    }
    const type = clean(row[col.Type]) || 'Text';
    const issued = clean(row[col.Issued]);
    const m = issued.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dateNum = m ? Number(m[1] + m[2] + m[3]) : 0;

    const rawLang = clean(row[col.Language]) || 'en';
    const lang = rawLang.split(/[;,]/)[0].trim().toLowerCase() || 'en';

    const rawAuthor = clean(row[col.Authors]);
    let aIdx = -1;
    if (rawAuthor) {
      const first = rawAuthor.split(';')[0].trim();
      if (first) {
        aIdx = intern(first, authors, authorIdx, [authorSortKey(first), displayAuthor(first)]);
      }
    } else {
      counts.noAuthor++;
    }

    const rawSubjects = clean(row[col.Subjects]);
    const subs = [];
    if (rawSubjects) {
      for (const piece of rawSubjects.split(';')) {
        const top = topSubject(piece);
        if (top) {
          const si = intern(top, subjects, subjectIdx);
          if (!subs.includes(si)) subs.push(si);
        }
      }
    }

    const loccRaw = clean(row[col.LoCC]);
    const loccLetter = loccRaw ? loccRaw[0].toUpperCase() : '';
    const locc = LCC[loccLetter] ? loccLetter : '';

    counts.byType[type] = (counts.byType[type] || 0) + 1;
    counts.byLang[lang] = (counts.byLang[lang] || 0) + 1;

    books.push([
      id,
      title,
      aIdx,
      intern(lang, langs, langIdx),
      intern(type, types, typeIdx),
      dateNum,
      subs,
      locc,
    ]);
  }

  books.sort((a, b) => a[0] - b[0]);

  const output = {
    v: 1,
    generated: new Date().toISOString(),
    source: 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv',
    langs,
    types,
    authors,
    subjects,
    lcc: LCC,
    books,
  };

  await mkdir(OUT_DIR, { recursive: true });
  const json = JSON.stringify(output);
  await writeFile(OUT_FILE, json);
  const { size } = await stat(OUT_FILE);

  // ---- Small manifest: counts and fresh picks for the landing page ----
  const countBy = (list, keyFn) => {
    const map = new Map();
    for (const book of list) {
      const k = keyFn(book);
      if (k === undefined || k === null || k === '') continue;
      map.set(k, (map.get(k) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const langCounts = countBy(books, (b) => langs[b[3]]);
  const subjectTally = new Map();
  for (const book of books) {
    for (const si of book[6]) {
      subjectTally.set(si, (subjectTally.get(si) || 0) + 1);
    }
  }
  const subjectCounts = [...subjectTally.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([si, count]) => [subjects[si], count]);
  const newest = books
    .filter((b) => b[5] > 0)
    .sort((a, b) => b[5] - a[5])
    .slice(0, 12)
    .map(toShardRecord);

  const manifest = {
    v: 1,
    generated: output.generated,
    source: output.source,
    total: books.length,
    bytes: size,
    texts: books.filter((b) => types[b[4]] === 'Text').length,
    authors: authors.length,
    subjects: subjects.length,
    languages: langCounts.map(([code, count]) => ({ code, count })),
    topSubjects: subjectCounts.slice(0, 18).map(([name, count]) => ({ name, count })),
    types: types.map((name, i) => ({
      name,
      count: books.filter((b) => b[4] === i).length,
    })),
    years: {
      min: Math.min(...books.filter((b) => b[5] > 0).map((b) => Math.floor(b[5] / 10000))),
      max: Math.max(...books.map((b) => Math.floor(b[5] / 10000))),
    },
    newest,
  };
  await writeFile(MANIFEST_FILE, JSON.stringify(manifest));

  // ---- Shards: ~1,000 books each, direct strings, for detail/reader pages ----
  await mkdir(SHARD_DIR, { recursive: true });
  const shards = new Map();
  for (const book of books) {
    const key = Math.floor(book[0] / SHARD_SIZE);
    if (!shards.has(key)) shards.set(key, []);
    shards.get(key).push(toShardRecord(book));
  }
  for (const [key, list] of shards) {
    await writeFile(resolve(SHARD_DIR, `${key}.json`), JSON.stringify(list));
  }

  function toShardRecord(b) {
    const [id, title, aIdx, lIdx, tIdx, dateNum, subs, locc] = b;
    return [
      id,
      title,
      aIdx >= 0 ? authors[aIdx][1] : 'Unknown',
      langs[lIdx],
      types[tIdx],
      dateNum,
      subs.map((i) => subjects[i]),
      locc,
    ];
  }

  const shardSize = await stat(resolve(SHARD_DIR, `${shards.keys().next().value}.json`));

  const langList = Object.entries(counts.byLang)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([l, n]) => `${l}:${n}`)
    .join(' ');
  const typeList = Object.entries(counts.byType)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t}:${n}`)
    .join(' ');

  process.stdout.write(
    [
      '',
      `Rows parsed:      ${counts.rows}`,
      `Books written:    ${books.length} (skipped ${counts.skipped})`,
      `Without author:   ${counts.noAuthor}`,
      `Authors:          ${authors.length}`,
      `Subjects:         ${subjects.length}`,
      `Languages:        ${langs.length}  ${langList}`,
      `Types:            ${typeList}`,
      `Output:           ${OUT_FILE} (${(size / 1024 / 1024).toFixed(2)} MB raw)`,
      `Manifest:         ${MANIFEST_FILE}`,
      `Shards:           ${shards.size} files (~${(shardSize.size / 1024).toFixed(0)} KB each)`,
      '',
    ].join('\n')
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
