# My Purchases Collector — Chromium Extension

A Manifest V3 extension for **all Chromium-based desktop browsers** (Google Chrome, Brave, Microsoft Edge, Opera, Vivaldi, Arc) that automatically collects your order data from AliExpress, Temu, Allegro, Amazon, OLX, and Vinted, and exports them to CSV, JSON, HTML, or clipboard. Fully compatible with the [My Resources](https://my-purchases.mobulum.com/) web app import format.

## Supported Browsers

Because Brave, Edge, Opera, Vivaldi, and Arc share the Chromium Manifest V3 extension platform, a single build works across all of them:

- **Chrome Web Store:** Install directly in Chrome, Brave, Edge, Opera, Vivaldi, or Arc.
- **Manual / Developer Mode:** Open `chrome://extensions` or `brave://extensions`, enable **Developer mode**, click **Load unpacked**, and select `chrome/dist/`.

*(Note: On Brave, default Brave Shields settings work out of the box; if aggressive cookie/script blocking is enabled on a specific storefront, allow first-party/same-site requests for that storefront.)*

## Features

- **Automatic data capture** — collects order data as you browse (API interception for AliExpress/Temu/Allegro/OLX/Vinted, DOM parsing for Amazon)
- **Amazon — 21 marketplaces** — supports amazon.com, amazon.de, amazon.co.uk, amazon.pl, amazon.fr, and 16 more regional domains
- **OLX Europe — 6 marketplaces** — supports olx.pl, olx.ro, olx.ua, olx.bg, olx.pt, and olx.kz (OLX Delivery purchases)
- **Vinted — 27 marketplaces** — supports vinted.pl, vinted.de, vinted.fr, vinted.co.uk, vinted.com, and 22 more regional domains
- **One-click "Collect All"** — automatically loads your entire order history (Amazon: iterates through all years with pagination)
- **Export formats** — CSV (with formula-injection protection), JSON, HTML (sanitized links), or copy to clipboard (TSV for Google Sheets / Excel)
- **Web app compatible** — exported data matches the `AliexpressShopperInventoryItem` type used by the web app importer
- **Privacy-first** — all data stored locally in your browser, zero tracking or analytics
- **Filter & search** — filter orders by status (e.g. "Awaiting delivery") and by platform in the popup
- **15 languages** — automatic browser language detection with manual override; supports English, 中文, Español, हिन्दी, العربية, Português, Français, Русский, 日本語, Deutsch, 한국어, Bahasa Indonesia, Türkçe, Italiano, Polski

## Architecture

Shared logic, UI, parsers, and content scripts live in `../shared/src/`, while `chrome/src/` provides thin Manifest V3 entrypoints bundled with Vite 8 and `@crxjs/vite-plugin`:

```
../shared/src/
├── background/         # Shared MV3 service-worker bootstrap & message handler
├── browser/            # BrowserAPI & StorageAdapter abstractions + WebExtension adapter
├── content/
│   ├── main-world.ts   # MAIN world — intercepts fetch/XHR/JSONP
│   └── isolated-world.ts  # ISOLATED world — bridge + auto-collect + Amazon DOM parsing
├── export/             # csv.ts, json.ts, html.ts, clipboard.ts
├── i18n/               # i18next config + 15 locale JSON files
├── popup/              # Shared React popup UI (App, OrderList, ExportPanel, FilterBar, ...)
├── providers/          # aliexpress/, temu/, allegro/, amazon/, olx/, vinted/ (interceptors + parsers)
├── storage/            # Serialized chrome.storage.local wrapper
└── types/              # OrderItem, ProviderId, CollectionStatus

chrome/src/
├── background/service-worker.ts  # Calls initServiceWorker()
├── content/main-world.ts         # Imports @shared/content/main-world
├── content/isolated-world.ts     # Imports @shared/content/isolated-world
└── popup/
    ├── index.html
    └── main.tsx                  # Mounts @shared/popup/App
```

### Provider Architecture

| Provider | Data Source | Collection Method | Auto-Collect |
|----------|-----------|-------------------|-------------|
| AliExpress | JSON API | `fetch`/`XHR`/JSONP interception in MAIN world | Clicks "Load more" button |
| Temu | JSON API | `fetch`/`XHR` interception in MAIN world | Clicks pagination buttons |
| Allegro | JSON API | `fetch`/`XHR` interception in MAIN world | Clicks pagination buttons |
| Amazon | Server-rendered HTML | DOM parsing in ISOLATED world | Fetches pages with `disableCsd` param, iterates years |
| OLX | JSON API | `fetch`/`XHR` interception in MAIN world | Paginates `/order-overview/v1/purchases` via API |
| Vinted | JSON API | `fetch`/`XHR` interception + proactive fetch in MAIN world | Paginates `/escrow-orders/api/v2/current-user/escrow-orders` via API |

## Development

### Prerequisites

- Node.js 22+
- npm (workspace commands run from the repository root `../`)

### Setup & Commands (run from repository root)

```bash
npm install
npm run lint        # Biome linter check
npm run typecheck   # TypeScript check across shared, chrome, safari
npm test            # Vitest unit tests
npm run build       # Build both Chromium and Safari extensions
npm run pack        # Produce release/ zip packages
```

### Dev Mode / Loading in Chrome or Brave

```bash
npm run dev -w chrome
```

Then load the extension:
1. Open `chrome://extensions/` (or `brave://extensions/`)
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `chrome/dist/` directory

### Store Screenshots

Puppeteer is isolated in `chrome/screenshots/` so CI does not download Chromium:

```bash
npm --prefix chrome/screenshots install
npm run screenshots
```

## Permissions

| Permission | Reason |
|-----------|--------|
| `storage` | Store collected order data locally |
| `unlimitedStorage` | Support large order histories |
| `tabs` | Communicate between popup and content scripts |
| `*://*.aliexpress.com/*` | Intercept order API responses on AliExpress |
| `*://*.temu.com/*` | Intercept order API responses on Temu |
| `*://*.allegro.pl/*` | Intercept order API responses on Allegro PL |
| `*://*.allegro.cz/*` | Intercept order API responses on Allegro CZ |
| `*://*.amazon.com/*` (+ 20 regional domains) | Parse order pages on Amazon (21 marketplaces) |
| `*://*.olx.pl/*` (+ `.ro`, `.ua`, `.bg`, `.pt`, `.kz`) | Intercept buyer order API responses across OLX Europe |
| `*://*.vinted.*/*` (27 domains) | Intercept buyer order API responses on Vinted |

## Tech Stack

- TypeScript 5.9
- React 19
- Vite 8 + `@crxjs/vite-plugin` 2.7
- Tailwind CSS 4
- Vitest 4 + Biome 2
- Manifest V3 + i18next 27

## Privacy

All data is stored locally in your browser using `chrome.storage.local`. No data is transmitted to any server. No analytics or tracking of any kind. See the full [privacy policy](https://my-purchases.mobulum.com/privacy).

## License

MIT — Copyright (c) 2026 mobulum.com. See [LICENSE](../LICENSE).
