import {
  $,
  $$,
  initChrome,
  loadCatalog,
  loadManifest,
  queryCatalog,
  sortIndices,
  filtersToParams,
  paramsToFilters,
  activeFilterCount,
  defaultOrder,
  formatNumber,
  languageLabel,
  escapeHtml,
  bookFromCatalog,
  typeLabel,
  bookUrl,
  coverHTML,
  normalize,
  debounce,
} from './core.js';

initChrome();
$('[data-year]').textContent = String(new Date().getFullYear());

const panel = $('#filters');
const backdrop = $('[data-filters-backdrop]');
const resultsView = $('[data-results-view]');
const resultsCount = $('[data-results-count]');
const activeHost = $('[data-active-filters]');
const pager = $('[data-pager]');
const loadText = $('[data-load-text]');
const progressBar = $('[data-progress]');
const searchForm = $('[data-search-form]');
const searchInput = $('[data-catalog-input]');
const clearQ = $('[data-clear-q]');
const sortSelect = $('[data-sort]');
const scopeSelect = $('[data-scope]');
const sizeSelect = $('[data-size]');
const filterCountEl = $('[data-filter-count]');
const yearFrom = $('[data-year-from]');
const yearTo = $('[data-year-to]');
const subjectFilterInput = $('[data-subject-filter]');

let filters = paramsToFilters();
let catalog = null;
let manifest = null;
let facets = null;
let indices = [];
let sortTouched = filters.sort !== (filters.q ? 'relevance' : 'title');
let subjectQuery = '';
let subjectOptions = [];

const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);

/* ---------------- Initial state ---------------- */

searchInput.value = filters.q;
clearQ.hidden = !filters.q;
scopeSelect.value = filters.scope;
sizeSelect.value = String(filters.size);
syncSortSelect();
syncViewButtons();
syncYearInputs();

filterCountEl.textContent = String(activeFilterCount(filters));

loadManifest()
  .then((data) => {
    manifest = data;
    const meta = $('[data-head-meta]');
    if (meta) {
      const updated = new Date(data.generated);
      const dateLabel = updated.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      meta.innerHTML = `<span class="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-soft">${formatNumber(data.total)} titles</span>
        <span class="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-soft">${formatNumber(data.texts)} readable texts</span>
        <span class="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-soft">${formatNumber(data.authors)} authors</span>
        <span class="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted">Catalogue updated ${escapeHtml(dateLabel)}</span>`;
    }
    if (loadText) loadText.textContent = `Loading ${formatNumber(data.total)} books…`;
    if (yearFrom) yearFrom.placeholder = String(data.years.min);
    if (yearTo) yearTo.placeholder = String(data.years.max);
    const hint = $('[data-year-hint]');
    if (hint) hint.textContent = `Release dates ${data.years.min}–${data.years.max}.`;
  })
  .catch(() => {
    /* The catalogue itself carries everything needed to filter. */
  });

loadCatalog(({ loaded, total, cached }) => {
  if (progressBar) progressBar.style.width = `${cached ? 100 : pct(loaded, total)}%`;
  if (loadText && !cached && total) loadText.textContent = `Loading the catalogue… ${pct(loaded, total)}%`;
})
  .then((data) => {
    catalog = data;
    buildFilterOptions();
    apply({ resetPage: false });
    resultsView.setAttribute('aria-busy', 'false');
  })
  .catch((err) => {
    resultsView.innerHTML = `<div class="mx-auto max-w-lg rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center">
      <h2 class="text-xl">The catalogue could not be loaded</h2>
      <p class="mx-auto mt-2 max-w-sm text-sm text-muted">GutenReader needs a connection the first time it opens. ${escapeHtml(err.message || '')}</p>
      <button class="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink shadow-sm transition hover:bg-accent-hover" type="button" data-retry>Try again</button>
    </div>`;
    resultsCount.textContent = 'Catalogue unavailable';
    $('[data-retry]')?.addEventListener('click', () => location.reload());
  });

/* ---------------- Filter / sort options ---------------- */

