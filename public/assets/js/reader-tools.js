/* GutenReader reader tools: "copy with source" and the dictionary.
   Plain ES module, no dependencies. read.js wires it to the book frame. */

import { $, escapeHtml, toast, GUTENBERG, languageLabel } from './core.js';

const BLOCK_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, td, th, figcaption';
// Printed-page markers as Project Gutenberg's HTML editions write them.
const PAGE_SELECTOR = '.pagenum, .pageno, .pgnum, [id^="Page_"], [id^="page_"], [name^="Page_"]';
const BLOCKY = new Set([
  'P', 'DIV', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'DD', 'DT',
  'TR', 'SECTION', 'ARTICLE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'UL', 'OL',
]);
// Copying fewer words than this (a word or two) stays a plain copy.
const MIN_CITE_WORDS = 3;
const MAX_DEFINE_WORDS = 4;
const DICT_LANGS = { en: 'en', hi: 'hi', es: 'es', fr: 'fr', ja: 'ja', ru: 'ru', de: 'de', it: 'it', ko: 'ko', pt: 'pt-BR', ar: 'ar', tr: 'tr' };
// The dictionary API is called straight from the browser; it sends CORS headers.
const DICTIONARY_API = 'https://api.dictionaryapi.dev';

/* ---------------- Small helpers ---------------- */

const norm = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
const tidy = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const elementOf = (node) => (node && node.nodeType === 1 ? node : node && node.parentElement);

function wordCount(text) {
  const t = tidy(text);
  return t ? t.split(' ').length : 0;
}

/** Last item (items are in document order) that starts at or before `node`. */
function precedingItem(items, node) {
  let lo = 0;
  let hi = items.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const el = items[mid].el;
    const pos = el.compareDocumentPosition(node);
    if (el === node || pos & Node.DOCUMENT_POSITION_FOLLOWING || pos & Node.DOCUMENT_POSITION_CONTAINED_BY) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found >= 0 ? items[found] : null;
}

function pageLabel(el) {
  const id = el.getAttribute('id') || el.getAttribute('name') || '';
  let m = id.match(/^(?:page|pg|p)[_-]?(\d+|[ivxlcdm]+)$/i);
  if (m) return m[1];
  const text = tidy(el.textContent);
  if (text.length > 14) return null;
  m = text.match(/^[[{(]?\s*(?:pg\.?|page|p\.)?\s*(\d+|[ivxlcdm]+)\s*[\]})]?$/i);
  return m ? m[1] : null;
}

function textOf(node, out = []) {
  if (node.nodeType === 3) {
    out.push(node.data.replace(/\s+/g, ' '));
  } else if (node.nodeType === 1) {
    if (node.tagName === 'BR') {
      out.push('\n');
      return out;
    }
    const block = BLOCKY.has(node.tagName);
    if (block) out.push('\n\n');
    for (const child of node.childNodes) textOf(child, out);
    if (block) out.push('\n\n');
  }
  return out;
}

