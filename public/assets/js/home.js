import {
  $,
  initChrome,
  loadManifest,
  formatNumber,
  languageLabel,
  bookUrl,
  coverHTML,
  escapeHtml,
  loadCatalog,
  suggest,
  toast,
} from './core.js';

initChrome();
$('[data-year]').textContent = String(new Date().getFullYear());

// The manifest only feeds the stats and shelves. Search, "Surprise me" and the
// continue card must not wait for it, so it loads in the background.
loadManifest()
  .then((manifest) => {
    document.querySelectorAll('[data-stat="total"]').forEach((el) => {
      el.textContent = formatNumber(manifest.total);
    });
    const authors = document.querySelector('[data-stat="authors"]');
    if (authors) authors.textContent = formatNumber(manifest.authors);
    const languages = document.querySelector('[data-stat="languages"]');
    if (languages) languages.textContent = formatNumber(manifest.languages.length);

    renderNewest(manifest);
    renderLanguages(manifest);
    renderSubjects(manifest);
  })
  .catch(() => {
    /* The page still works: sections keep their placeholders. */
    $('[data-newest]')?.removeAttribute('aria-busy');
  });

function renderNewest(data) {
  const grid = $('[data-newest]');
  if (!grid) return;
  grid.removeAttribute('aria-busy');
  grid.innerHTML = data.newest
    .map(
      (b) => `<a class="group block w-[7.75rem] shrink-0 snap-start sm:w-[8.5rem] md:w-auto" href="${bookUrl(b[0])}">
        ${coverHTML(b[0], b[1], { className: 'group-hover:-translate-y-1 group-hover:shadow-lift' })}
        <div class="pt-3">
          <h3 class="line-clamp-2 text-sm font-semibold leading-snug transition group-hover:text-accent">${escapeHtml(b[1])}</h3>
          <p class="mt-0.5 truncate text-[13px] text-muted">${escapeHtml(b[2])}</p>
          <p class="mt-0.5 flex items-center gap-1.5 text-xs text-muted">${escapeHtml(languageLabel(b[3]))}<span class="opacity-50">·</span>${b[5] ? b[5].toString().slice(0, 4) : 'Gutenberg'}</p>
        </div>
      </a>`
    )
    .join('');
}

function renderLanguages(data) {
  const host = $('[data-languages]');
  if (!host) return;
  host.innerHTML = data.languages
    .slice(0, 10)
    .map(
      (l) =>
        `<a class="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink-soft transition hover:border-accent/40 hover:text-accent" href="catalog.html?lang=${encodeURIComponent(l.code)}">${escapeHtml(languageLabel(l.code))} <span class="text-[11px] tabular-nums text-muted">${formatNumber(l.count)}</span></a>`
    )
    .join('');
}

function renderSubjects(data) {
  const host = $('[data-subjects]');
  if (!host) return;
  host.innerHTML = data.topSubjects
    .slice(0, 12)
    .map(
      (s) =>
        `<a class="group flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 text-sm transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card" href="catalog.html?subject=${encodeURIComponent(s.name)}">
          <span class="truncate">${escapeHtml(s.name)}</span>
          <span class="flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted">${formatNumber(s.count)}
            <svg class="size-3.5 -translate-x-1 text-accent opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </span>
        </a>`
    )
    .join('');
}

/* ---------------- Continue reading ---------------- */

function renderContinue() {
  const section = $('[data-continue]');
  const slot = $('[data-continue-slot]');
  if (!section || !slot) return;
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem('gutenreader:last') || 'null');
  } catch {
    /* ignore */
  }
  if (!last || !last.id) return;
  const pct = Math.min(100, Math.max(0, Math.round(last.pct || 0)));
  const action = pct >= 98 ? 'Read again' : 'Continue';
  slot.innerHTML = `<a class="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float" href="read.html?id=${encodeURIComponent(last.id)}">
    ${coverHTML(last.id, last.title || 'Continue reading', { className: 'continue-cover' })}
    <div class="min-w-0 flex-1">
      <h3 class="truncate font-serif text-lg">${escapeHtml(last.title || `Book ${last.id}`)}</h3>
      <p class="text-[13px] text-muted">${escapeHtml(last.author || 'Continue reading')}${pct >= 98 ? ' · finished' : ` · ${pct}% read`}</p>
      <div class="mt-2 h-1 overflow-hidden rounded-full bg-surface-2"><span class="block h-full rounded-full bg-accent" style="width:${pct}%"></span></div>
    </div>
    <span class="inline-flex h-9 shrink-0 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-[13px] font-medium text-ink">${action}</span>
  </a>`;
  section.hidden = false;
}
renderContinue();