function buildFilterOptions() {
  const langCounts = new Map();
  const typeCounts = new Map();
  const lccCounts = new Map();
  const subjectCounts = new Map();
  const years = [];
  for (const b of catalog.books) {
    langCounts.set(b[3], (langCounts.get(b[3]) || 0) + 1);
    typeCounts.set(b[4], (typeCounts.get(b[4]) || 0) + 1);
    if (b[7]) lccCounts.set(b[7], (lccCounts.get(b[7]) || 0) + 1);
    for (const si of b[6]) subjectCounts.set(si, (subjectCounts.get(si) || 0) + 1);
    if (b[5]) years.push(Math.floor(b[5] / 10000));
  }

  // Types
  const typesHost = $('[data-types]');
  typesHost.innerHTML = catalog.types
    .map(
      (name, i) => `<label class="-mx-2 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-soft transition hover:bg-surface-2 hover:text-ink"><input class="size-4 shrink-0 rounded accent-accent" type="checkbox" value="${escapeHtml(name)}" data-type>
        ${escapeHtml(typeLabel(name))} <span class="ml-auto text-xs tabular-nums text-muted" data-count-type="${i}">${formatNumber(typeCounts.get(i) || 0)}</span></label>`
    )
    .join('');

  // Languages, most books first
  const langsHost = $('[data-languages]');
  const langList = catalog.langs
    .map((code, i) => ({ code, i, count: langCounts.get(i) || 0 }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  langsHost.innerHTML = langList
    .map(
      (l) => `<label class="-mx-2 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-soft transition hover:bg-surface-2 hover:text-ink"><input class="size-4 shrink-0 rounded accent-accent" type="checkbox" value="${escapeHtml(l.code)}" data-lang>
        ${escapeHtml(languageLabel(l.code))} <span class="ml-auto text-xs tabular-nums text-muted" data-count-lang="${l.i}">${formatNumber(l.count)}</span></label>`
    )
    .join('');

  // Subjects: full list available for search, top 40 shown by default
  subjectOptions = [...subjectCounts.entries()]
    .map(([i, count]) => ({ i, name: catalog.subjects[i], lower: normalize(catalog.subjects[i]), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  renderSubjects();

  // Library of Congress classes present in the catalogue
  const lccHost = $('[data-lcc]');
  lccHost.innerHTML = [...lccCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(
      ([letter, count]) =>
        `<label class="-mx-2 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-soft transition hover:bg-surface-2 hover:text-ink"><input class="size-4 shrink-0 rounded accent-accent" type="checkbox" value="${escapeHtml(letter)}" data-lcc>
          ${escapeHtml(catalog.lcc[letter] || letter)} <span class="ml-auto text-xs tabular-nums text-muted" data-count-lcc="${escapeHtml(letter)}">${formatNumber(count)}</span></label>`
    )
    .join('');

  if (years.length) {
    const min = Math.min(...years);
    const max = Math.max(...years);
    if (yearFrom) {
      yearFrom.min = String(min);
      yearFrom.max = String(max);
    }
    if (yearTo) {
      yearTo.min = String(min);
      yearTo.max = String(max);
    }
    const hint = $('[data-year-hint]');
    if (hint) hint.textContent = `Release dates ${min}–${max}.`;
  }

  syncFilterInputs();
  updateFacetCounts();
}

function renderSubjects() {
  const host = $('[data-subjects]');
  if (!host) return;
  let list = subjectOptions;
  const q = normalize(subjectQuery.trim());
  if (q) list = subjectOptions.filter((s) => s.lower.includes(q)).slice(0, 50);
  else list = subjectOptions.slice(0, 40);

  if (!list.length) {
    host.innerHTML = `<p class="py-1 text-xs text-muted">No subject matches “${escapeHtml(subjectQuery.trim())}”.</p>`;
    return;
  }
  host.innerHTML = list
    .map(
      (s) => `<label class="-mx-2 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-soft transition hover:bg-surface-2 hover:text-ink"><input class="size-4 shrink-0 rounded accent-accent" type="checkbox" value="${escapeHtml(s.name)}" data-subject>
        ${escapeHtml(s.name)} <span class="ml-auto shrink-0 text-xs tabular-nums text-muted" data-count-subject="${s.i}">${formatNumber(s.count)}</span></label>`
    )
    .join('');
  syncChecksFor('subject');
  updateFacetCounts();
}

/* ---------------- Actions ---------------- */

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  applySearch(true);
});
const debouncedSearch = debounce(() => applySearch(false), 180);
searchInput.addEventListener('input', () => {
  clearQ.hidden = !searchInput.value;
  debouncedSearch();
});
clearQ.addEventListener('click', () => {
  searchInput.value = '';
  clearQ.hidden = true;
  applySearch(true);
  searchInput.focus();
});

function applySearch(resetPage) {
  const q = searchInput.value.trim();
  if (q === filters.q && !resetPage) return;
  filters.q = q;
  if (!sortTouched) {
    filters.sort = q ? 'relevance' : 'title';
    filters.order = defaultOrder(filters.sort);
    syncSortSelect();
  }
  filters.page = 1;
  apply();
}

sortSelect.addEventListener('change', () => {
  const [sort, order] = sortSelect.value.split(':');
  filters.sort = sort;
  filters.order = order || defaultOrder(sort);
  filters.page = 1;
  sortTouched = true;
  apply();
});

scopeSelect.addEventListener('change', () => {
  filters.scope = scopeSelect.value;
  filters.page = 1;
  apply();
});

sizeSelect.addEventListener('change', () => {
  filters.size = Number(sizeSelect.value);
  filters.page = 1;
  apply();
});

for (const btn of $$('[data-view]')) {
  btn.addEventListener('click', () => {
    filters.view = btn.dataset.view;
    syncViewButtons();
    apply();
  });
}

panel.addEventListener('change', (event) => {
  const input = event.target;
  if (input.matches('input[data-lang]')) toggleArray(filters.langs, input.value, input.checked);
  else if (input.matches('input[data-type]')) toggleArray(filters.types, input.value, input.checked);
  else if (input.matches('input[data-subject]')) toggleArray(filters.subjects, input.value, input.checked);
  else if (input.matches('input[data-lcc]')) toggleArray(filters.lcc, input.value, input.checked);
  else if (input === yearFrom) filters.from = input.value ? Number(input.value) : null;
  else if (input === yearTo) filters.to = input.value ? Number(input.value) : null;
  else return;
  filters.page = 1;
  apply();
});

const debouncedYears = debounce(() => {
  filters.from = yearFrom.value ? Number(yearFrom.value) : null;
  filters.to = yearTo.value ? Number(yearTo.value) : null;
  filters.page = 1;
  apply();
}, 450);
for (const input of [yearFrom, yearTo]) {
  input.addEventListener('input', debouncedYears);
}

subjectFilterInput.addEventListener(
  'input',
  debounce(() => {
    subjectQuery = subjectFilterInput.value;
    renderSubjects();
  }, 140)
);

panel.addEventListener('click', (event) => {
  const reset = event.target.closest('[data-clear]');
  if (!reset) return;
  const kind = reset.dataset.clear;
  if (kind === 'types') filters.types = ['Text'];
  if (kind === 'langs') filters.langs = [];
  if (kind === 'subjects') {
    filters.subjects = [];
    subjectQuery = '';
    subjectFilterInput.value = '';
    renderSubjects();
  }
  if (kind === 'lcc') filters.lcc = [];
  if (kind === 'years') {
    filters.from = null;
    filters.to = null;
    yearFrom.value = '';
    yearTo.value = '';
  }
  filters.page = 1;
  syncFilterInputs();
  apply();
});

$('[data-clear-all]').addEventListener('click', () => clearEverything());

activeHost.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-chip]');
  if (!chip) return;
  const kind = chip.dataset.chip;
  const value = chip.dataset.value || '';
  if (kind === 'lang') filters.langs = filters.langs.filter((v) => v !== value);
  else if (kind === 'type') {
    filters.types = value ? filters.types.filter((v) => v !== value) : ['Text'];
  }
  else if (kind === 'subject') filters.subjects = filters.subjects.filter((v) => v !== value);
  else if (kind === 'lcc') filters.lcc = filters.lcc.filter((v) => v !== value);
  else if (kind === 'author') filters.author = '';
  else if (kind === 'years') {
    filters.from = null;
    filters.to = null;
    yearFrom.value = '';
    yearTo.value = '';
  }
  filters.page = 1;
  syncFilterInputs();
  apply();
});

resultsView.addEventListener('click', (event) => {
  const sortBtn = event.target.closest('[data-table-sort]');
  if (sortBtn) {
    const key = sortBtn.dataset.tableSort;
    if (filters.sort === key) filters.order = filters.order === 'asc' ? 'desc' : 'asc';
    else {
      filters.sort = key;
      filters.order = defaultOrder(key);
    }
    filters.page = 1;
    sortTouched = true;
    syncSortSelect();
    apply();
    return;
  }
  const row = event.target.closest('tr[data-href]');
  if (row && !event.target.closest('a')) location.href = row.dataset.href;
});

pager.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-page]');
  if (!btn) return;
  const page = Number(btn.dataset.page);
  if (!page || page === filters.page) return;
  filters.page = page;
  apply();
  scrollToResults();
});

