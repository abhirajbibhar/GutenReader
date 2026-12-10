import {
  $,
  $$,
  initChrome,
  loadShardBook,
  storage,
  toast,
  escapeHtml,
  bookUrl,
  gutenbergBook,
  GUTENBERG,
} from './core.js';
import { initReaderTools } from './reader-tools.js';

initChrome();

const params = new URLSearchParams(location.search);
const id = Number(params.get('id'));
const forceText = params.get('format') === 'txt';

const frame = $('[data-frame]');
const loading = $('[data-loading]');
const loadingText = $('[data-loading-text]');
const toc = $('[data-toc]');
const tocList = $('[data-toc-list]');
const tocBackdrop = $('[data-toc-backdrop]');
const tocToggle = $('[data-toc-toggle]');
const settingsPanel = $('[data-settings]');
const settingsBackdrop = $('[data-settings-backdrop]');
const settingsToggle = $('[data-settings-toggle]');
const progressBar = $('[data-progress-bar]');
const pctLabel = $('[data-pct]');
const titleEl = $('[data-reader-title]');
const authorEl = $('[data-reader-author]');

const SETTINGS_KEY = 'gutenreader:reader-settings';
const POSITION_KEY = `gutenreader:pos:${id}`;
const BOOK_URL = bookUrl(id);
document.querySelector('[data-back]').href = BOOK_URL;

const PAPERS = {
  light: { bg: '#fbfcfa', fg: '#202b28', accent: '#3f6f63' },
  sepia: { bg: '#f6ecd8', fg: '#3a3024', accent: '#3f6f63' },
  dark: { bg: '#111614', fg: '#e5eae6', accent: '#8cbfae' },
};
const FONTS = {
  serif:
    '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, "Times New Roman", serif',
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
};
const WIDTHS = { narrow: '580px', normal: '700px', wide: '860px' };

const DEFAULT_SETTINGS = {
  paper: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'sepia',
  font: 'serif',
  size: 19,
  leading: 1.65,
  width: 'normal',
  cite: true,
};

let settings = { ...DEFAULT_SETTINGS, ...(storage.get(SETTINGS_KEY, {}) || {}) };
if (!PAPERS[settings.paper]) settings.paper = DEFAULT_SETTINGS.paper;
if (!FONTS[settings.font]) settings.font = 'serif';
if (!WIDTHS[settings.width]) settings.width = 'normal';
settings.cite = settings.cite !== false;
settings.size = Math.min(30, Math.max(15, Number(settings.size) || 19));
settings.leading = Math.min(2.1, Math.max(1.3, Number(settings.leading) || 1.65));

let frameDoc = null;
let headings = [];
let activeHeading = '';
let bookMeta = { title: `Project Gutenberg #${id}`, author: '', lang: 'en' };
let saveTimer = null;
let rafPending = false;
let tocOpen = !matchMedia('(max-width: 1024px)').matches;
let tocAvailable = false;
let loadingNote = null;
let bookFormat = 'html';

const tools = initReaderTools({
  id,
  frame,
  getMeta: () => bookMeta,
  getFormat: () => bookFormat,
  getSettings: () => settings,
  onDictionaryOpen: () => closeSettings(),
});

applyChromeSettings();
syncSettingsUI();

if (!Number.isInteger(id) || id <= 0) {
  showError('This reading link is not valid.');
} else {
  document.title = `Reading — GutenReader`;
  openBook();
}

