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

## Run locally

Any static server from the repo root or this folder:

```bash
python3 -m http.server 8000
# → http://localhost:8000/gomoku-ai/index.html
```

## Structure

```
gomoku-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # game engine + AI logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License

MIT
