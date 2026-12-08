#!/usr/bin/env node
/**
 * GutenReader local dev server.
 *
 * Zero dependencies. Serves ./public the way Cloudflare Pages does (security
 * headers from public/_headers, extensionless URLs, 404.html) and runs the real
 * Pages Functions in ./functions for /api/*, so what you see locally is what
 * ships. Use `npm run dev:cf` if you want the full wrangler/workerd runtime.
 *
 *   npm run dev                      -> http://127.0.0.1:8788
 *   PORT=3000 npm run dev            -> another port
 *   HOST=0.0.0.0 npm run dev         -> reachable from your phone on the LAN
 *   GUTENBERG_ORIGIN=... DICTIONARY_ORIGIN=...   -> point /api/* at a mirror/mock
 */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const FUNCTIONS = join(ROOT, 'functions');

const argPort = process.argv.find((a) => a.startsWith('--port='));
const PORT = Number(argPort ? argPort.slice(7) : process.env.PORT) || 8788;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/* ---------- _headers (same format Cloudflare Pages reads) ---------- */

async function loadHeaderRules() {
  let text = '';
  try {
    text = await readFile(join(PUBLIC, '_headers'), 'utf8');
  } catch {
    return [];
  }
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (/^\s/.test(raw)) {
      const i = raw.indexOf(':');
      if (current && i > 0) current.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    } else {
      const pattern = raw.trim();
      const source = '^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$';
      current = { regex: new RegExp(source), headers: [] };
      rules.push(current);
    }
  }
  return rules;
}
const headerRules = await loadHeaderRules();

function applyHeaders(res, pathname) {
  for (const rule of headerRules) {
    if (rule.regex.test(pathname)) for (const [k, v] of rule.headers) res.setHeader(k, v);
  }
  // Always revalidate in development so edits show up on refresh.
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Dev-Server', 'gutenreader');
}

/* ---------- /api/* -> the real Pages Functions ---------- */

const ROUTES = [
  { pattern: /^\/api\/book\/([^/]+)\/?$/, file: 'api/book/[id].js', param: 'id' },
  { pattern: /^\/api\/define\/([^/]+)\/?$/, file: 'api/define/[word].js', param: 'word' },
];

async function runFunction(req, res, url, route, match) {
  try {
    const mod = await import(`${pathToFileURL(join(FUNCTIONS, route.file)).href}?t=${await mtime(join(FUNCTIONS, route.file))}`);
    const request = new Request(url, { method: req.method, headers: { host: url.host } });
    const response = await mod.onRequest({
      request,
      params: { [route.param]: match[1] },
      env: process.env,
      waitUntil() {},
    });
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.setHeader('X-Dev-Server', 'gutenreader');
    if (!response.body || req.method === 'HEAD') return res.end();
    Readable.fromWeb(response.body).pipe(res);
  } catch (err) {
    console.error(`  ! ${req.method} ${url.pathname} failed:`, err?.message || err);
    res.statusCode = 500;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end('Function error. See the terminal running the dev server.\n');
  }
}

const mtime = async (file) => (await stat(file)).mtimeMs; // re-import after edits

/* ---------- static files ---------- */

async function fileFor(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = normalize(join(PUBLIC, decoded));
  if (target !== PUBLIC && !target.startsWith(PUBLIC + sep)) return null; // no path traversal
  const candidates = [];
  if (decoded.endsWith('/')) candidates.push(join(target, 'index.html'));
  else candidates.push(target, `${target}.html`, join(target, 'index.html'));
  for (const file of candidates) {
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {
      /* try next */
    }
  }
  return null;
}

function send(res, req, file, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] || 'application/octet-stream');
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.end()).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const { pathname } = url;
  applyHeaders(res, pathname);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    return res.end('Method not allowed.\n');
  }

  for (const route of ROUTES) {
    const match = pathname.match(route.pattern);
    if (match) return runFunction(req, res, url, route, match);
  }
  if (pathname.startsWith('/api/')) {
    res.statusCode = 404;
    return res.end('Not found.\n');
  }

  const file = await fileFor(pathname);
  if (file) return send(res, req, file);

  const notFound = join(PUBLIC, '404.html');
  try {
    await stat(notFound);
    return send(res, req, notFound, 404);
  } catch {
    res.statusCode = 404;
    res.end('Not found.\n');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Stop the other process, or run:  PORT=${PORT + 1} npm run dev\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`\n  GutenReader dev server\n  ➜  http://${shown}:${PORT}\n`);
  console.log('  Serving public/ + functions/ (headers from public/_headers). Ctrl+C to stop.\n');
});