async function openBook() {
  loadingNote = setTimeout(() => {
    if (loadingText) loadingText.textContent = 'Still fetching — some books are large.';
  }, 9000);

  const bookPromise = loadShardBook(id).catch(() => null);

  try {
    const res = await fetch(`/api/book/${id}${forceText ? '?format=txt' : ''}`, {
      headers: { Accept: 'text/plain' },
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).trim();
      throw new Error(detail || `The text could not be fetched (HTTP ${res.status}).`);
    }
    const format = res.headers.get('x-gr-format') === 'txt' ? 'txt' : 'html';
    const raw = await res.text();
    const book = await bookPromise;
    if (book) {
      bookMeta = {
        title: book.title,
        author: book.author && book.author !== 'Unknown' ? book.author : '',
        lang: book.lang || 'en',
      };
    }
    mount(raw, format);
  } catch (err) {
    clearTimeout(loadingNote);
    showError(err?.message || 'The text could not be fetched.');
    // Keep whatever metadata we do have in the header.
    const book = await bookPromise;
    if (book) {
      bookMeta = { title: book.title, author: book.author, lang: book.lang };
      paintHeader();
    }
  }
}

function mount(raw, format) {
  bookFormat = format;
  let bodyHTML = '';
  let bookCss = '';
  let fallbackTitle = '';

  if (format === 'txt') {
    const parsed = plainTextToHTML(raw);
    bodyHTML = parsed.html;
    fallbackTitle = parsed.title;
  } else {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    fallbackTitle = cleanTitle(doc.title);
    bookCss = [...doc.querySelectorAll('style')]
      .map((style) => style.textContent || '')
      .join('\n');
    // Relative url() references in the book's own CSS would otherwise resolve
    // against the blob URL and fail.
    bookCss = bookCss.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote, target) => {
      const value = target.trim();
      if (!value || /^(data:|https?:|blob:|#)/i.test(value)) return match;
      try {
        return `url("${new URL(value, `${GUTENBERG}/cache/epub/${id}/`).href}")`;
      } catch {
        return match;
      }
    });
    doc
      .querySelectorAll('script,noscript,iframe,frame,object,embed,form,input,button,select,textarea,link,base,meta')
      .forEach((el) => el.remove());
    doc
      .querySelectorAll('#pg-header,#pg-footer,header.pgheader,footer.pgheader,.pg-boilerplate')
      .forEach((el) => el.remove());
    doc.querySelectorAll('style').forEach((el) => el.remove());
    sanitize(doc.body);
    bodyHTML = doc.body.innerHTML;
  }

  if (!bookMeta.title || bookMeta.title.startsWith('Project Gutenberg #')) {
    if (fallbackTitle) {
      bookMeta = { ...bookMeta, title: fallbackTitle };
      document.title = `${fallbackTitle} — GutenReader`;
    }
  }
  paintHeader();

  const docString = `<!DOCTYPE html>
<html lang="${escapeHtml(bookMeta.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(bookMeta.title)}</title>
<style>${bookCss.replace(/<\/style/gi, '<\\/style')}</style>
<style>${READER_CSS}</style>
</head>
<body>
${bodyHTML}
<div class="gr-attribution"><p>Text from <a href="${gutenbergBook(id)}" target="_blank" rel="noopener noreferrer">Project Gutenberg eBook #${id}</a>. Public domain in the United States.</p></div>
</body>
</html>`;

  const blob = new Blob([docString], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  frame.addEventListener(
    'load',
    () => {
      URL.revokeObjectURL(url);
      onFrameReady();
    },
    { once: true }
  );
  frame.src = url;
}

function onFrameReady() {
  try {
    frameDoc = frame.contentDocument;
  } catch {
    frameDoc = null;
  }
  if (!frameDoc || !frameDoc.body) {
    showError('Your browser blocked the book frame. Try opening the book in a new tab.');
    return;
  }

  clearTimeout(loadingNote);
  applyPaper();
  buildToc();
  applyTocState();
  tools.attach(frameDoc);
  loading.hidden = true;

  const win = frame.contentWindow;
  win.addEventListener('scroll', onScroll, { passive: true });
  frameDoc.addEventListener('keydown', onFrameKeydown);
  window.addEventListener('resize', onScroll, { passive: true });

  const sharedPara = params.get('para');
  const sharedSnippet = params.get('s');
  if (sharedPara !== null || sharedSnippet) {
    // A link to a copied passage: jump straight to it.
    tools.locate({ para: sharedPara === null ? -1 : Number(sharedPara), snippet: sharedSnippet || '' });
  } else if (location.hash) {
    const target = decodeHeadingHash(location.hash);
    if (target) {
      const el = frameDoc.getElementById(target);
      if (el) el.scrollIntoView();
    }
  } else {
    restorePosition();
  }

  requestAnimationFrame(updateProgress);
}

function paintHeader() {
  titleEl.textContent = bookMeta.title || `Project Gutenberg #${id}`;
  authorEl.textContent = bookMeta.author || 'Project Gutenberg';
  if (bookMeta.title) document.title = `${bookMeta.title} — GutenReader`;
}

/* ---------------- TOC ---------------- */

function buildToc() {
  headings = [...frameDoc.querySelectorAll('h1, h2, h3')].filter(
    (h) => h.textContent.trim().length > 0 && !h.closest('.gr-attribution')
  );

  if (headings.length < 2) {
    tocAvailable = false;
    tocToggle.hidden = true;
    toc.hidden = true;
    return;
  }
  tocAvailable = true;
  tocToggle.hidden = false;

  headings.forEach((heading, index) => {
    if (!heading.id || frameDoc.querySelectorAll(`#${cssEscape(heading.id)}`).length > 1) {
      heading.id = `gr-section-${index}`;
    }
  });

    tocList.innerHTML = headings
    .map((heading) => {
      const level = Number(heading.tagName.slice(1));
      const label = heading.textContent.replace(/\s+/g, ' ').trim();
      return `<a class="toc-link lvl-${level}" href="#${escapeHtml(heading.id)}" data-target="${escapeHtml(heading.id)}">${escapeHtml(label)}</a>`;
    })
    .join('');
}

tocList.addEventListener('click', (event) => {
  const link = event.target.closest('[data-target]');
  if (!link) return;
  event.preventDefault();
  const target = frameDoc?.getElementById(link.dataset.target);
  if (!target) return;
  target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  activeHeading = target.id;
  markActiveToc();
  if (matchMedia('(max-width: 1024px)').matches) {
    tocOpen = false;
    applyTocState();
  }
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}#${encodeURIComponent(target.id)}`);
  } catch {
    /* hash is a nicety */
  }
});

