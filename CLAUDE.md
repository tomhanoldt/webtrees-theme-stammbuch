# webtrees-theme-m

Custom theme module for webtrees 2.2.x — the Familienbuch.

## Architecture

```
webtrees-theme-m/              ← this repo
  docker-compose.yml            ← dev server on port 8081
  Makefile                      ← up/down/import/watch
  modules/
    myTheme/                    ← the webtrees module
      module.php                ← PHP entry point (ModuleThemeInterface)
      resources/
        css/theme.css           ← all styles
        views/                  ← Blade template overrides (if needed)

../research/                   ← the research repo (separate)
  server/data/                 ← shared: SQLite DB, media, config
  stammbaum/familie.ged        ← the GEDCOM
```

The dev server mounts `../research/server/data` as the data volume.
The research Makefile handles GEDCOM import and media sync (`make import`).
This repo handles the theme code only.

## Rules

- PHP 8.1+, webtrees 2.2 Module API.
- Responsive, mobile-first. CSS custom properties, no preprocessor unless needed.
- Dark mode via `prefers-color-scheme`.
- Touch-friendly: tap targets >= 44px.
- No new PHP dependencies beyond what webtrees ships.
- Test: `make up`, activate theme in webtrees admin, navigate the tree.
- Every commit: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

## Design Language

Modern Material-inspired: rounded cards with subtle shadows, clean typography,
generous whitespace. NOT Material Design Components — just the visual language.
Colors as CSS custom properties on `:root`, dark mode overrides.

Font stack: system fonts (Inter if available), monospace for data/code.