function cleanText(raw) {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/** Write text (and optionally HTML) to the clipboard, with a legacy fallback. */
async function writeClipboard({ text, html }) {
  try {
    if (html && navigator.clipboard?.write && window.ClipboardItem) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return true;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.className = 'sr-only';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** Plausible dictionary forms of an English word, most likely first. */
function candidates(word) {
  const w = word.toLowerCase();
  const list = [w];
  const add = (x) => {
    if (x && x.length > 2 && !list.includes(x)) list.push(x);
  };
  const undouble = (s) => (/(.)\1$/.test(s) && !/(ss|ll|ff|zz)$/.test(s) ? s.slice(0, -1) : s);
  const base = w.replace(/'s$/, '');
  add(base);
  if (/ies$/.test(base)) add(`${base.slice(0, -3)}y`);
  if (/(ses|xes|zes|ches|shes)$/.test(base)) add(base.slice(0, -2));
  if (/[^s]s$/.test(base)) add(base.slice(0, -1));
  if (/ied$/.test(base)) add(`${base.slice(0, -3)}y`);
  if (/ed$/.test(base)) {
    add(undouble(base.slice(0, -2)));
    add(base.slice(0, -1));
  }
  if (/ing$/.test(base)) {
    add(undouble(base.slice(0, -3)));
    add(`${base.slice(0, -3)}e`);
  }
  if (/ly$/.test(base)) add(base.slice(0, -2));
  return list.slice(0, 5);
}

function termFrom(raw) {
  const t = String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '');
  return t && t.split(' ').length <= MAX_DEFINE_WORDS ? t : '';
}

/* ---------------- Module ---------------- */

export function initReaderTools({ id, frame, getMeta, getFormat, getSettings, onDictionaryOpen }) {
  const bar = $('[data-selection-bar]');
  const copyBtn = $('[data-copy-cite]');
  const defineBtn = $('[data-define]');
  const dict = {
    panel: $('[data-dict]'),
    word: $('[data-dict-word]'),
    phonetic: $('[data-dict-phonetic]'),
    body: $('[data-dict-body]'),
    copyAll: $('[data-dict-copy-all]'),
    wiktionary: $('[data-dict-wiktionary]'),
    close: $('[data-dict-close]'),
    backdrop: $('[data-dict-backdrop]'),
  };

  let doc = null;
  let win = null;
  let blocks = [];
  let blockIndex = new Map();
  let headings = [];
  let markers = [];
  let anchors = [];

  let selected = null; // { range, text, words }
  let dragging = false;
  let updateTimer = null;
  let suppressUntil = 0;
  let suppressedText = '';

  /* ---------- Document index ---------- */

  function attach(frameDoc) {
    doc = frameDoc;
    win = frame.contentWindow;

    blocks = [...doc.querySelectorAll(BLOCK_SELECTOR)].filter((el) => !el.closest('.gr-attribution'));
    blockIndex = new Map(blocks.map((el, i) => [el, i]));

    const originalId = (el) => (el.id && !el.id.startsWith('gr-section-') ? el.id : '');
    headings = [...doc.querySelectorAll('h1, h2, h3')]
      .filter((h) => h.textContent.trim() && !h.closest('.gr-attribution'))
      .map((el) => ({ el, id: originalId(el) }));
    markers = [...doc.querySelectorAll(PAGE_SELECTOR)]
      .map((el) => ({ el, label: pageLabel(el), id: el.getAttribute('id') || el.getAttribute('name') || '' }))
      .filter((m) => m.label);
    anchors = [...markers.filter((m) => m.id), ...headings.filter((h) => h.id)]
      .map(({ el, id: anchorId }) => ({ el, id: anchorId }))
      .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

    doc.addEventListener('copy', onCopy);
    doc.addEventListener('selectionchange', scheduleUpdate);
    const down = () => {
      dragging = true;
      hideBar();
    };
    const up = () => {
      dragging = false;
      scheduleUpdate();
    };
    doc.addEventListener('pointerdown', down);
    doc.addEventListener('pointerup', up);
    doc.addEventListener('pointercancel', up);
    doc.addEventListener('touchend', up);
  }

  /* ---------- Copy with source ---------- */

  function rangeText(range) {
    const holder = doc.createElement('div');
    holder.append(range.cloneContents());
    holder.querySelectorAll(`${PAGE_SELECTOR}, script, style`).forEach((n) => {
      if (n.textContent.trim().length <= 14) n.remove();
    });
    return cleanText(textOf(holder).join(''));
  }

  function positionPercent(el) {
    const height = Math.max(doc.documentElement.scrollHeight, 1);
    const top = el.getBoundingClientRect().top + win.scrollY;
    return Math.min(100, Math.max(0, Math.round((top / height) * 100)));
  }

  function snippetOf(quote) {
    const flat = tidy(quote);
    if (flat.length <= 60) return flat;
    const cut = flat.slice(0, 60);
    const space = cut.lastIndexOf(' ');
    return space > 30 ? cut.slice(0, space) : cut;
  }

  /** Everything we know about a selected passage, formatted for the clipboard. */
  function describe(range) {
    const quote = rangeText(range);
    if (!quote) return null;
    const startEl = elementOf(range.startContainer);
    if (!startEl || startEl.closest('.gr-attribution')) return null;

    const meta = getMeta();
    const block = startEl.closest(BLOCK_SELECTOR);
    const para = block && blockIndex.has(block) ? blockIndex.get(block) : -1;

    const heading = precedingItem(headings, range.startContainer);
    let section = heading ? tidy(heading.el.textContent) : '';
    if (section && norm(section) === norm(meta.title)) section = '';

    const first = precedingItem(markers, range.startContainer);
    const last = precedingItem(markers, range.endContainer);
    const labels = [...new Set([first && first.label, last && last.label].filter(Boolean))];
    const pages = labels.length === 1 ? `Page: ${labels[0]}` : labels.length > 1 ? `Pages: ${labels[0]}–${labels[labels.length - 1]}` : '';
    const percent = positionPercent(block || startEl);
    const where = pages || `Position: about ${percent}% through the book`;

    const reader = new URL('read.html', location.href);
    reader.search = '';
    reader.hash = '';
    reader.searchParams.set('id', String(id));
    if (para >= 0) reader.searchParams.set('para', String(para));
    reader.searchParams.set('s', snippetOf(quote));

    const anchor = precedingItem(anchors, range.startContainer);
    const textFormat = getFormat() === 'txt';
    const gutenbergText = textFormat
      ? `${GUTENBERG}/cache/epub/${id}/pg${id}.txt`
      : `${GUTENBERG}/cache/epub/${id}/pg${id}-images.html${anchor ? `#${encodeURIComponent(anchor.id)}` : ''}`;
    const gutenbergBook = `${GUTENBERG}/ebooks/${id}`;

    const byline = meta.author ? `${meta.author}, ${meta.title}` : meta.title;
    const lines = [`“${quote}”`, '', `— ${byline}`];
    if (section) lines.push(`Section: ${section}`);
    lines.push(where);
    lines.push(`Source: Project Gutenberg eBook #${id}`);
    lines.push(`Read in GutenReader: ${reader.href}`);
    lines.push(`Project Gutenberg text: ${gutenbergText}`);
    lines.push(`Project Gutenberg page: ${gutenbergBook}`);

    const link = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
    const paragraphs = quote
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
    const details = [section && `Section: ${escapeHtml(section)}`, escapeHtml(where)].filter(Boolean).join(' · ');
    const html =
      `<blockquote>${paragraphs}</blockquote>` +
      `<p>— ${meta.author ? `<strong>${escapeHtml(meta.author)}</strong>, ` : ''}<em>${escapeHtml(meta.title)}</em><br>` +
      `${details}<br>Project Gutenberg eBook #${id}<br>` +
      `${link(reader.href, 'Read in GutenReader')} · ${link(gutenbergText, 'Project Gutenberg text')} · ${link(gutenbergBook, 'Project Gutenberg page')}</p>`;

    return { text: lines.join('\n'), html, words: wordCount(quote) };
  }

  function onCopy(event) {
    if (!getSettings().cite) return;
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const info = describe(selection.getRangeAt(0));
    if (!info || info.words < MIN_CITE_WORDS) return;
    event.clipboardData.setData('text/plain', info.text);
    event.clipboardData.setData('text/html', info.html);
    event.preventDefault();
    notify('Copied with source.');
  }

  function notify(message) {
    toast(message);
    // Keep the toast clear of the bar, but only for this selection: picking
    // something new brings the bar straight back.
    suppressUntil = Date.now() + 3800;
    suppressedText = tidy(doc.getSelection()?.toString());
    hideBar();
  }

  copyBtn.addEventListener('click', async () => {
    const info = selected && describe(selected.range);
    if (!info) return;
    const ok = await writeClipboard(info);
    notify(ok ? 'Copied with source.' : 'Could not copy. Select the text and press Ctrl+C.');
  });

  /* ---------- Selection bar ---------- */

  function hideBar() {
    bar.hidden = true;
  }

  function scheduleUpdate() {
    clearTimeout(updateTimer);
    updateTimer = setTimeout(updateBar, 160);
  }

  function updateBar() {
    if (!doc) return;
    const selection = doc.getSelection();
    const raw = selection && !selection.isCollapsed ? tidy(selection.toString()) : '';
    if (!raw || !selection.rangeCount || dragging) {
      if (!raw) selected = null;
      hideBar();
      return;
    }
    const range = selection.getRangeAt(0);
    if (elementOf(range.startContainer)?.closest('.gr-attribution')) {
      hideBar();
      return;
    }
    const words = wordCount(raw);
    selected = { range: range.cloneRange(), text: raw, words };

    const term = termFrom(raw);
    defineBtn.disabled = !term;
    defineBtn.title = term ? `Look up “${term}”` : `Select ${MAX_DEFINE_WORDS} words or fewer to look one up`;

    if (isDictionaryOpen() && term && norm(term) !== norm(dict.word.dataset.term)) lookup(term);
    const justCopied = Date.now() < suppressUntil && raw === suppressedText;
    if (!justCopied) bar.hidden = false;
  }

  // Keep the page selection alive while the buttons are pressed.
  bar.addEventListener('mousedown', (event) => event.preventDefault());

  defineBtn.addEventListener('click', () => {
    const term = selected && termFrom(selected.text);
    if (term) openDictionary(term);
  });

  /* ---------- Deep links ---------- */

  function locate({ para = -1, snippet = '' } = {}) {
    const want = norm(snippet);
    let el = para >= 0 ? blocks[para] : null;
    if (want && (!el || !norm(el.textContent).includes(want))) {
      el = blocks.find((b) => norm(b.textContent).includes(want)) || el;
    }
    if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('gr-flash');
    setTimeout(() => el.classList.remove('gr-flash'), 2800);
    return true;
  }

  /* ---------- Dictionary ---------- */

  const cache = new Map();
  let lookupSeq = 0;
  let current = null; // { entry }

  const isDictionaryOpen = () => !dict.panel.hidden;

  function dictLang() {
    return DICT_LANGS[String(getMeta().lang || 'en').toLowerCase().split('-')[0]] || null;
  }

  function wiktionaryUrl(term) {
    const base = String(getMeta().lang || 'en').toLowerCase().split('-')[0];
    const host = /^[a-z]{2,3}$/.test(base) ? base : 'en';
    return `https://${host}.wiktionary.org/wiki/${encodeURIComponent(term.replace(/ /g, '_'))}`;
  }

  function openDictionary(term) {
    dict.panel.hidden = false;
    dict.backdrop?.setAttribute('data-open', 'true');
    document.body.setAttribute('data-dict-open', '');
    onDictionaryOpen?.();
    lookup(term);
  }

  function closeDictionary() {
    lookupSeq += 1;
    dict.panel.hidden = true;
    dict.backdrop?.removeAttribute('data-open');
    document.body.removeAttribute('data-dict-open');
  }

  dict.close.addEventListener('click', closeDictionary);
  dict.backdrop?.addEventListener('click', closeDictionary);

  function setHeader(term, phonetic = '') {
    dict.word.textContent = term;
    dict.word.dataset.term = term;
    dict.phonetic.textContent = phonetic;
    dict.wiktionary.href = wiktionaryUrl(term);
  }

  function renderMessage(html) {
    current = null;
    dict.copyAll.hidden = true;
    dict.body.innerHTML = html;
  }

  /** Turn a dictionaryapi.dev v2 entry list into the record the reader renders. */
  function entryFrom(list, term) {
    const first = list[0] || {};
    const license = first.license || { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0' };
    return {
      word: String(first.word || term),
      phonetic: String(first.phonetic || (first.phonetics || []).map((p) => p && p.text).find(Boolean) || ''),
      meanings: list.flatMap((e) => e.meanings || []).filter((m) => (m.definitions || []).length),
      license,
      sourceUrls: first.sourceUrls || [],
    };
  }

  async function fetchEntry(term, lang) {
    const key = `${lang}:${term.toLowerCase()}`;
    if (cache.has(key)) return cache.get(key);
    try {
      const res = await fetch(`${DICTIONARY_API}/api/v2/entries/${encodeURIComponent(lang)}/${encodeURIComponent(term)}`, {
        headers: { Accept: 'application/json' },
      });
      let result;
      if (res.status === 404) {
        result = { status: 'missing' };
      } else if (!res.ok) {
        return { status: 'error' };
      } else {
        const list = await res.json();
        result = Array.isArray(list) && list.length ? { status: 'found', entry: entryFrom(list, term) } : { status: 'missing' };
      }
      cache.set(key, result);
      return result;
    } catch {
      return { status: 'error' };
    }
  }

  async function lookup(term) {
    const seq = (lookupSeq += 1);
    setHeader(term);
    const lang = dictLang();
    if (!lang) {
      renderMessage(`<p class="text-muted">Dictionary lookups aren't available for ${escapeHtml(languageLabel(getMeta().lang))} books yet.</p>`);
      return;
    }
    renderMessage('<div class="flex items-center gap-3 text-muted"><span class="size-[18px] animate-spin rounded-full border-2 border-current/25 border-t-current" aria-hidden="true"></span> Looking up…</div>');

    const tries = lang === 'en' && !/\s/.test(term) ? candidates(term) : [term];
    let found = null;
    let usedTerm = term;
    let failed = false;
    for (const attempt of tries) {
      const result = await fetchEntry(attempt, lang);
      if (seq !== lookupSeq) return; // a newer lookup (or closing) took over
      if (result.status === 'found') {
        found = result.entry;
        usedTerm = attempt;
        break;
      }
      if (result.status === 'error') {
        failed = true;
        break;
      }
    }

    if (found) renderEntry(found, term, usedTerm);
    else if (failed) renderError(term);
    else renderNotFound(term);
  }

  function renderError(term) {
    renderMessage(`<p class="text-muted">The dictionary couldn't be reached. Check your connection and try again.</p>
      <button type="button" class="mt-3 inline-flex h-8 items-center rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink transition hover:border-ink-soft" data-retry="${escapeHtml(term)}">Try again</button>`);
  }

  function renderNotFound(term) {
    const words = term.split(' ');
    const chips =
      words.length > 1
        ? `<p class="mt-3 text-muted">Look up a single word instead:</p>
           <div class="mt-2 flex flex-wrap items-center gap-2">${words.map((w) => `<button type="button" class="inline-flex items-center rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-soft transition hover:border-line-strong hover:text-ink" data-lookup="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('')}</div>`
        : '';
    renderMessage(`<p class="text-muted">No definition found for “${escapeHtml(term)}”. Old, rare and proper words are often missing.</p>${chips}`);
  }

  function renderEntry(entry, original, used) {
    current = { entry };
    setHeader(entry.word, entry.phonetic);
    dict.copyAll.hidden = false;
    const note =
      norm(used) !== norm(original) && norm(entry.word) !== norm(original)
        ? `<p class="mb-4 text-muted">Showing “${escapeHtml(entry.word)}” for “${escapeHtml(original)}”.</p>`
        : '';
    const meanings = entry.meanings
      .map(
        (m, mi) => `<section>
          <h3 class="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">${escapeHtml(m.partOfSpeech || 'definition')}</h3>
          <ol class="grid list-decimal gap-3 pl-5 marker:text-muted">${m.definitions
            .map(
              (d, di) => `<li>
                <p>${escapeHtml(d.definition)}</p>
                ${d.example ? `<p class="mt-1 italic text-muted">“${escapeHtml(d.example)}”</p>` : ''}
                <button type="button" class="mt-1 text-xs text-muted underline decoration-1 underline-offset-2 transition hover:text-accent" data-copy-def="${mi}:${di}" aria-label="Copy this definition">Copy</button>
              </li>`
            )
            .join('')}</ol>
          ${
            m.synonyms && m.synonyms.length
              ? `<div class="mt-3 flex flex-wrap items-center gap-2"><span class="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Synonyms</span>${m.synonyms
                  .map((s) => `<button type="button" class="inline-flex items-center rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-soft transition hover:border-line-strong hover:text-ink" data-lookup="${escapeHtml(s)}">${escapeHtml(s)}</button>`)
                  .join('')}</div>`
              : ''
          }
        </section>`
      )
      .join('');
    dict.body.innerHTML = `${note}<div class="grid gap-6">${meanings}</div><p class="mt-5 text-xs leading-relaxed text-muted [&_a]:underline [&_a]:underline-offset-2">Definitions from <a href="${escapeHtml(entry.sourceUrls[0] || 'https://en.wiktionary.org')}" target="_blank" rel="noopener noreferrer">Wiktionary</a> via dictionaryapi.dev, <a href="${escapeHtml(entry.license.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.license.name)}</a>.</p>`;
    dict.body.scrollTop = 0;
  }

  const creditLine = (entry) => `Source: Wiktionary via dictionaryapi.dev (${entry.license.name}) ${entry.license.url}`;

  function definitionText(entry, meaning, def) {
    const head = `${entry.word}${entry.phonetic ? ` ${entry.phonetic}` : ''}${meaning.partOfSpeech ? ` (${meaning.partOfSpeech})` : ''}`;
    return `${head}: ${def.definition}${def.example ? `\nExample: “${def.example}”` : ''}\n${creditLine(entry)}`;
  }

  function entryText(entry) {
    const lines = [`${entry.word}${entry.phonetic ? ` ${entry.phonetic}` : ''}`];
    for (const meaning of entry.meanings) {
      lines.push('', meaning.partOfSpeech || 'definition');
      meaning.definitions.forEach((def, i) => {
        lines.push(`${i + 1}. ${def.definition}${def.example ? ` — “${def.example}”` : ''}`);
      });
    }
    lines.push('', creditLine(entry));
    return lines.join('\n');
  }

  async function copyText(text, message) {
    const ok = await writeClipboard({ text });
    toast(ok ? message : 'Could not copy to the clipboard.');
  }

  dict.copyAll.addEventListener('click', () => {
    if (current) copyText(entryText(current.entry), 'Definition copied.');
  });

  dict.body.addEventListener('click', (event) => {
    const copy = event.target.closest('[data-copy-def]');
    if (copy && current) {
      const [mi, di] = copy.dataset.copyDef.split(':').map(Number);
      const meaning = current.entry.meanings[mi];
      const def = meaning && meaning.definitions[di];
      if (def) copyText(definitionText(current.entry, meaning, def), 'Definition copied.');
      return;
    }
    const again = event.target.closest('[data-lookup], [data-retry]');
    if (again) lookup(again.dataset.lookup || again.dataset.retry);
  });

  return { attach, locate, closeDictionary };
}