function markActiveToc() {
  for (const link of $$('[data-target]', tocList)) {
    link.toggleAttribute('data-active', link.dataset.target === activeHeading);
  }
}

function updateActiveToc() {
  if (!headings.length) return;
  let current = headings[0];
  for (const heading of headings) {
    if (heading.getBoundingClientRect().top <= 140) current = heading;
    else break;
  }
  if (current.id !== activeHeading) {
    activeHeading = current.id;
    markActiveToc();
  }
}

tocToggle.addEventListener('click', () => {
  tocOpen = !tocOpen;
  applyTocState();
});

tocBackdrop.addEventListener('click', () => {
  tocOpen = false;
  applyTocState();
});

function applyTocState() {
  const mobile = matchMedia('(max-width: 1024px)').matches;
  if (!tocAvailable) {
    toc.hidden = true;
    tocBackdrop.removeAttribute('data-open');
    tocToggle.setAttribute('aria-expanded', 'false');
    return;
  }
  if (mobile) {
    toc.hidden = false;
    if (tocOpen) toc.setAttribute('data-open', 'true');
    else toc.removeAttribute('data-open');
    if (tocOpen) tocBackdrop.setAttribute('data-open', 'true');
    else tocBackdrop.removeAttribute('data-open');
  } else {
    toc.removeAttribute('data-open');
    tocBackdrop.removeAttribute('data-open');
    toc.hidden = !tocOpen;
  }
  tocToggle.setAttribute('aria-expanded', String(tocOpen));
}

matchMedia('(max-width: 1024px)').addEventListener('change', (event) => {
  tocOpen = !event.matches;
  applyTocState();
});

/* ---------------- Progress & position ---------------- */

function onScroll() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    updateProgress();
  });
}

