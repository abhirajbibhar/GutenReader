import {
  $,
  initChrome,
  loadShardBook,
  loadCatalog,
  bookFromCatalog,
  formatDate,
  languageLabel,
  typeLabel,
  LCC_NAMES,
  escapeHtml,
  coverHTML,
  bookUrl,
  readerUrl,
  gutenbergBook,
  epubUrl,
  textUrl,
  normalize,
  storage,
} from './core.js';

initChrome();
$('[data-year]').textContent = String(new Date().getFullYear());

const params = new URLSearchParams(location.search);
const id = Number(params.get('id'));
const view = $('[data-book-view]');
const relatedHost = $('[data-related]');

if (!Number.isInteger(id) || id <= 0) {
  missing('That book link is not valid.');
} else {
  loadShardBook(id).then(renderBook).catch((err) => {
    missing(err?.message || 'This book could not be found in the catalogue.');
  });
}

function renderBook(book) {
  document.title = `${book.title} — GutenReader`;
  setMeta('description', `Read ${book.title} by ${book.author} free online, or download it from Project Gutenberg.`);

  const last = storage.get('gutenreader:last', null);
  const resumePct = last && Number(last.id) === book.id ? Math.round(last.pct || 0) : 0;
  const isText = book.type === 'Text';
  const year = book.date ? String(Math.floor(book.date / 10000)) : '';

  $('[data-breadcrumb]').innerHTML = `<a href="index.html">Home</a><span class="sep">/</span><a href="catalog.html">Catalogue</a><span class="sep">/</span><span>${escapeHtml(book.title)}</span>`;

  const subjects = book.subjects
    .map(
      (subject) =>
        `<a class="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-soft transition hover:border-accent/40 hover:text-accent" href="catalog.html?subject=${encodeURIComponent(subject)}">${escapeHtml(subject)}</a>`
    )
    .join('');

  const knownAuthor = Boolean(book.author) && book.author !== 'Unknown';
  const authorHref = `catalog.html?author=${encodeURIComponent(book.author)}`;

  const readLabel = resumePct > 2 ? `Continue reading · ${resumePct}%` : 'Read online';
  const readButton = isText
    ? `<a class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-ink shadow-sm transition hover:bg-accent-hover active:scale-[0.98]" href="${readerUrl(book.id)}">
        <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10.4 5 8.2 4.3 4 4.3v13.4c4.2 0 6.4.7 8 2.2 1.6-1.5 3.8-2.2 8-2.2V4.3c-4.2 0-6.4.7-8 2.2Z"/><path d="M12 6.5v13.4"/></svg>
        ${readLabel}
      </a>`
    : '';

  const ebookLinks = isText
    ? `<a class="inline-flex h-11 items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-medium text-ink transition hover:border-ink-soft" href="${epubUrl(book.id)}">Download EPUB</a>
       <a class="inline-flex h-11 items-center justify-center rounded-xl px-3 text-sm font-medium text-ink-soft transition hover:bg-surface-2 hover:text-ink" href="${textUrl(book.id)}">Plain text</a>`
    : '';

  const notice = isText
    ? ''
    : `<div class="mt-5 flex gap-3 rounded-2xl border border-line bg-surface p-4 text-sm text-ink-soft">
        <svg class="mt-0.5 size-5 shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2"/></svg>
        <div>This catalogue entry is <strong>${escapeHtml(typeLabel(book.type))}</strong>, not a text. The online reader works with text editions — use the Project Gutenberg page for this item.</div>
      </div>`;

  view.innerHTML = `<div class="grid grid-cols-[minmax(0,6.75rem)_minmax(0,1fr)] gap-x-5 gap-y-7 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-x-8 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:gap-x-12">
    <div class="col-start-1 row-start-1 w-full self-start sm:row-span-2">
      ${coverHTML(book.id, book.title, { eager: true, className: 'shadow-lift' })}
    </div>
    <div class="col-start-2 row-start-1 min-w-0 self-center sm:self-start">
      <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-accent sm:text-[11px]">Project Gutenberg eBook #${book.id}</p>
      <h1 class="mt-2 text-[clamp(1.5rem,4.4vw,3.1rem)] font-semibold leading-[1.1] tracking-[-0.03em] text-balance">${escapeHtml(book.title)}</h1>
      <p class="mt-2 text-[15px] text-ink-soft sm:text-base">${knownAuthor ? `by <a class="text-accent underline decoration-1 underline-offset-4" href="${authorHref}">${escapeHtml(book.author)}</a>` : 'Author unknown'}</p>
    </div>
    <div class="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-2">
      <div class="flex flex-wrap gap-2">${subjects || '<span class="text-[13px] text-muted">No subjects listed</span>'}</div>
      <div class="mt-5 flex flex-wrap gap-2.5">
        ${readButton}
        ${ebookLinks}
        <a class="inline-flex h-11 items-center justify-center rounded-xl px-3 text-sm font-medium text-ink-soft transition hover:bg-surface-2 hover:text-ink" href="${gutenbergBook(book.id)}" rel="noopener">Gutenberg page ↗</a>
      </div>
      <p class="mt-3 text-[13px] text-muted">${isText ? 'Reads in your browser. Downloads are served by Project Gutenberg.' : 'Details and formats are on Project Gutenberg.'}</p>
      ${notice}
      <dl class="mt-6 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Added to Gutenberg</dt><dd class="mt-1 text-sm text-ink-soft">${escapeHtml(formatDate(book.date))}</dd></div>
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Language</dt><dd class="mt-1 text-sm text-ink-soft">${escapeHtml(languageLabel(book.lang))}</dd></div>
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Type</dt><dd class="mt-1 text-sm text-ink-soft">${escapeHtml(typeLabel(book.type))}</dd></div>
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Collection</dt><dd class="mt-1 text-sm text-ink-soft">${escapeHtml(LCC_NAMES[book.lcc] || 'Unclassified')}</dd></div>
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Book ID</dt><dd class="mt-1 text-sm text-ink-soft"><a class="text-accent underline decoration-1 underline-offset-2" href="${gutenbergBook(book.id)}" rel="noopener">#${book.id} ↗</a></dd></div>
        <div class="bg-surface px-4 py-3"><dt class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Rights</dt><dd class="mt-1 text-sm text-ink-soft">Public domain in the US</dd></div>
      </dl>
    </div>
  </div>
  <section class="mt-14 sm:mt-16">
    <div class="mb-4"><h2 class="text-2xl">About this edition</h2></div>
    <p class="max-w-[74ch] text-base leading-7 text-ink-soft">
      ${escapeHtml(book.title)}${book.author && book.author !== 'Unknown' ? ` by ${escapeHtml(book.author)}` : ''} is part of the
      Project Gutenberg library${year ? `, first released there on ${escapeHtml(formatDate(book.date))}` : ''}.
      GutenReader displays the text published by Project Gutenberg and keeps your reading position on this device only.
      ${isText ? 'You can read it here, or download the EPUB or plain-text edition to keep.' : ''}
    </p>
  </section>
  <div data-related-slot hidden></div>`;

  loadRelated(book);
}