window.addEventListener('popstate', () => {
  filters = paramsToFilters();
  searchInput.value = filters.q;
  clearQ.hidden = !filters.q;
  subjectQuery = '';
  subjectFilterInput.value = '';
  scopeSelect.value = filters.scope;
  sizeSelect.value = String(filters.size);
  syncSortSelect();
  syncViewButtons();
  syncYearInputs();
  if (catalog) {
    renderSubjects();
    syncFilterInputs();
    apply();
  }
});

/* ---------------- Mobile filter drawer ---------------- */

for (const btn of $$('[data-open-filters]')) {
  btn.addEventListener('click', openFilters);
}
for (const btn of $$('[data-close-filters]')) {
  btn.addEventListener('click', closeFilters);
}
backdrop.addEventListener('click', closeFilters);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && panel.hasAttribute('data-open')) closeFilters();
});
matchMedia('(min-width: 1024px)').addEventListener('change', (event) => {
  if (event.matches) closeFilters();
});

function openFilters() {
  panel.setAttribute('data-open', 'true');
  backdrop.setAttribute('data-open', 'true');
  document.body.classList.add('overflow-hidden');
  panel.querySelector('[data-close-filters]')?.focus();
}

function closeFilters() {
  panel.removeAttribute('data-open');
  backdrop.removeAttribute('data-open');
  document.body.classList.remove('overflow-hidden');
}

