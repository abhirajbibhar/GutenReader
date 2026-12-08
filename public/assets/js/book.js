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
        `<a class="chip" href="catalog.html?subject=${encodeURIComponent(subject)}">${escapeHtml(subject)}</a>`
    )
    .join('');

  const knownAuthor = Boolean(book.author) && book.author !== 'Unknown';
  const authorHref = `catalog.html?author=${encodeURIComponent(book.author)}`;

  const readLabel = resumePct > 2 ? `Continue reading · ${resumePct}%` : 'Read online';
  const readButton = isText
    ? `<a class="btn btn-primary" href="${readerUrl(book.id)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10.4 5 8.2 4.3 4 4.3v13.4c4.2 0 6.4.7 8 2.2 1.6-1.5 3.8-2.2 8-2.2V4.3c-4.2 0-6.4.7-8 2.2Z"/><path d="M12 6.5v13.4"/></svg>
        ${readLabel}
      </a>`
    : '';

  const ebookLinks = isText
    ? `<a class="btn btn-outline" href="${epubUrl(book.id)}">Download EPUB</a>
       <a class="btn btn-ghost" href="${textUrl(book.id)}">Plain text</a>`
    : '';

  const notice = isText
    ? ''
    : `<div class="notice">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2"/></svg>
        <div>This catalogue entry is <strong>${escapeHtml(typeLabel(book.type))}</strong>, not a text. The online reader works with text editions — use the Project Gutenberg page for this item.</div>
      </div>`;

  view.innerHTML = `<div class="book-hero">
    <div class="book-cover-col">
      ${coverHTML(book.id, book.title, { eager: true })}
    </div>
    <div class="book-info">
      <p class="eyebrow">Project Gutenberg eBook #${book.id}</p>
      <h1>${escapeHtml(book.title)}</h1>
      <p class="book-author">${knownAuthor ? `by <a href="${authorHref}">${escapeHtml(book.author)}</a>` : 'Author unknown'}</p>
      <div class="book-subjects">${subjects || '<span class="muted text-sm">No subjects listed</span>'}</div>
      <div class="book-actions">
        ${readButton}
        ${ebookLinks}
        <a class="btn btn-ghost" href="${gutenbergBook(book.id)}" rel="noopener">Gutenberg page ↗</a>
      </div>
      <p class="book-read-note">${isText ? 'Reads in your browser. Downloads are served by Project Gutenberg.' : 'Details and formats are on Project Gutenberg.'}</p>
      ${notice}
      <dl class="book-meta-grid">
        <div class="book-meta-item"><dt>Added to Gutenberg</dt><dd>${escapeHtml(formatDate(book.date))}</dd></div>
        <div class="book-meta-item"><dt>Language</dt><dd>${escapeHtml(languageLabel(book.lang))}</dd></div>
        <div class="book-meta-item"><dt>Type</dt><dd>${escapeHtml(typeLabel(book.type))}</dd></div>
        <div class="book-meta-item"><dt>Collection</dt><dd>${escapeHtml(LCC_NAMES[book.lcc] || 'Unclassified')}</dd></div>
        <div class="book-meta-item"><dt>Book ID</dt><dd><a href="${gutenbergBook(book.id)}" rel="noopener">#${book.id} ↗</a></dd></div>
        <div class="book-meta-item"><dt>Rights</dt><dd>Public domain in the US</dd></div>
      </dl>
    </div>
  </div>
  <section class="book-section">
    <div class="book-section-head"><h2>About this edition</h2></div>
    <p class="book-description">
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
    return `<a class="book-card" href="${bookUrl(related.id)}">
      ${coverHTML(related.id, related.title)}
      <div class="book-card-body">
        <h3 class="book-card-title">${escapeHtml(related.title)}</h3>
        <p class="book-card-author">${escapeHtml(related.author)}</p>
        ${year ? `<p class="book-card-meta">${year}</p>` : ''}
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
      sections.push(`<div class="book-section-head">
          <h2>More by ${escapeHtml(book.author)}</h2>
          <a class="section-link" href="catalog.html?author=${encodeURIComponent(book.author)}">All ${sameAuthor.length >= 8 ? 'books' : 'titles'} →</a>
        </div>
        <div class="book-grid">${sameAuthor.map(card).join('')}</div>`);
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
        sections.push(`<div class="book-section-head">
            <h2>More from ${escapeHtml(subject)}</h2>
            <a class="section-link" href="catalog.html?subject=${encodeURIComponent(subject)}">Browse the subject →</a>
          </div>
          <div class="book-grid">${picks.map(card).join('')}</div>`);
      }
    }
  }

  if (sections.length) {
    slot.innerHTML = sections.map((section) => `<section class="book-section">${section}</section>`).join('');
    slot.hidden = false;
  }
}

function missing(message) {
  document.title = 'Book not found — GutenReader';
  $('[data-breadcrumb]').innerHTML = `<a href="index.html">Home</a><span class="sep">/</span><a href="catalog.html">Catalogue</a><span class="sep">/</span><span>Not found</span>`;
  view.innerHTML = `<div class="no-results">
    <h2>We couldn't open that book</h2>
    <p>${escapeHtml(message)} It may not be part of the Gutenberg catalogue, or the link may be mistyped.</p>
    <a class="btn btn-primary" href="catalog.html">Browse the catalogue</a>
  </div>`;
  relatedHost.remove();
}

function setMeta(name, content) {
  const tag = document.querySelector(`meta[name="${name}"]`);
  if (tag) tag.content = content;
}