async function loadRelated(book) {
  const slot = view.querySelector('[data-related-slot]');
  if (!slot) return;
  // Related shelves are a bonus: skip the full catalogue download on
  // metered or slow connections and let readers reach it from the header.
  if (navigator.connection?.saveData) return;

  let catalog;
  try {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    catalog = await loadCatalog();
  } catch {
    return;
  }

  const sections = [];
  const card = (b) => {
    const related = bookFromCatalog(catalog, b);
    const year = related.date ? String(Math.floor(related.date / 10000)) : '';
    return `<a class="group block min-w-0" href="${bookUrl(related.id)}">
      ${coverHTML(related.id, related.title, { className: 'group-hover:-translate-y-1 group-hover:shadow-lift' })}
      <div class="pt-3">
        <h3 class="line-clamp-2 text-sm font-semibold leading-snug transition group-hover:text-accent">${escapeHtml(related.title)}</h3>
        <p class="mt-0.5 truncate text-[13px] text-muted">${escapeHtml(related.author)}</p>
        <p class="mt-0.5 flex items-center gap-1.5 text-xs text-muted">${escapeHtml(languageLabel(related.lang))}${year ? `<span class="opacity-50">·</span>${year}` : ''}</p>
      </div>
    </a>`;
  };

  const authorIdx =
    book.author && book.author !== 'Unknown' ? catalog.authorIndexByName.get(normalize(book.author)) : undefined;

  if (authorIdx !== undefined) {
    const sameAuthor = catalog.books
      .filter((b) => b[2] === authorIdx && b[0] !== book.id && catalog.types[b[4]] === 'Text')
      .sort((a, b) => catalog.titleSort[catalog.byId.get(a[0])].localeCompare(catalog.titleSort[catalog.byId.get(b[0])]))
      .slice(0, 8);
    if (sameAuthor.length) {
      sections.push(`<div class="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 class="text-2xl">More by ${escapeHtml(book.author)}</h2>
          <a class="text-sm font-semibold text-accent transition hover:underline" href="catalog.html?author=${encodeURIComponent(book.author)}">All ${sameAuthor.length >= 8 ? 'books' : 'titles'} →</a>
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">${sameAuthor.map(card).join('')}</div>`);
    }
  }

  if (book.subjects.length) {
    const subject = book.subjects[0];
    const subjectIdx = catalog.subjects.indexOf(subject);
    if (subjectIdx !== -1) {
      const similar = [];
      for (const b of catalog.books) {
        if (b[0] === book.id || b[2] === authorIdx || catalog.types[b[4]] !== 'Text') continue;
        if (b[6].includes(subjectIdx)) similar.push(b);
        if (similar.length > 60) break;
      }
      const picks = similar.slice(0, 8);
      if (picks.length) {
        sections.push(`<div class="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 class="text-2xl">More from ${escapeHtml(subject)}</h2>
            <a class="text-sm font-semibold text-accent transition hover:underline" href="catalog.html?subject=${encodeURIComponent(subject)}">Browse the subject →</a>
          </div>
          <div class="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">${picks.map(card).join('')}</div>`);
      }
    }
  }

  if (sections.length) {
    slot.innerHTML = sections.map((section) => `<section class="mt-14 sm:mt-16">${section}</section>`).join('');
    slot.hidden = false;
  }
}

function missing(message) {
  document.title = 'Book not found — GutenReader';
  $('[data-breadcrumb]').innerHTML = `<a href="index.html">Home</a><span class="sep">/</span><a href="catalog.html">Catalogue</a><span class="sep">/</span><span>Not found</span>`;
  view.innerHTML = `<div class="mx-auto max-w-lg rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center">
    <h2 class="text-2xl">We couldn't open that book</h2>
    <p class="mx-auto mt-2 max-w-sm text-sm text-muted">${escapeHtml(message)} It may not be part of the Gutenberg catalogue, or the link may be mistyped.</p>
    <a class="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-accent px-5 text-sm font-semibold text-accent-ink shadow-sm transition hover:bg-accent-hover" href="catalog.html">Browse the catalogue</a>
  </div>`;
  relatedHost.remove();
}

function setMeta(name, content) {
  const tag = document.querySelector(`meta[name="${name}"]`);
  if (tag) tag.content = content;
}