/* ---------------- Rendering ---------------- */

function apply({ resetPage = false } = {}) {
  if (!catalog) return;
  if (resetPage) filters.page = 1;

  const result = queryCatalog(catalog, filters);
  facets = result.facets;
  indices = sortIndices(catalog, result.indices, filters.sort, filters.order);

  const total = indices.length;
  const pages = Math.max(1, Math.ceil(total / filters.size));
  if (filters.page > pages) filters.page = pages;

  updateURL();
  updateFacetCounts();
  updateActiveFilters();
  updateResultsCount(total);
  renderResults(total);
  renderPager(total, pages);
  filterCountEl.textContent = String(activeFilterCount(filters));
}

function updateURL() {
  const qs = filtersToParams(filters).toString();
  history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
}

function updateResultsCount(total) {
  if (!total) {
    resultsCount.textContent = 'No books found';
    return;
  }
  const start = (filters.page - 1) * filters.size + 1;
  const end = Math.min(filters.page * filters.size, total);
  resultsCount.innerHTML = `Showing <strong class="font-semibold text-ink">${formatNumber(start)}–${formatNumber(end)}</strong> of <strong class="font-semibold text-ink">${formatNumber(total)}</strong> ${total === 1 ? 'book' : 'books'}${filters.q ? ` for “${escapeHtml(filters.q)}”` : ''}`;
}

