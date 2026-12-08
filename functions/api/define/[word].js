/**
 * GutenReader dictionary proxy.
 *
 * Looks a word up in the Free Dictionary API (dictionaryapi.dev, which is built
 * from Wiktionary) on the server, trims the answer down to what the reader
 * needs, and caches it at the edge. The browser only ever talks to this origin,
 * so the page's Content-Security-Policy stays strict and the reader's address
 * is never shared with the dictionary service.
 *
 *   GET /api/define/serendipity            -> English
 *   GET /api/define/bonjour?lang=fr        -> French
 *
 * Responses: 200 {found:true,...} | 200 {found:false} (unknown word) | 400 invalid | 502 upstream
 */

const DEFAULT_ORIGIN = 'https://api.dictionaryapi.dev';
const USER_AGENT = 'GutenReader/1.0 (independent public-domain reader; https://gutenreader.pages.dev)';
const LANGS = new Set(['en', 'hi', 'es', 'fr', 'ja', 'ru', 'de', 'it', 'ko', 'pt-BR', 'ar', 'tr']);
// A word or a short phrase: letters, combining marks, apostrophes, hyphens, spaces.
const TERM = /^[\p{L}\p{M}][\p{L}\p{M}'’\- ]{0,38}$/u;
const LICENSE = { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0' };

const json = (body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex',
      'cache-control': cache,
    },
  });

/** Collapse the upstream entries (one per homograph) into one compact record. */
export function compact(entries, term) {
  const list = Array.isArray(entries) ? entries : [];
  const meanings = [];
  const sources = new Set();
  let phonetic = '';
  let license = null;
  for (const entry of list) {
    phonetic ||= entry.phonetic || (entry.phonetics || []).map((p) => p && p.text).find(Boolean) || '';
    license ||= entry.license || null;
    for (const url of entry.sourceUrls || []) sources.add(url);
    for (const meaning of entry.meanings || []) {
      const definitions = (meaning.definitions || [])
        .filter((d) => d && d.definition)
        .slice(0, 5)
        .map((d) => ({
          definition: String(d.definition).slice(0, 600),
          example: d.example ? String(d.example).slice(0, 300) : '',
        }));
      if (definitions.length) {
        meanings.push({
          partOfSpeech: String(meaning.partOfSpeech || '').slice(0, 40),
          definitions,
          synonyms: (meaning.synonyms || []).filter((s) => typeof s === 'string').slice(0, 8),
        });
      }
    }
  }
  if (!meanings.length) return null;
  return {
    found: true,
    word: String((list[0] && list[0].word) || term),
    phonetic: String(phonetic || '').slice(0, 80),
    meanings: meanings.slice(0, 6),
    license: license && license.url ? { name: license.name, url: license.url } : LICENSE,
    sourceUrls: [...sources].slice(0, 2),
  };
}

export async function onRequestGet(context) {
  const { params, request, env } = context;
  let term = String(params.word || '');
  try {
    term = decodeURIComponent(term);
  } catch {
    /* already decoded */
  }
  term = term.normalize('NFC').trim().toLowerCase();
  const lang = new URL(request.url).searchParams.get('lang') || 'en';

  if (!TERM.test(term) || !LANGS.has(lang)) {
    return json({ found: false, error: 'invalid' }, 400);
  }

  const key = new Request(`https://gutenreader.internal/define/${lang}/${encodeURIComponent(term)}`);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch {
      /* cache unavailable — continue upstream */
    }
  }

  const origin = (env && env.DICTIONARY_ORIGIN) || DEFAULT_ORIGIN;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let upstream;
  try {
    upstream = await fetch(`${origin}/api/v2/entries/${lang}/${encodeURIComponent(term)}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      cf: { cacheEverything: true, cacheTtl: 86400 },
      signal: controller.signal,
    });
  } catch {
    return json({ found: false, error: 'upstream' }, 502);
  } finally {
    clearTimeout(timer);
  }

  let response;
  if (upstream.status === 404) {
    response = json({ found: false }, 200, 'public, max-age=3600, s-maxage=86400');
  } else if (!upstream.ok) {
    return json({ found: false, error: 'upstream' }, 502);
  } else {
    let data = null;
    try {
      data = compact(await upstream.json(), term);
    } catch {
      /* fall through to not found */
    }
    response = data
      ? json(data, 200, 'public, max-age=86400, s-maxage=2592000')
      : json({ found: false }, 200, 'public, max-age=3600, s-maxage=86400');
  }

  if (cache) {
    try {
      context.waitUntil(cache.put(key, response.clone()));
    } catch {
      /* ignore cache write failures */
    }
  }
  return response;
}

export async function onRequest(context) {
  if (context.request.method === 'GET') return onRequestGet(context);
  return new Response('Method not allowed.\n', { status: 405, headers: { allow: 'GET' } });
}