function updateProgress() {
  if (!frameDoc) return;
  const win = frame.contentWindow;
  const height = Math.max(frameDoc.body.scrollHeight, frameDoc.documentElement.scrollHeight);
  const max = Math.max(0, height - win.innerHeight);
  const ratio = max > 0 ? Math.min(1, Math.max(0, win.scrollY / max)) : 1;
  const pct = Math.round(ratio * 100);
  progressBar.style.width = `${pct}%`;
  pctLabel.textContent = `${pct}%`;
  updateActiveToc();
  scheduleSave(ratio, pct);
}

function scheduleSave(ratio, pct) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    storage.set(POSITION_KEY, { ratio, at: Date.now() });
    storage.set('gutenreader:last', {
      id,
      title: bookMeta.title,
      author: bookMeta.author,
      pct,
      at: Date.now(),
    });
  }, 650);
}

function restorePosition() {
  const saved = storage.get(POSITION_KEY, null);
  if (!saved || typeof saved.ratio !== 'number' || saved.ratio <= 0.01 || saved.ratio >= 0.99) return;
  const win = frame.contentWindow;
  const height = Math.max(frameDoc.body.scrollHeight, frameDoc.documentElement.scrollHeight);
  const max = Math.max(0, height - win.innerHeight);
  win.scrollTo(0, Math.round(saved.ratio * max));
  toast('Picked up where you left off.', 'Start over', () => {
    win.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function decodeHeadingHash(hash) {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return '';
  }
}

/* ---------------- Keyboard ---------------- */

function onFrameKeydown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const win = frame.contentWindow;
  if (event.key === 'Escape') {
    closePanels();
  } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
    event.preventDefault();
    win.scrollBy({ top: Math.round(win.innerHeight * 0.85), behavior: 'smooth' });
  } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    win.scrollBy({ top: -Math.round(win.innerHeight * 0.85), behavior: 'smooth' });
  } else if (event.key === 'Home') {
    event.preventDefault();
    win.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (event.key === 'End') {
    event.preventDefault();
    win.scrollTo({ top: frameDoc.documentElement.scrollHeight, behavior: 'smooth' });
  }
}

function closePanels() {
  tools.closeDictionary();
  if (!settingsPanel.hidden) closeSettings();
  if (tocOpen && matchMedia('(max-width: 1024px)').matches) {
    tocOpen = false;
    applyTocState();
  }
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closePanels();
});

/* ---------------- Settings ---------------- */

settingsToggle.addEventListener('click', () => {
  if (settingsPanel.hidden) openSettings();
  else closeSettings();
});
settingsBackdrop.addEventListener('click', closeSettings);
$('[data-settings-close]')?.addEventListener('click', closeSettings);

function openSettings() {
  tools.closeDictionary();
  settingsPanel.hidden = false;
  settingsBackdrop.setAttribute('data-open', 'true');
  settingsToggle.setAttribute('aria-expanded', 'true');
  applyChromeSettings();
  settingsPanel.querySelector('[data-settings-close]')?.focus({ preventScroll: true });
}

function closeSettings() {
  settingsPanel.hidden = true;
  settingsBackdrop.removeAttribute('data-open');
  settingsToggle.setAttribute('aria-expanded', 'false');
}

for (const btn of $$('[data-paper]')) {
  btn.addEventListener('click', () => setSetting('paper', btn.dataset.paper));
}
for (const btn of $$('[data-font-value]')) {
  btn.addEventListener('click', () => setSetting('font', btn.dataset.fontValue));
}
for (const btn of $$('[data-width-value]')) {
  btn.addEventListener('click', () => setSetting('width', btn.dataset.widthValue));
}
for (const btn of $$('[data-cite-value]')) {
  btn.addEventListener('click', () => setSetting('cite', btn.dataset.citeValue === 'on'));
}

$('[data-size-range]').addEventListener('input', (event) => {
  setSetting('size', Number(event.target.value));
});
$('[data-leading-range]').addEventListener('input', (event) => {
  setSetting('leading', Number(event.target.value));
});