function renderResults(total) {
  if (!total) {
    resultsView.innerHTML = `<div class="mx-auto max-w-lg rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center">
      <h2 class="text-xl">No books found</h2>
      <p class="mx-auto mt-2 max-w-sm text-sm text-muted">Try a shorter search or remove a filter. The catalogue has ${formatNumber(catalog.books.length)} titles, so the book is in here somewhere.</p>
      <button class="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink shadow-sm transition hover:bg-accent-hover" type="button" data-reset-all>Clear search &amp; filters</button>
    </div>`;
    $('[data-reset-all]')?.addEventListener('click', clearEverything);
    return;
  }

  const start = (filters.page - 1) * filters.size;
  const slice = indices.slice(start, start + filters.size);
  resultsView.innerHTML = filters.view === 'table' ? tableHTML(slice) : gridHTML(slice);
}

function gridHTML(slice) {
  const cards = slice.map((i) => {
    const book = bookFromCatalog(catalog, catalog.books[i]);
    const year = book.date ? String(Math.floor(book.date / 10000)) : '';
    return `<a class="group block min-w-0" href="${bookUrl(book.id)}">
      ${coverHTML(book.id, book.title, { className: 'group-hover:-translate-y-1 group-hover:shadow-lift' })}
      <div class="pt-3">
        <h3 class="line-clamp-2 text-sm font-semibold leading-snug transition group-hover:text-accent">${escapeHtml(book.title)}</h3>
        <p class="mt-0.5 truncate text-[13px] text-muted">${escapeHtml(book.author)}</p>
        <p class="mt-0.5 flex items-center gap-1.5 text-xs text-muted">${escapeHtml(languageLabel(book.lang))}${year ? `<span class="opacity-50">·</span>${year}` : ''}</p>
      </div>
    </a>`;
  });
  return `<div class="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">${cards.join('')}</div>`;
}

function tableHTML(slice) {
  const sortedColumn = filters.sort;
  const arrow = filters.order === 'desc' ? '▼' : '▲';
  const headCell =
    'sticky top-0 z-[2] whitespace-nowrap border-b border-line bg-surface-2 p-0 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-muted';
  const th = (key, label) => {
    const active = sortedColumn === key;
    const aria = active ? (filters.order === 'desc' ? 'descending' : 'ascending') : 'none';
    return `<th scope="col" class="${headCell}" aria-sort="${aria}"><button class="flex w-full items-center gap-1 px-4 py-3 text-left text-inherit transition hover:text-ink" type="button" data-table-sort="${key}">${label}<span class="text-[10px] ${active ? 'text-accent' : 'opacity-0'}">${active ? arrow : '▲'}</span></button></th>`;
  };
  const rows = slice.map((i) => {
    const b = catalog.books[i];
    const book = bookFromCatalog(catalog, b);
    const year = book.date ? String(Math.floor(book.date / 10000)) : '';
    const subject =
      book.subjects.length > 1
        ? `${escapeHtml(book.subjects[0])} <span class="opacity-60">+${book.subjects.length - 1}</span>`
        : escapeHtml(book.subjects[0] || '—');
    return `<tr class="cursor-pointer transition hover:bg-surface-2" data-href="${bookUrl(book.id)}">
      <td class="min-w-64 max-w-[22rem] border-b border-line px-4 py-3 font-medium text-ink"><a class="block truncate transition hover:text-accent" href="${bookUrl(book.id)}">${escapeHtml(book.title)}</a></td>
      <td class="max-w-56 truncate border-b border-line px-4 py-3 text-ink-soft">${escapeHtml(book.author)}</td>
      <td class="border-b border-line px-4 py-3 text-ink-soft">${escapeHtml(languageLabel(book.lang))}</td>
      <td class="hidden max-w-56 truncate border-b border-line px-4 py-3 text-ink-soft 2xl:table-cell">${subject}</td>
      <td class="whitespace-nowrap border-b border-line px-4 py-3 text-ink-soft">${year || '—'}</td>
      <td class="hidden whitespace-nowrap border-b border-line px-4 py-3 font-mono text-xs text-muted 2xl:table-cell">${book.id}</td>
    </tr>`;
  });
  return `<div class="overflow-x-auto rounded-2xl border border-line bg-surface">
      <table class="w-full min-w-[640px] border-collapse text-sm">
        <thead><tr>${th('title', 'Title')}${th('author', 'Author')}<th scope="col" class="${headCell}"><span class="block px-4 py-3">Language</span></th><th scope="col" class="${headCell} hidden 2xl:table-cell"><span class="block px-4 py-3">Subject</span></th>${th('newest', 'Added')}<th scope="col" class="${headCell} hidden 2xl:table-cell"><button class="flex w-full items-center gap-1 px-4 py-3 text-left text-inherit transition hover:text-ink" type="button" data-table-sort="id">ID<span class="text-[10px] ${sortedColumn === 'id' ? 'text-accent' : 'opacity-0'}">${sortedColumn === 'id' ? arrow : '▲'}</span></button></th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
    <p class="mt-3 text-xs text-muted xl:hidden">Scroll sideways to see every column. Tap a row to open the book.</p>`;
}

