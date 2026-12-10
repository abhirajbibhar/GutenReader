/* GutenReader core: theme, storage, catalogue loading, search, filters.
   Plain ES modules, no dependencies. */

export const DATA = {
  manifest: 'data/manifest.json',
  catalog: 'data/catalog.json',
  shard: (id) => `data/books/${Math.floor(id / 1000)}.json`,
};

export const GUTENBERG = 'https://www.gutenberg.org';

/* ---------------- Small utilities ---------------- */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function debounce(fn, wait = 140) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export const storage = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode / quota — reading still works */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

const numberFormat = new Intl.NumberFormat('en');
export const formatNumber = (n) => numberFormat.format(n);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(dateNum) {
  if (!dateNum) return '—';
  const y = Math.floor(dateNum / 10000);
  const m = Math.floor((dateNum % 10000) / 100);
  const d = dateNum % 100;
  if (m < 1 || m > 12 || d < 1) return String(y);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
export const yearOf = (dateNum) => (dateNum ? Math.floor(dateNum / 10000) : null);

const LANGUAGE_FALLBACK = {
  en: 'English',
  fr: 'French',
  fi: 'Finnish',
  de: 'German',
  nl: 'Dutch',
  it: 'Italian',
  es: 'Spanish',
  hu: 'Hungarian',
  pt: 'Portuguese',
  zh: 'Chinese',
  sv: 'Swedish',
  el: 'Greek',
  eo: 'Esperanto',
  la: 'Latin',
  ca: 'Catalan',
  da: 'Danish',
  tl: 'Tagalog',
  pl: 'Polish',
  ja: 'Japanese',
  ru: 'Russian',
  he: 'Hebrew',
  enm: 'Middle English',
  ar: 'Arabic',
  fa: 'Persian',
  is: 'Icelandic',
  ga: 'Irish',
  cy: 'Welsh',
  cs: 'Czech',
  ro: 'Romanian',
  no: 'Norwegian',
  sr: 'Serbian',
  sl: 'Slovenian',
  lt: 'Lithuanian',
  yi: 'Yiddish',
  sa: 'Sanskrit',
  myn: 'Mayan',
  ia: 'Interlingua',
  af: 'Afrikaans',
  gl: 'Galician',
  eu: 'Basque',
  te: 'Telugu',
  bo: 'Tibetan',
};
const languageNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    return null;
  }
})();
export function languageLabel(code) {
  if (!code) return '';
  try {
    const name = languageNames?.of(code);
    if (name && name !== code) {
      return name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
    }
  } catch {
    /* unsupported tag — fall through */
  }
  return LANGUAGE_FALLBACK[code] || code.toUpperCase();
}

export const LCC_NAMES = {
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

export const typeLabel = (name) =>
  String(name)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());

export const coverUrl = (id) => `${GUTENBERG}/cache/epub/${id}/pg${id}.cover.medium.jpg`;
export const bookUrl = (id) => `book.html?id=${id}`;
export const readerUrl = (id) => `read.html?id=${id}`;
export const gutenbergBook = (id) => `${GUTENBERG}/ebooks/${id}`;
export const epubUrl = (id) => `${GUTENBERG}/ebooks/${id}.epub3.images`;
export const textUrl = (id) => `${GUTENBERG}/cache/epub/${id}/pg${id}.txt`;

/** Cover markup with a designed fallback for books Gutenberg has no cover for. */
export function coverHTML(id, title, { className = '', eager = false } = {}) {
  const hue = (Number(id) * 47) % 360;
  const initial = (String(title).match(/[A-Za-z0-9\u00c0-\uffff]/) || ['G'])[0].toUpperCase();
  const loading = eager ? 'eager' : 'lazy';
  return `<div class="cover ${className}" style="--hue:${hue}">
    <div class="cover-fallback" aria-hidden="true"><span class="cover-initial">${escapeHtml(initial)}</span><span class="cover-label">${escapeHtml(title)}</span></div>
    <img class="cover-img" src="${coverUrl(id)}" alt="" loading="${loading}" decoding="async" referrerpolicy="no-referrer">
  </div>`;
}

/* ---------------- Theme ---------------- */