function setSetting(key, value) {
  settings = { ...settings, [key]: value };
  storage.set(SETTINGS_KEY, settings);
  applyPaper();
  syncSettingsUI();
}

function applyPaper() {
  const paper = PAPERS[settings.paper];
  document.documentElement.style.setProperty('--reader-paper', paper.bg);
  document.documentElement.style.setProperty('--reader-fg', paper.fg);
  document.documentElement.style.setProperty('--reader-accent', paper.accent);
  if (!frameDoc) return;
  const root = frameDoc.documentElement;
  root.style.setProperty('--gr-bg', paper.bg);
  root.style.setProperty('--gr-fg', paper.fg);
  root.style.setProperty('--gr-accent', paper.accent);
  root.style.setProperty('--gr-font', FONTS[settings.font]);
  root.style.setProperty('--gr-size', `${settings.size}px`);
  root.style.setProperty('--gr-leading', String(settings.leading));
  root.style.setProperty('--gr-width', WIDTHS[settings.width]);
  root.style.colorScheme = settings.paper === 'dark' ? 'dark' : 'light';
}

// The reader chrome (settings panel, header) follows the site theme, but the
// paper colour also tints selected controls where it matters.
function applyChromeSettings() {
  const paper = PAPERS[settings.paper];
  document.documentElement.style.setProperty('--reader-paper', paper.bg);
  document.documentElement.style.setProperty('--reader-fg', paper.fg);
  document.documentElement.style.setProperty('--reader-accent', paper.accent);
}