/* ---------------- Hero search with lazy catalogue + suggestions ---------------- */

const form = $('[data-hero-search]');
const input = $('[data-suggest-input]');
const box = $('[data-suggestions]');
const BASE_PLACEHOLDER = 'Search titles, authors or subjects…';
let catalog = null;
let loadingCatalog = false;
let items = [];
let active = -1;
let lastQuery = '';

if (form && input) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = input.value.trim();
    if (active >= 0 && items[active]) {
      location.href = bookUrl(items[active].id);
      return;
    }
    location.href = q ? `catalog.html?q=${encodeURIComponent(q)}` : 'catalog.html';
  });

  const ensureCatalog = async () => {
    if (catalog || loadingCatalog) return catalog;
    loadingCatalog = true;
    try {
      catalog = await loadCatalog();
      if (lastQuery.length >= 2) update(lastQuery);
    } catch {
      setBox('The catalogue could not be loaded. Check your connection and try again.');
    } finally {
      loadingCatalog = false;
    }
    return catalog;
  };

  const update = (query) => {
    lastQuery = query;
    if (!catalog) {
      setBox(loadingCatalog ? 'Loading the catalogue…' : 'Searching 80,000 books…');
      ensureCatalog();
      return;
    }
    const results = suggest(catalog, query, 7);
    if (!results.length) {
      box.hidden = false;
      box.innerHTML = `<div class="suggestion-empty px-3 py-4 text-sm text-muted">No books match “${escapeHtml(query)}”. Try a shorter search.</div>`;
      return;
    }
    items = results;
    active = -1;
    box.hidden = false;
    box.innerHTML =
      results
        .map(
          (b, i) => `<a class="grid grid-cols-[2.25rem_1fr_auto] items-center gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-surface-2 aria-selected:bg-surface-2" role="option" aria-selected="false" data-index="${i}" href="${bookUrl(b.id)}">
            ${coverHTML(b.id, b.title, { className: 'suggestion-cover' })}
            <span class="min-w-0">
              <span class="block truncate font-medium text-ink">${escapeHtml(b.title)}</span>
              <span class="block truncate text-[13px] text-muted">${escapeHtml(b.author)}</span>
            </span>
            <span class="text-xs text-muted">${escapeHtml(languageLabel(b.lang))}</span>
          </a>`
        )
        .join('') +
      `<a class="mt-1 flex items-center justify-between gap-3 border-t border-line px-3 py-3 text-[13px] font-semibold text-accent" href="catalog.html?q=${encodeURIComponent(query)}">See all results for “${escapeHtml(query)}” <span>→</span></a>`;
  };

  const setBox = (message) => {
    items = [];
    active = -1;
    box.hidden = false;
    box.innerHTML = `<div class="px-3 py-4 text-sm text-muted">${escapeHtml(message)}</div>`;
  };

  const close = () => {
    box.hidden = true;
    active = -1;
    items = [];
  };

  input.addEventListener('focus', () => {
    if (input.value.trim().length >= 2) update(input.value.trim());
  });

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      close();
      return;
    }
    timer = setTimeout(() => update(q), 160);
  });

  input.addEventListener('keydown', (event) => {
    if (box.hidden) return;
    const options = [...box.querySelectorAll('.suggestion, [role="option"]')];
    if (!options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      active = event.key === 'ArrowDown' ? Math.min(options.length - 1, active + 1) : Math.max(0, active - 1);
      options.forEach((el, i) => el.setAttribute('aria-selected', i === active ? 'true' : 'false'));
      options[active]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Escape') {
      close();
    }
  });

  document.addEventListener('click', (event) => {
    if (!form.contains(event.target)) close();
  });

}

/* ---------------- Surprise me ---------------- */

for (const btn of document.querySelectorAll('[data-surprise]')) {
  btn.addEventListener('click', async () => {
    if (loadingCatalog) return;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Choosing…';
    try {
      const data = catalog || (catalog = await loadCatalog());
      const texts = data.books.filter((b) => data.types[b[4]] === 'Text');
      const pick = texts[Math.floor(Math.random() * texts.length)];
      location.href = bookUrl(pick[0]);
    } catch {
      toast('Could not reach the catalogue. Please try again.');
      btn.disabled = false;
      btn.textContent = label;
    }
  });
}
