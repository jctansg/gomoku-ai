# Gomoku AI

Play gomoku (five in a row on a 15 × 15 board of intersections) against a built-in pattern engine or your own AI. Black moves first, taken points are refused, and every AI reply is checked before the stone lands.

**Live:** https://jctansg.github.io/gomoku-ai/

## Features
- Full gomoku rules on a 15 × 15 board with a built-in pattern engine (win/block detection, open-three weighing) — no setup needed
- Play black (you open) or white (the AI opens)
- Optional AI opponent on any OpenAI-compatible endpoint (BYOK), with configurable model, temperature and API key
- Automatic move validation: illegal AI points are refused and the model is re-asked (up to 3 attempts), then the engine takes the drop
- Undo, new game, keyboard play (arrow keys + Enter, U undoes) and hover ghost
- Works as a PWA — installable and cached for offline play
- Twelve languages, picked from the language selector in the topbar

## Languages

English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## Play

- Works instantly against the built-in local engine — no setup needed
- Optional AI opponent: OpenAI-compatible endpoint in settings; every AI point is checked against the empty intersections
- Key stays in this browser's localStorage (`gomoku-ai.v1`)

## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/gomoku-ai/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/gomoku-ai/`, so `astro.config.mjs` sets `site` and `base`.

The contact endpoint only accepts requests from the GitHub Pages origin, so contact delivery works on the deployed site; local previews show the endpoint error by design.

## Project structure
```text
src/
├── pageComponents/   Page body (Gomoku.astro)
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/ and /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Game engine and AI logic (app.js)
├── styles/           Global CSS
├── data/             Per-language head copy and JSON-LD metadata
└── content.js        Site identity and canonical URL
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
└── sw.js             Service worker (PWA offline cache)
```

All twelve routes share one page component, one stylesheet and the same two ES modules; changing game logic or a translation is a single-file edit that takes effect on every language.

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: `STR` in `src/lib/i18n.js`
- Per-language head copy and JSON-LD metadata: `SEO` and `JSONLD` in `src/data/seo.js`
- Page copy and markup: `src/pageComponents/Gomoku.astro`
- Game logic, engine and prompts: `src/scripts/app.js`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

---
## License

MIT