const THEME_KEY = 'gutenreader:theme';
export function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0b1210' : '#f4f7f4';
  document.dispatchEvent(new CustomEvent('gr:theme', { detail: theme }));
}
export function initTheme() {
  for (const btn of $$('[data-theme-toggle]')) {
    btn.addEventListener('click', () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
  }
}

/* ---------------- Header / common UI ---------------- */

export function initChrome() {
  initTheme();
  initPwa();
  const header = $('[data-header]');
  if (header) {
    const onScroll = () => header.toggleAttribute('data-scrolled', window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  // Single delegated handlers keep cover fallbacks working for all renders.
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.classList.contains('cover-img')) {
        img.closest('.cover')?.classList.add('is-fallback');
        return;
      }
    },
    true
  );
  document.addEventListener(
    'load',
    (event) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.classList.contains('cover-img')) {
        img.closest('.cover')?.classList.add('is-loaded');
      }
    },
    true
  );
}

export function toast(message, actionLabel, onAction) {
  let host = $('.toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className =
      'toast-host fixed bottom-24 left-1/2 z-[100] flex w-[min(420px,calc(100%-2rem))] -translate-x-1/2 flex-col gap-2 pointer-events-none lg:bottom-6';
    document.body.append(host);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);
  if (actionLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction?.();
      el.remove();
    });
    el.append(btn);
  }
  host.append(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  }, actionLabel ? 8000 : 3600);
}

/* ---------------- PWA: service worker + install ---------------- */

let pwaStarted = false;

export function initPwa() {
  if (pwaStarted) return;
  pwaStarted = true;

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        /* Installing is optional: the site works normally without it. */
      });
    });
  }

  const buttons = $$('[data-install]');
  if (!buttons.length) return;

  const standalone = () =>
    matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const show = () =>
    buttons.forEach((btn) => {
      btn.classList.remove('hidden');
      btn.classList.add('inline-flex');
    });
  const hide = () =>
    buttons.forEach((btn) => {
      btn.classList.add('hidden');
      btn.classList.remove('inline-flex');
    });

  const isIOS =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  if (standalone()) hide();
  else if (isIOS) show();

  let prompt = null;
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    prompt = event;
    if (!standalone()) show();
  });
  addEventListener('appinstalled', () => {
    prompt = null;
    hide();
    toast('GutenReader is installed. It now opens like an app.');
  });

  for (const btn of buttons) {
    btn.addEventListener('click', async () => {
      if (prompt) {
        prompt.prompt();
        const choice = await prompt.userChoice.catch(() => ({}));
        if (choice.outcome === 'accepted') hide();
        prompt = null;
        return;
      }
      toast(
        isIOS
          ? 'Tap Share, then “Add to Home Screen”.'
          : 'Open your browser menu and choose “Install app”.'
      );
    });
  }
}

/* ---------------- Catalogue data ---------------- */

const normalizeCache = new Map();
export function normalize(value) {
  const str = String(value ?? '');
  if (str.length > 160) return str.toLowerCase();
  let hit = normalizeCache.get(str);
  if (hit === undefined) {
    hit = str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .toLowerCase();
    if (normalizeCache.size < 80000) normalizeCache.set(str, hit);
  }
  return hit;
}

const SORT_ARTICLES = /^(the|a|an|le|la|les|l'|der|die|das|el|los|las|il|un|une)\s+/i;
const sortKey = (title) => normalize(String(title).replace(SORT_ARTICLES, ''));

let manifestPromise;
export function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(DATA.manifest)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        manifestPromise = undefined;
        throw err;
      });
  }
  return manifestPromise;
}

/* IndexedDB: keeps the parsed catalogue text locally so repeat visits are instant
   even after the HTTP cache expires, and lets us honour the manifest version. */
function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('no indexedDB'));
    const req = indexedDB.open('gutenreader', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

// IndexedDB can be unavailable (private windows, storage pressure) or unusually
// slow. It is a cache, never a requirement, so every access is time-boxed and
// failures simply fall through to the network.
async function idbGetSafe(key, timeout = 1200) {
  try {
    return await Promise.race([
      idbGet(key),
      new Promise((resolve) => setTimeout(() => resolve(undefined), timeout)),
    ]);
  } catch {
    return undefined;
  }
}

function prepareCatalog(raw, manifest) {
  const books = raw.books;
  raw.bookCount = books.length;
  raw.titleLower = new Array(books.length);
  raw.subjectText = new Array(books.length);
  raw.coverKey = new Array(books.length);
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    raw.titleLower[i] = normalize(b[1]);
    const subjects = b[6];
    let joined = '';
    for (let s = 0; s < subjects.length; s++) joined += (s ? ' ' : '') + normalize(raw.subjects[subjects[s]]);
    raw.subjectText[i] = joined;
  }
  raw.authorLower = raw.authors.map((a) => normalize(a[1]));
  raw.titleSort = books.map((b) => sortKey(b[1]));
  raw.byId = new Map();
  raw.authorIndexByName = new Map();
  raw.generated = manifest?.generated || raw.generated;
  for (let i = 0; i < books.length; i++) raw.byId.set(books[i][0], i);
  raw.authors.forEach((a, i) => {
    const key = normalize(a[1]);
    if (!raw.authorIndexByName.has(key)) raw.authorIndexByName.set(key, i);
  });
  return raw;
}

