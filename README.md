# GutenReader

A calm, accountless reader for the complete [Project Gutenberg](https://www.gutenberg.org) catalogue.

Search ~80,000 public-domain titles, filter by language, subject, Library of Congress collection, type and year, switch between cards and a sortable table, then read in a distraction-free reader with a table of contents, three paper themes and adjustable typography. Install it as an app on desktop or phone and it keeps working offline. No sign-in, no tracking, no server-side user data.

**Live app:** deploy with the steps below (Cloudflare Pages).

---

## Stack — deliberately small

| Piece | What it is |
| --- | --- |
| Pages | Static HTML styled with Tailwind utilities, plain ES modules. No framework. |
| Styles | Tailwind CSS v4, compiled ahead of time into one committed stylesheet. |
| Catalogue | Prebuilt JSON from Gutenberg's `pg_catalog.csv` (zero-dependency Node script). |
| Book text | A Cloudflare Pages Function that proxies and caches gutenberg.org. |
| Dictionary | Lookups go straight from the browser to the Free Dictionary API (api.dictionaryapi.dev). |
| PWA | Web app manifest, generated icons and a service worker for offline reading and install. |
| Hosting | Cloudflare Pages (static assets + `/api/*` functions). |
| Runtime deps | None. Dev dependencies: `tailwindcss`, `@tailwindcss/cli`, `wrangler`. |

The app is designed to remain maintainable: no runtime framework, no client-side library that can break, and the stylesheet is generated from the markup rather than hand-maintained. All source is readable and directly editable.

## Quick start

```bash
npm run catalog     # downloads pg_catalog.csv and rebuilds public/data (optional: data is committed)
npm install         # once, for the Tailwind CLI
echo "edit any page or assets/js/*.js"
npm run css         # rebuild public/assets/css/tailwind.css
npm run dev         # http://127.0.0.1:8788
```

`npm run dev` starts a small zero-dependency Node server (`scripts/dev-server.mjs`). It serves `public/` with the headers from `public/_headers`, extensionless URLs and `404.html`, and runs the real functions in `functions/` for `/api/*`. It needs only Node 20+, no `npm install`, and no wrangler.

Tailwind scans `public/**/*.html` and `public/assets/js/*.js`, so new utility classes in markup or JS templates are picked up by `npm run css`. The compiled file is committed, which keeps deployment and local preview free of a build step.

Options: `PORT=3000 npm run dev`, `HOST=0.0.0.0 npm run dev` (open it from your phone on the same network).

To test inside the real Cloudflare runtime instead, run `npm install` once and then `npm run dev:cf` (`wrangler pages dev`).

To use an already-downloaded CSV:

```bash
node scripts/build-catalog.mjs --csv=/path/to/pg_catalog.csv
```

## Deploying to Cloudflare

```bash
npx wrangler login
npm run deploy
```

This deploys to the Pages project named `gutenreader` at <https://gutenreader.pages.dev>. You can attach a custom domain from the Cloudflare dashboard.

Pages project settings, if you connect a Git repository instead of using the CLI:

- **Build command:** `npm run css && npm run catalog`
- **Build output directory:** `public`
- **Functions directory:** `functions` (default)

## Data

`scripts/build-catalog.mjs` reads Gutenberg's public CSV:

```
https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv
```

and writes:

- `public/data/catalog.json` — all books with string tables for authors, subjects, languages and types (~8 MB raw, ~3 MB compressed). Loaded once, cached in IndexedDB, used for search and filtering.
- `public/data/manifest.json` — counts, languages, top subjects and a dozen recently added books for the landing page (~10 KB).
- `public/data/books/{n}.json` — shards of 1,000 book IDs used by detail and reader pages (~150 KB each), so opening a book does not download the entire catalogue.

Refresh monthly (Gutenberg updates the feed continuously):

```bash
npm run catalog
git add public/data && git commit -m "Refresh catalogue"
```

The catalogue page shows the build date from the manifest.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Search, stats, recent additions, language/subject browsing |
| `/catalog.html` | Full catalogue, search, faceted filters, card/table views, pagination. All state is in the URL. |
| `/book.html?id=1342` | Book details, reading/download links, related titles |
| `/read.html?id=1342` | Reader |
| `/about.html` | About, privacy and FAQ |
| `/read.html?id=1342&para=14&s=…` | A link to one passage: opens the reader, scrolls to it and highlights it |
| `/api/book/:id` | Proxy for Gutenberg HTML (falls back to plain text), edge-cached 24 h |
| `/manifest.webmanifest` | PWA metadata: name, icons, shortcuts, standalone display |
| `/sw.js` | Service worker: app-shell cache, offline pages, cached book text |

The proxy returns upstream markup as `text/plain` with `nosniff`, so a direct visit cannot execute anything from the source document. The reader parses it in a sandboxed same-origin iframe, strips Gutenberg's boilerplate, rewrites relative asset URLs and removes scripts and inline event handlers.

## Installing the app (PWA)

GutenReader is installable on desktop and mobile. The header shows an **Install** button when the browser offers one; on iOS use Share → *Add to Home Screen* (the button points this out). Installed windows open in standalone mode with the app icon and theme colour.

The service worker (`public/sw.js`) precaches the pages, stylesheet, modules, icons and catalogue manifest. Pages and assets are tried from the network first and fall back to the cache, the catalogue JSON is refreshed behind a cached copy, and book text is cached the first time you open a book. A book you have already read can therefore be reopened offline; a new one still needs a connection.

When you ship changes, bump `VERSION` at the top of `sw.js` so old caches are removed on activation.

## Reader tools

- **Copy with source.** Select a sentence or paragraph and copy it (Ctrl/⌘+C, or the *Copy with source* button). The clipboard gets the quote plus author, book, section, printed page number (when the Gutenberg edition marks pages, otherwise how far through the book it is), a GutenReader link that jumps back to the passage, and Project Gutenberg links. Rich editors receive a formatted blockquote. Copying one or two words stays a plain copy, and the behaviour can be switched off in the reader settings (Aa).
- **Dictionary.** Select a word, choose *Define*, and copy a single definition or the whole entry. With the panel open, selecting another word looks it up automatically. English forms such as *running* fall back to *run*. Lookups go directly to the Free Dictionary API (api.dictionaryapi.dev), so only the word and its language leave the browser.

## Notes and limitations

- **Not affiliated with Project Gutenberg.** Catalogue data, covers and downloads come from gutenberg.org. Gutenberg's trademark belongs to the Project Gutenberg Literary Archive Foundation.
- **Copyright varies by country.** Gutenberg's collection is public domain in the United States; check local law elsewhere.
- **Gutenberg markup varies.** The reader keeps each book's own CSS but removes the header/footer and Gutenberg licence block. A small number of unusual editions may look different from the Gutenberg site.
- **Non-text entries** (audio, images, datasets) appear in the catalogue but are not readable here; the book page links to Gutenberg.
- **Reader progress and settings** live in `localStorage` only. There is no sync and no account system.
- **Offline reading is best-effort.** The app shell and catalogue work offline after the first visit, and previously opened books are cached. Gutenberg requests still fail without a connection, and clearing site data removes installs and caches.

## Privacy

No analytics, no cookies, no third-party scripts. Cloudflare processes requests to deliver the site. Reading position, theme and typography settings never leave the browser. The one thing that leaves your device on purpose is a word you ask the dictionary to define: your browser sends just that word (and the language) to dictionaryapi.dev; nothing about you or the book is attached.