function pageNumbers(current, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = new Set([1, pages, current, current - 1, current + 1]);
  if (current <= 3) [2, 3, 4, 5].forEach((p) => out.add(p));
  if (current >= pages - 2) [pages - 1, pages - 2, pages - 3, pages - 4].forEach((p) => out.add(p));
  const sorted = [...out].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const withGaps = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) withGaps.push('gap');
    withGaps.push(sorted[i]);
  }
  return withGaps;
}

function renderPager(total, pages) {
  if (total <= filters.size) {
    pager.hidden = true;
    pager.innerHTML = '';
    return;
  }
  pager.hidden = false;
  const base =
    'inline-grid h-9 min-w-9 place-items-center rounded-lg px-2 text-sm tabular-nums text-ink-soft transition hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink';
  const windowed = pageNumbers(filters.page, pages)
    .map((p) =>
      p === 'gap'
        ? '<span class="inline-grid h-9 min-w-6 place-items-center text-sm text-muted">…</span>'
        : `<button class="${base}" type="button" data-page="${p}"${p === filters.page ? ' aria-current="page"' : ''}>${p}</button>`
    )
    .join('');
  pager.innerHTML = `<button type="button" class="${base} disabled:opacity-35" data-page="${filters.page - 1}"${filters.page === 1 ? ' disabled' : ''} aria-label="Previous page">←<span class="sr-only">Previous</span></button>
    ${windowed}
    <button type="button" class="${base} disabled:opacity-35" data-page="${filters.page + 1}"${filters.page === pages ? ' disabled' : ''} aria-label="Next page"><span class="sr-only">Next</span>→</button>
    <span class="w-full pt-2 text-center text-xs text-muted">Page ${formatNumber(filters.page)} of ${formatNumber(pages)}</span>`;
}

function updateActiveFilters() {
  const chips = [];
  const chip = (label, kind, value = '') =>
    `<button type="button" class="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 py-1 text-xs font-semibold text-accent transition hover:border-accent-hover" data-chip="${kind}" data-value="${escapeHtml(value)}">${label}
      <span class="grid size-4 place-items-center rounded-full transition hover:bg-accent/15" aria-hidden="true"><svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 3 10 10M13 3 3 13"/></svg></span></button>`;

  if (filters.author) chips.push(chip(`Author: ${escapeHtml(filters.author)}`, 'author', filters.author));
  for (const code of filters.langs) {
    chips.push(chip(escapeHtml(languageLabel(code)), 'lang', code));
  }
  if (!(filters.types.length === 1 && filters.types[0] === 'Text')) {
    if (!filters.types.length) chips.push(chip('All types', 'type', ''));
    else for (const type of filters.types) chips.push(chip(escapeHtml(typeLabel(type)), 'type', type));
  }
  for (const subject of filters.subjects) chips.push(chip(escapeHtml(subject), 'subject', subject));
  for (const letter of filters.lcc) {
    chips.push(chip(escapeHtml(catalog.lcc[letter] || letter), 'lcc', letter));
  }
  if (filters.from || filters.to) {
    const label = `${filters.from || 'any'}–${filters.to || 'now'}`;
    chips.push(chip(`Added ${label}`, 'years', ''));
  }
  activeHost.innerHTML = chips.join('');
}