let catalogPromise;
let catalogProgress = null;

/**
 * Loads the whole catalogue, with byte progress and a local IndexedDB cache.
 * Resolves to { books, authors, ... } and is safe to call from many places.
 */
export function loadCatalog(onProgress) {
  if (onProgress) catalogProgress = onProgress;
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const manifest = await loadManifest();
      const cached = await idbGetSafe('catalog-v1');
      if (cached && cached.generated === manifest.generated && cached.text) {
        catalogProgress?.({ loaded: 1, total: 1, cached: true });
        return prepareCatalog(JSON.parse(cached.text), manifest);
      }
      const text = await fetchCatalogText(manifest);
      // Persist for the next visit without ever delaying this one.
      idbSet('catalog-v1', { generated: manifest.generated, text }).catch(() => {});
      return prepareCatalog(JSON.parse(text), manifest);
    })().catch((err) => {
      catalogPromise = undefined;
      throw err;
    });
  }
  return catalogPromise;
}

async function fetchCatalogText(manifest) {
  const res = await fetch(DATA.catalog);
  if (!res.ok) throw new Error(`Catalogue request failed (HTTP ${res.status})`);
  const total = Number(manifest.bytes) || 0;
  if (!res.body || !total) {
    const buf = await res.arrayBuffer();
    catalogProgress?.({ loaded: buf.byteLength, total: buf.byteLength });
    return new TextDecoder().decode(buf);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    catalogProgress?.({ loaded, total, cached: false });
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  catalogProgress?.({ loaded, total, cached: false });
  return new TextDecoder().decode(bytes);
}

/** Get a single book record (and its author/language) without the full catalogue. */
export async function loadShardBook(id) {
  const res = await fetch(DATA.shard(id));
  if (!res.ok) throw new Error(`Book ${id} not found`);
  const list = await res.json();
  const record = list.find((b) => b[0] === Number(id));
  if (!record) throw new Error(`Book ${id} not found`);
  return {
    id: record[0],
    title: record[1],
    author: record[2],
    lang: record[3],
    type: record[4],
    date: record[5],
    subjects: record[6],
    lcc: record[7],
  };
}

export function bookFromCatalog(catalog, book) {
  const aIdx = book[2];
  return {
    id: book[0],
    title: book[1],
    author: aIdx >= 0 ? catalog.authors[aIdx][1] : 'Unknown',
    authorSort: aIdx >= 0 ? catalog.authors[aIdx][0] : '~',
    authorIndex: aIdx,
    lang: catalog.langs[book[3]],
    type: catalog.types[book[4]],
    date: book[5],
    subjects: book[6].map((i) => catalog.subjects[i]),
    lcc: book[7],
  };
}

/* ---------------- Search / filter / sort ---------------- */

export const DEFAULT_FILTERS = () => ({
  q: '',
  scope: 'all',
  langs: [],
  types: ['Text'],
  subjects: [],
  lcc: [],
  from: null,
  to: null,
  author: '',
  sort: 'title',
  order: 'asc',
  page: 1,
  size: 24,
  view: 'grid',
});

export function activeFilterCount(filters) {
  let n = 0;
  if (filters.langs.length) n++;
  if (filters.subjects.length) n++;
  if (filters.lcc.length) n++;
  if (filters.author) n++;
  if (filters.from || filters.to) n++;
  if (!(filters.types.length === 1 && filters.types[0] === 'Text')) n++;
  return n;
}

/**
 * Filter and score the catalogue. Returns an array of catalogue tuples
 * plus facet counts. Runs in a single O(n) pass over ~80k records.
 */
export function queryCatalog(catalog, filters) {
  const books = catalog.books;
  const languages = new Set(filters.langs);
  const types = new Set(filters.types);
  const subjectsWanted = filters.subjects.map((s) => normalize(s));
  const lcc = new Set(filters.lcc);
  const authorKey = filters.author ? normalize(filters.author) : '';
  const fromYear = filters.from || 0;
  const toYear = filters.to || 9999;

  const qNorm = normalize(filters.q.trim());
  const wordStart = qNorm ? new RegExp(`\\b${qNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : null;
  const terms = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
  const scope = filters.scope || 'all';
  const checkTitle = scope === 'all' || scope === 'title';
  const checkAuthor = scope === 'all' || scope === 'author';
  const checkSubject = scope === 'all' || scope === 'subject';

  const rows = [];
  const scores = [];
  const langCounts = new Map();
  const typeCounts = new Map();
  const lccCounts = new Map();
  const subjectCounts = new Map();

  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    const passLang = !languages.size || languages.has(catalog.langs[b[3]]);
    const passType = !types.size || types.has(catalog.types[b[4]]);
    const passAuthor = !authorKey || (b[2] >= 0 && normalize(catalog.authors[b[2]][1]) === authorKey);
    const year = b[5] ? Math.floor(b[5] / 10000) : 0;
    const passYear = (!fromYear && !toYear) || (year >= fromYear && year <= toYear);
    const passLcc = !lcc.size || lcc.has(b[7]);
    let passSubjects = true;
    if (subjectsWanted.length) {
      const own = b[6].map((si) => normalize(catalog.subjects[si]));
      passSubjects = subjectsWanted.every((wanted) => own.includes(wanted));
    }

    // Each facet is counted with its own filter excluded, so the options a
    // reader can switch to keep meaningful counts.
    if (passType && passAuthor && passYear && passLcc && passSubjects) {
      langCounts.set(b[3], (langCounts.get(b[3]) || 0) + 1);
    }
    if (passLang && passAuthor && passYear && passLcc && passSubjects) {
      typeCounts.set(b[4], (typeCounts.get(b[4]) || 0) + 1);
    }
    if (passLang && passType && passAuthor && passYear && passSubjects && b[7]) {
      lccCounts.set(b[7], (lccCounts.get(b[7]) || 0) + 1);
    }
    if (passLang && passType && passAuthor && passYear && passLcc) {
      for (const si of b[6]) subjectCounts.set(si, (subjectCounts.get(si) || 0) + 1);
    }

    if (!(passLang && passType && passAuthor && passYear && passLcc && passSubjects)) continue;

    if (!terms.length) {
      rows.push(i);
      continue;
    }

    let score = 0;
    let matchesAll = true;
    const title = catalog.titleLower[i];
    const author = b[2] >= 0 ? catalog.authorLower[b[2]] : '';
    const subjectText = catalog.subjectText[i];

    for (const term of terms) {
      let termScore = 0;
      if (checkTitle && title.includes(term)) termScore += 34;
      if (checkAuthor && author && author.includes(term)) termScore += 22;
      if (checkSubject && subjectText.includes(term)) termScore += 14;
      if (termScore === 0 && String(b[0]).includes(term)) termScore += 6;
      if (termScore === 0) {
        matchesAll = false;
        break;
      }
      score += termScore;
    }
    if (!matchesAll) continue;

    if (checkTitle) {
      if (title === qNorm) score += 4000;
      else if (title.startsWith(qNorm)) score += 1400;
      else if (title.includes(qNorm)) score += 500;
      if (wordStart.test(title)) score += 120;
    }
    if (checkAuthor && author) {
      if (author === qNorm) score += 900;
      else if (author.startsWith(qNorm)) score += 380;
      else if (author.includes(qNorm)) score += 200;
    }
    if (checkSubject && subjectText.includes(qNorm)) score += 70;

    rows.push(i);
    scores.push({ i, score });
  }

  // Relevance ordering; ties fall back to title so results feel stable.
  if (terms.length && filters.sort === 'relevance') {
    scores.sort((a, b) => b.score - a.score || catalog.titleLower[a.i].localeCompare(catalog.titleLower[b.i]));
    return {
      indices: scores.map((s) => s.i),
      facets: { langCounts, typeCounts, lccCounts, subjectCounts },
    };
  }

  return {
    indices: rows,
    facets: { langCounts, typeCounts, lccCounts, subjectCounts },
  };
}

export function sortIndices(catalog, indices, sort, order) {
  const books = catalog.books;
  const dir = order === 'desc' ? -1 : 1;
  const list = indices.slice();
  switch (sort) {
    case 'title':
      list.sort((x, y) => dir * catalog.titleSort[x].localeCompare(catalog.titleSort[y]));
      break;
    case 'author':
      list.sort((x, y) => {
        const a = books[x][2] >= 0 ? catalog.authors[books[x][2]][0] : '~';
        const b = books[y][2] >= 0 ? catalog.authors[books[y][2]][0] : '~';
        return dir * (a < b ? -1 : a > b ? 1 : 0) || catalog.titleSort[x].localeCompare(catalog.titleSort[y]);
      });
      break;
    case 'newest':
      // dir is 1 for ascending, -1 for descending.
      list.sort((x, y) => dir * (books[x][5] - books[y][5]) || books[x][0] - books[y][0]);
      break;
    case 'oldest':
      list.sort((x, y) => -dir * (books[x][5] - books[y][5]) || books[x][0] - books[y][0]);
      break;
    case 'id':
      list.sort((x, y) => dir * (books[x][0] - books[y][0]));
      break;
    default:
      list.sort((x, y) => catalog.titleSort[x].localeCompare(catalog.titleSort[y]));
  }
  return list;
}

/* ---------------- URL state ---------------- */

export const defaultOrder = (sort) => (sort === 'newest' ? 'desc' : sort === 'relevance' ? '' : 'asc');

export function filtersToParams(filters) {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.scope !== 'all') params.set('scope', filters.scope);
  if (filters.author) params.set('author', filters.author);
  if (filters.langs.length) params.set('lang', filters.langs.join(','));
  const types = [...filters.types].sort().join(',');
  if (types !== 'Text') params.set('type', types);
  for (const subject of filters.subjects) params.append('subject', subject);
  if (filters.lcc.length) params.set('lcc', filters.lcc.join(','));
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  const defaultSort = filters.q ? 'relevance' : 'title';
  if (filters.sort !== defaultSort) params.set('sort', filters.sort);
  if (filters.order && filters.order !== defaultOrder(filters.sort)) params.set('order', filters.order);
  if (filters.page > 1) params.set('page', filters.page);
  if (filters.size !== 24) params.set('size', filters.size);
  if (filters.view !== 'grid') params.set('view', filters.view);
  return params;
}

export function paramsToFilters(search = location.search) {
  const f = DEFAULT_FILTERS();
  const p = new URLSearchParams(search);
  const str = (key, fallback = '') => p.get(key) ?? fallback;
  f.q = str('q');
  f.scope = ['all', 'title', 'author', 'subject'].includes(str('scope')) ? str('scope') : 'all';
  f.author = str('author');
  f.langs = (p.get('lang') || '').split(',').filter(Boolean);
  f.types = p.has('type') ? (p.get('type') || '').split(',').filter(Boolean) : ['Text'];
  f.subjects = p.getAll('subject').filter(Boolean);
  f.lcc = (p.get('lcc') || '').split(',').filter(Boolean);
  f.from = Number(p.get('from')) || null;
  f.to = Number(p.get('to')) || null;
  f.sort = ['relevance', 'title', 'author', 'newest', 'id'].includes(str('sort'))
    ? str('sort')
    : f.q
      ? 'relevance'
      : 'title';
  f.order = ['asc', 'desc'].includes(str('order')) ? str('order') : defaultOrder(f.sort);
  f.page = Math.max(1, Number(p.get('page')) || 1);
  f.size = [24, 48, 96].includes(Number(p.get('size'))) ? Number(p.get('size')) : 24;
  f.view = str('view') === 'table' ? 'table' : 'grid';
  return f;
}

/* ---------------- Search suggestions ---------------- */

/**
 * Quick top-N matches for the header/hero search box. Requires the full
 * catalogue to be loaded; callers should load it lazily on focus.
 */
export function suggest(catalog, query, limit = 7) {
  const q = normalize(query.trim());
  if (q.length < 2) return [];
  const terms = q.split(/\s+/);
  const out = [];
  for (let i = 0; i < catalog.books.length; i++) {
    const b = catalog.books[i];
    const title = catalog.titleLower[i];
    let score = 0;
    let all = true;
    for (const term of terms) {
      if (title.includes(term)) score += 10;
      else if (b[2] >= 0 && catalog.authorLower[b[2]].includes(term)) score += 4;
      else if (catalog.subjectText[i].includes(term)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (!all) continue;
    if (title === q) score += 200;
    else if (title.startsWith(q)) score += 60;
    else if (title.includes(q)) score += 25;
    out.push({ i, score });
    if (out.length > 400) {
      out.sort((a, b) => b.score - a.score);
      out.length = limit * 3;
    }
  }
  out.sort((a, b) => b.score - a.score || catalog.titleLower[a.i].localeCompare(catalog.titleLower[b.i]));
  return out.slice(0, limit).map((entry) => bookFromCatalog(catalog, catalog.books[entry.i]));
}