function syncSettingsUI() {
  for (const btn of $$('[data-paper]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.paper === settings.paper));
  }
  for (const btn of $$('[data-font-value]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.fontValue === settings.font));
  }
  for (const btn of $$('[data-width-value]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.widthValue === settings.width));
  }
  for (const btn of $$('[data-cite-value]')) {
    btn.setAttribute('aria-pressed', String((btn.dataset.citeValue === 'on') === settings.cite));
  }
  const sizeRange = $('[data-size-range]');
  sizeRange.value = String(settings.size);
  $('[data-size-label]').textContent = `${settings.size} px`;
  const leadingRange = $('[data-leading-range]');
  leadingRange.value = String(settings.leading);
  $('[data-leading-label]').textContent = settings.leading.toFixed(2);
}

/* ---------------- Errors ---------------- */

function showError(message) {
  if (loadingText) loadingText.textContent = '';
  loading.innerHTML = `<div class="grid max-w-[46ch] justify-items-center gap-3">
    <h1 class="text-2xl">We couldn't open this book</h1>
    <p class="text-sm text-muted">${escapeHtml(message)}</p>
    <div class="mt-1 flex flex-wrap justify-center gap-3">
      <a class="inline-flex h-9 items-center rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink transition hover:border-ink-soft" href="${gutenbergBook(id)}" target="_blank" rel="noopener">Open on Gutenberg ↗</a>
      <a class="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium text-ink-soft transition hover:bg-surface-2 hover:text-ink" href="${BOOK_URL}">Book details</a>
    </div>
  </div>`;
  const retry = document.createElement('button');
  retry.className =
    'inline-flex h-9 items-center rounded-lg bg-accent px-3 text-[13px] font-semibold text-accent-ink shadow-sm transition hover:bg-accent-hover';
  retry.type = 'button';
  retry.textContent = 'Try again';
  retry.addEventListener('click', () => location.reload());
  loading.querySelector('.mt-1')?.append(retry);
  loading.hidden = false;
}

/* ---------------- Helpers ---------------- */

function cleanTitle(title) {
  if (!title) return '';
  return String(title)
    .replace(/^\s*The Project Gutenberg eBook of\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function plainTextToHTML(raw) {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const start = lines.findIndex((line) => /^\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK/i.test(line));
  const end = lines.findIndex(
    (line, index) => index > start + 1 && /^\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK/i.test(line)
  );
  const coreLines = lines.slice(start >= 0 ? start + 1 : 0, end >= 0 ? end : lines.length);

  const headerLine = lines
    .slice(0, 40)
    .find((line) => /project gutenberg ebook of/i.test(line) && line.trim());
  const title = headerLine
    ? cleanTitle(headerLine.replace(/^.*?project gutenberg ebook of\s*/i, ''))
    : '';

  const paragraphs = coreLines.join('\n').split(/\n\s*\n+/);
  const html = paragraphs
    .map((paragraph) => {
      const text = paragraph.split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
      if (!text) return '';
      const isHeading =
        text.length < 90 &&
        text === text.toUpperCase() &&
        /[A-Z]/.test(text) &&
        !/[.!?]$/.test(text) &&
        text.split(/\s+/).length < 14;
      const safe = escapeHtml(text);
      return isHeading ? `<h2>${safe}</h2>` : `<p>${safe}</p>`;
    })
    .join('\n');
  return { html, title };
}

function sanitize(root) {
  const base = `https://www.gutenberg.org/cache/epub/${id}/`;
  const absolute = (value) => {
    try {
      return new URL(value, base).href;
    } catch {
      return value;
    }
  };

  // Strip event handlers and javascript: URLs.
  for (const el of root.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    if (src) img.setAttribute('src', absolute(src));
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      img.setAttribute(
        'srcset',
        srcset
          .split(',')
          .map((part) => {
            const [u, ...descriptor] = part.trim().split(/\s+/);
            return [absolute(u), ...descriptor].join(' ');
          })
          .join(', ')
      );
    }
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
  }

  for (const el of root.querySelectorAll('source[src], audio[src], video[src], video[poster]')) {
    for (const attr of ['src', 'poster']) {
      const value = el.getAttribute(attr);
      if (value && !/^(https?:|data:|blob:)/i.test(value)) el.setAttribute(attr, absolute(value));
    }
  }

  for (const link of root.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#')) continue;
    const abs = absolute(href);
    const ebook = abs.match(/^https?:\/\/(?:www\.)?gutenberg\.org\/(?:ebooks|cache\/epub|files)\/(\d+)/i);
    if (ebook) {
      link.setAttribute('href', new URL(`book.html?id=${ebook[1]}`, location.href).href);
      link.setAttribute('target', '_top');
    } else {
      link.setAttribute('href', abs);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

/* ---------------- Reader document styles ---------------- */

const READER_CSS = `
:root {
  --gr-bg: #f6ecd8;
  --gr-fg: #3a3024;
  --gr-accent: #3f6f63;
  --gr-size: 19px;
  --gr-font: Georgia, serif;
  --gr-leading: 1.65;
  --gr-width: 700px;
}
html { background: var(--gr-bg); }
body {
  background: var(--gr-bg) !important;
  color: var(--gr-fg) !important;
  font-family: var(--gr-font) !important;
  font-size: var(--gr-size) !important;
  line-height: var(--gr-leading) !important;
  max-width: var(--gr-width);
  margin: 0 auto !important;
  padding: 48px 28px 96px !important;
  box-sizing: border-box;
  overflow-wrap: break-word;
  font-kerning: normal;
  text-rendering: optimizeLegibility;
  -webkit-text-size-adjust: 100%;
}

/* Gutenberg documents ship their own old-fashioned stylesheet, so the reader
   has to be a little assertive to keep the page calm and consistent. */
p, li, dd, dt, td, th, blockquote { color: inherit; }
p {
  margin: 0 0 1.05em;
  text-indent: 0;
  text-align: left;
  hyphens: auto;
}
p:first-child, p:first-of-type { margin-top: 0; }
p + p { margin-top: 0; }

h1, h2, h3, h4, h5, h6 {
  font-family: var(--gr-font) !important;
  color: inherit !important;
  font-weight: 600;
  line-height: 1.22;
  letter-spacing: -0.012em;
  margin: 2em 0 0.8em;
}
h1 { font-size: 1.6em; }
h2 { font-size: 1.38em; }
h3 { font-size: 1.18em; }
h4, h5, h6 { font-size: 1.04em; }
h1:first-child, h2:first-child, h3:first-child { margin-top: 0; }

/* a:link beats a plain element selector, and Gutenberg styles links as violet
   or blue by default. */
a, a:link, a:visited {
  color: var(--gr-accent) !important;
  background-color: transparent !important;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--gr-accent) 40%, transparent);
  text-underline-offset: 0.18em;
  transition: text-decoration-color 0.15s ease;
}
a:hover {
  text-decoration-color: var(--gr-accent);
  background-color: transparent !important;
}

/* Gutenberg's own <p class="toc"> is a grey box at 60% width, which collapses
   into an unreadable column on a phone. Present it as a plain contents list. */
.toc {
  max-width: none;
  margin: 1.6em 0 2em;
  padding: 0;
  border: 0;
  text-align: left;
}
.pagenum {
  background: transparent !important;
  color: color-mix(in srgb, var(--gr-fg) 55%, transparent) !important;
}

img { max-width: 100% !important; height: auto !important; }
figure, .figcenter, .figleft, .figright { max-width: 100%; margin: 1.6em 0; }
.figcenter { text-align: center; }
figure img, .figcenter img { margin-left: auto; margin-right: auto; }

ol, ul { margin: 1em 0 1.15em; padding-left: 1.5em; }
li { margin: 0.3em 0; }
li p { margin-bottom: 0.5em; }

dl { margin: 1.2em 0; }
dt { font-weight: 600; }
dd { margin: 0 0 0.6em 1.25em; }

blockquote {
  margin: 1.5em 0;
  padding: 0.1em 0 0.1em 1.05em;
  border-left: 2px solid color-mix(in srgb, var(--gr-accent) 45%, transparent);
  font-style: italic;
  color: color-mix(in srgb, var(--gr-fg) 88%, transparent);
}
blockquote p:last-child { margin-bottom: 0; }

pre {
  white-space: pre-wrap;
  overflow-wrap: break-word;
  padding: 0.8em 1em;
  border-radius: 6px;
  background: color-mix(in srgb, var(--gr-fg) 6%, transparent);
  font-size: 0.82em;
  line-height: 1.5;
}
code, kbd, samp { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.88em; }

table {
  max-width: 100%;
  margin: 1.6em auto;
  border-collapse: collapse;
  font-size: 0.92em;
}
td, th {
  padding: 0.4em 0.7em;
  border-color: color-mix(in srgb, var(--gr-fg) 22%, transparent) !important;
  vertical-align: top;
}
th { font-weight: 600; background: color-mix(in srgb, var(--gr-fg) 5%, transparent); }

hr, hr.full {
  width: 32%;
  margin: 2.4em auto;
  padding: 0;
  border: 0;
  border-top: 1px solid color-mix(in srgb, var(--gr-fg) 24%, transparent);
}

sup, sub { font-size: 0.7em; line-height: 0; }
small { font-size: 0.84em; }
::selection { background: color-mix(in srgb, var(--gr-accent) 24%, transparent); }
h1, h2, h3, h4, h5, h6 { scroll-margin-top: 24px; }
.gr-flash { animation: gr-flash 2.8s ease-out; }
@keyframes gr-flash {
  0%, 45% { background: color-mix(in srgb, var(--gr-accent) 24%, transparent); }
  100% { background: transparent; }
}
.gr-attribution {
  margin-top: 72px;
  padding-top: 20px;
  border-top: 1px solid color-mix(in srgb, var(--gr-fg) 16%, transparent);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 0.7em;
  line-height: 1.55;
  text-align: center;
  opacity: 0.66;
}
.gr-attribution p { margin: 0; }
.gr-attribution a { color: inherit !important; }
@media (max-width: 640px) {
  body { padding: 28px 20px 72px !important; }
}
`;
