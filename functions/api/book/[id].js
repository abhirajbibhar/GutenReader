/**
 * GutenReader text proxy.
 *
 * Fetches a book's HTML (preferred) or plain text from Project Gutenberg,
 * caches it at the edge, and returns it as inert text/plain. Serving the
 * markup as text means even a direct visit to this URL cannot execute
 * anything from the upstream document; the reader parses it client-side.
 *
 *   GET /api/book/1342           -> HTML if available, else plain text
 *   GET /api/book/1342?format=txt
 *   GET /api/book/1342?format=html
 */

const USER_AGENT =
  'GutenReader/1.0 (independent public-domain reader; https://gutenreader.pages.dev)';

const DEFAULT_ORIGIN = 'https://www.gutenberg.org';

const candidatesFor = (id, format, origin = DEFAULT_ORIGIN) => {
  const html = [
    { url: `${origin}/cache/epub/${id}/pg${id}-images.html`, format: 'html' },
    { url: `${origin}/files/${id}/${id}-h/${id}-h.htm`, format: 'html' },
  ];
  const text = [
    { url: `${origin}/cache/epub/${id}/pg${id}.txt`, format: 'txt' },
    { url: `${origin}/files/${id}/${id}.txt`, format: 'txt' },
  ];
  if (format === 'html') return html;
  if (format === 'txt') return text;
  return [...html, ...text];
};

async function fetchWithTimeout(url, ms = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en',
      },
      cf: { cacheEverything: true, cacheTtl: 86400 },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function requestFormat(request) {
  try {
    const value = new URL(request.url).searchParams.get('format');
    return value === 'html' || value === 'txt' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export async function onRequestGet(context) {
  const { params, request, env } = context;
  const id = String(params.id || '');
  if (!/^\d{1,7}$/.test(id)) {
    return new Response('Invalid book id.\n', {
      status: 400,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' },
    });
  }

  const format = requestFormat(request);
  const key = new Request(`https://gutenreader.internal/book/${id}?format=${format}`, { method: 'GET' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;

  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch {
      /* cache unavailable — continue upstream */
    }
  }

  let upstream = null;
  let served = null;
  let lastStatus = 0;

  const origin = (env && env.GUTENBERG_ORIGIN) || DEFAULT_ORIGIN;
  for (const candidate of candidatesFor(id, format, origin)) {
    try {
      const res = await fetchWithTimeout(candidate.url);
      if (res.ok) {
        upstream = res;
        served = candidate;
        break;
      }
      lastStatus = res.status;
    } catch {
      lastStatus = 504;
    }
  }

  if (!upstream) {
    return new Response(
      `The text for book ${id} is not available right now (upstream ${lastStatus || 'error'}).\n`,
      {
        status: 502,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      }
    );
  }

  const headers = new Headers({
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'x-gr-format': served.format,
    'x-robots-tag': 'noindex',
    'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
    'content-disposition': 'inline',
  });

  const response = new Response(upstream.body, { status: 200, headers });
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