function updateFacetCounts() {
  if (!facets) return;
  for (const el of $$('[data-count-lang]')) {
    const key = Number(el.dataset.countLang);
    el.textContent = formatNumber(facets.langCounts.get(key) || 0);
  }
  for (const el of $$('[data-count-type]')) {
    const key = Number(el.dataset.countType);
    el.textContent = formatNumber(facets.typeCounts.get(key) || 0);
  }
  for (const el of $$('[data-count-lcc]')) {
    el.textContent = formatNumber(facets.lccCounts.get(el.dataset.countLcc) || 0);
  }
  for (const el of $$('[data-count-subject]')) {
    const key = Number(el.dataset.countSubject);
    el.textContent = formatNumber(facets.subjectCounts.get(key) || 0);
  }
}

/* ---------------- Helpers ---------------- */

function toggleArray(list, value, checked) {
  const index = list.indexOf(value);
  if (checked && index === -1) list.push(value);
  if (!checked && index !== -1) list.splice(index, 1);
}

function clearEverything() {
  filters = {
    ...filters,
    q: '',
    scope: 'all',
    langs: [],
    types: ['Text'],
    subjects: [],
    lcc: [],
    from: null,
    to: null,
    author: '',
    page: 1,
  };
  searchInput.value = '';
  clearQ.hidden = true;
  scopeSelect.value = 'all';
  subjectQuery = '';
  subjectFilterInput.value = '';
  yearFrom.value = '';
  yearTo.value = '';
  sortTouched = false;
  filters.sort = 'title';
  filters.order = 'asc';
  syncSortSelect();
  syncYearInputs();
  renderSubjects();
  syncFilterInputs();
  apply();
  scrollToResults();
}

function syncSortSelect() {
  const value = `${filters.sort}:${filters.order}`;
  const option = [...sortSelect.options].find((o) => o.value === value);
  if (option) sortSelect.value = value;
  else if (filters.sort === 'relevance') sortSelect.value = 'relevance:';
  else if (filters.sort === 'newest') sortSelect.value = `newest:${filters.order === 'asc' ? 'asc' : 'desc'}`;
}

function syncViewButtons() {
  for (const btn of $$('[data-view]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.view === filters.view));
  }
}

function syncYearInputs() {
  yearFrom.value = filters.from ? String(filters.from) : '';
  yearTo.value = filters.to ? String(filters.to) : '';
}

function syncFilterInputs() {
  syncChecksFor('lang');
  syncChecksFor('type');
  syncChecksFor('lcc');
  syncChecksFor('subject');
}

function syncChecksFor(kind) {
  const selected =
    kind === 'lang'
      ? filters.langs
      : kind === 'type'
        ? filters.types
        : kind === 'lcc'
          ? filters.lcc
          : filters.subjects;
  for (const input of $$(`input[data-${kind}]`, panel)) {
    input.checked = selected.includes(input.value);
  }
}

function scrollToResults() {
  // Measure from the top of the results column, then leave room for the sticky
  // header and search bar so the first row is not hidden underneath them.
  const results = $('.results');
  const bar = $('.catalog-searchbar');
  const header = $('[data-header]');
  const offset = (bar ? bar.getBoundingClientRect().height : 0) + (header ? header.getBoundingClientRect().height : 0) + 16;
  const top = Math.max(0, results.getBoundingClientRect().top + window.scrollY - offset);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
}
