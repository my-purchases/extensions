# My Purchases Collector — Browser Extensions

Monorepo for the **My Purchases Collector** browser extensions (v1.0.0), supporting:

- **All Chromium-based desktop browsers** (`chrome/`): Google Chrome, Brave, Microsoft Edge, Opera, Vivaldi, Arc (Manifest V3, distributed via Chrome Web Store or `chrome://extensions` / `brave://extensions`).
- **Safari** (`safari/`): Safari Web Extension (Manifest V3 + Xcode wrapper).
- **Shared core** (`shared/`): Parsers, interceptors, storage queue, exporters, i18n (15 languages), content scripts, service worker bootstrap, and React popup UI.

## Workspace Commands

Run all commands from this root directory:

```bash
npm install          # Install all workspace dependencies
npm run lint         # Biome check
npm run typecheck    # tsc --noEmit across shared, chrome, safari
npm test             # Run Vitest unit tests (shared/tests/)
npm run build        # Build chrome/dist and safari/dist
npm run pack         # Validate builds and create release/*.zip archives
```

To generate Chrome Web Store screenshots (requires Puppeteer in `chrome/screenshots/`):

```bash
npm --prefix chrome/screenshots install
npm run build:chrome
npm run screenshots
```

## Release Artifacts

`npm run pack` validates both `dist/` folders (matching `1.0.0` version, compiled CSS present, zero `.map` files in `chrome/dist/`) and outputs:

- `release/my-purchases-collector-chromium-1.0.0.zip`
- `release/my-purchases-collector-safari-1.0.0.zip`

## License

MIT — Copyright (c) 2026 mobulum.com. See [LICENSE](LICENSE).
