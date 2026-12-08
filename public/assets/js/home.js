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
      (b) => `<a class="book-card" href="${bookUrl(b[0])}">
        ${coverHTML(b[0], b[1])}
        <div class="book-card-body">
          <h3 class="book-card-title">${escapeHtml(b[1])}</h3>
          <p class="book-card-author">${escapeHtml(b[2])}</p>
          <p class="book-card-meta">${escapeHtml(languageLabel(b[3]))}<span class="dot">·</span>${b[5] ? b[5].toString().slice(0, 4) : 'Gutenberg'}</p>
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
        `<a class="chip" href="catalog.html?lang=${encodeURIComponent(l.code)}">${escapeHtml(languageLabel(l.code))} <span class="chip-count">${formatNumber(l.count)}</span></a>`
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
        `<a class="subject-tile" href="catalog.html?subject=${encodeURIComponent(s.name)}">
          <span>${escapeHtml(s.name)}</span>
          <span class="count">${formatNumber(s.count)}</span>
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
  slot.innerHTML = `<a class="continue-card" href="read.html?id=${encodeURIComponent(last.id)}">
    ${coverHTML(last.id, last.title || 'Continue reading', { className: 'continue-cover' })}
    <div class="continue-body">
      <h3>${escapeHtml(last.title || `Book ${last.id}`)}</h3>
      <p>${escapeHtml(last.author || 'Continue reading')}${pct >= 98 ? ' · finished' : ` · ${pct}% read`}</p>
      <div class="progress-mini"><span style="width:${pct}%"></span></div>
    </div>
    <span class="btn btn-outline btn-sm">${action}</span>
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
      box.innerHTML = `<div class="suggestion-empty">No books match “${escapeHtml(query)}”. Try a shorter search.</div>`;
      return;
    }
    items = results;
    active = -1;
    box.hidden = false;
    box.innerHTML =
      results
        .map(
          (b, i) => `<a class="suggestion" role="option" aria-selected="false" data-index="${i}" href="${bookUrl(b.id)}">
            ${coverHTML(b.id, b.title, { className: 'suggestion-cover' })}
            <span class="suggestion-text">
              <span class="suggestion-title">${escapeHtml(b.title)}</span>
              <span class="suggestion-author">${escapeHtml(b.author)}</span>
            </span>
            <span class="suggestion-kind">${escapeHtml(languageLabel(b.lang))}</span>
          </a>`
        )
        .join('') +
      `<a class="suggestion-all" href="catalog.html?q=${encodeURIComponent(query)}">See all results for “${escapeHtml(query)}” <span>→</span></a>`;
  };

  const setBox = (message) => {
    items = [];
    active = -1;
    box.hidden = false;
    box.innerHTML = `<div class="suggestion-empty">${escapeHtml(message)}</div>`;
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
    const options = [...box.querySelectorAll('.suggestion')];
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
