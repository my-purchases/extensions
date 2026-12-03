/**
 * Main-world content script.
 * Runs in the page's JavaScript context (world: "MAIN").
 * Monkey-patches fetch() and XMLHttpRequest to intercept order API responses.
 * Sends captured data to the isolated-world script via window.postMessage().
 */

import { WINDOW_MSG_PREFIX } from '../messages';
import { isOrderApiUrl, looksLikeOrderResponse } from '../providers/aliexpress/interceptor';
import { isAllegroOrderApiUrl, looksLikeAllegroOrderResponse } from '../providers/allegro/interceptor';
import { isAmazonHost } from '../providers/amazon/interceptor';
import { isTemuOrderApiUrl, looksLikeTemuOrderResponse } from '../providers/temu/interceptor';

const LOG_PREFIX = '[MPC:main]';

// ─── Provider detection ─────────────────────────────────────

type Provider = 'aliexpress' | 'temu' | 'allegro-pl' | 'allegro-cz' | 'amazon' | 'unknown';

function detectProvider(): Provider {
  const hostname = window.location.hostname;
  if (hostname.includes('aliexpress.com')) return 'aliexpress';
  if (hostname.includes('temu.com')) return 'temu';
  if (hostname.includes('allegro.pl')) return 'allegro-pl';
  if (hostname.includes('allegro.cz')) return 'allegro-cz';
  if (isAmazonHost(hostname)) return 'amazon';
  return 'unknown';
}

const currentProvider = detectProvider();

// ─── Unified URL & payload checks ───────────────────────────

function checkUrl(url: string): boolean {
  if (!url) return false;
  if (currentProvider === 'aliexpress') return isOrderApiUrl(url);
  if (currentProvider === 'temu') return isTemuOrderApiUrl(url);
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return isAllegroOrderApiUrl(url);
  }
  // Amazon does not use JSON APIs — order data is extracted from HTML DOM.
  return false;
}

function containsOrderData(body: unknown): boolean {
  if (currentProvider === 'aliexpress') return looksLikeOrderResponse(body);
  if (currentProvider === 'temu') return looksLikeTemuOrderResponse(body);
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return looksLikeAllegroOrderResponse(body);
  }
  return false;
}

function postOrderData(jsonBody: unknown): void {
  if (!containsOrderData(jsonBody)) {
    return;
  }

  window.postMessage(
    {
      type: WINDOW_MSG_PREFIX,
      action: 'ORDERS_CAPTURED',
      orders: [],
      _rawApiResponse: jsonBody,
      _providerId: currentProvider,
    },
    window.location.origin,
  );
}

function processInterceptedResponse(url: string, body: unknown): void {
  if (!checkUrl(url)) return;
  postOrderData(body);
}

// ─── Response parsing ───────────────────────────────────────

function tryParseResponse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not plain JSON
  }

  // JSONP: callbackName({...})
  const jsonpMatch = text.match(/^\s*\w+\s*\(\s*(\{[\s\S]*\})\s*\)\s*;?\s*$/);
  if (jsonpMatch) {
    try {
      return JSON.parse(jsonpMatch[1]);
    } catch {
      // Not parseable JSONP
    }
  }

  // mtopjsonp format: mtopjsonpN({...})
  const mtopMatch = text.match(/mtopjsonp\d*\s*\(\s*(\{[\s\S]*\})\s*\)\s*;?\s*$/);
  if (mtopMatch) {
    try {
      return JSON.parse(mtopMatch[1]);
    } catch {
      // Not parseable mtopjsonp
    }
  }

  return null;
}

// ─── Patch fetch() ──────────────────────────────────────────

const originalFetch = window.fetch;

window.fetch = async function patchedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await originalFetch.call(this, input, init);

  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (checkUrl(url)) {
      const clone = response.clone();
      clone
        .text()
        .then((text) => {
          const parsed = tryParseResponse(text);
          if (parsed) processInterceptedResponse(url, parsed);
        })
        .catch(() => {});
    }
  } catch {
    // Don't break the page
  }

  return response;
};

// ─── Patch XMLHttpRequest ───────────────────────────────────

const originalXhrOpen = XMLHttpRequest.prototype.open;
const originalXhrSend = XMLHttpRequest.prototype.send;

type TrackedXhr = XMLHttpRequest & { _mpcUrl?: string };

XMLHttpRequest.prototype.open = function patchedOpen(
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null,
): void {
  (this as TrackedXhr)._mpcUrl = typeof url === 'string' ? url : url.href;
  originalXhrOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
};

XMLHttpRequest.prototype.send = function patchedSend(
  body?: Document | XMLHttpRequestBodyInit | null,
): void {
  const xhr = this as TrackedXhr;
  const url = xhr._mpcUrl;

  if (url && checkUrl(url)) {
    xhr.addEventListener('load', () => {
      try {
        let parsed: unknown = null;
        if (xhr.responseType === '' || xhr.responseType === 'text') {
          parsed = tryParseResponse(xhr.responseText);
        } else if (xhr.responseType === 'json') {
          parsed = xhr.response;
        }
        if (parsed) processInterceptedResponse(url, parsed);
      } catch {
        // Silently ignore
      }
    });
  }

  originalXhrSend.call(this, body);
};

// ─── Patch JSONP callbacks (AliExpress order pages only) ────

if (
  currentProvider === 'aliexpress' &&
  window.location.pathname.startsWith('/p/order')
) {
  const hookedCallbacks = new Set<string>();

  function wrapJsonpCallback(key: string): void {
    if (hookedCallbacks.has(key)) return;
    const win = window as unknown as Record<string, unknown>;
    const original = win[key];
    if (typeof original !== 'function') return;

    hookedCallbacks.add(key);
    win[key] = function (this: unknown, ...args: unknown[]) {
      try {
        if (args[0]) {
          postOrderData(args[0]);
        }
      } catch {
        // Don't break
      }
      return (original as (...cbArgs: unknown[]) => unknown).apply(this, args);
    };
  }

  // Strategy 1: Hook Object.defineProperty on window
  const originalDefineProperty = Object.defineProperty;
  Object.defineProperty = function <T>(
    obj: T,
    prop: PropertyKey,
    descriptor: PropertyDescriptor & ThisType<unknown>,
  ): T {
    const result = originalDefineProperty.call(Object, obj, prop, descriptor) as T;

    if (obj === window && typeof prop === 'string' && prop.startsWith('mtopjsonp')) {
      try {
        wrapJsonpCallback(prop);
      } catch {
        // Don't break defineProperty
      }
    }

    return result;
  };

  // Strategy 2: Poll for new JSONP callbacks (fallback)
  function hookJsonpCallbacks(): void {
    const keys = Object.keys(window).filter(
      (k) => k.startsWith('mtopjsonp') && !hookedCallbacks.has(k),
    );
    for (const key of keys) {
      wrapJsonpCallback(key);
    }
  }

  setInterval(hookJsonpCallbacks, 200);
}

// ─── Allegro: proactively fetch first page ──────────────────
// Allegro may serve initial order data via SSR or an early fetch before our patch runs.

if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
  const ALLEGRO_ORDER_PAGE_PATHS_PL = ['/moje-allegro/zakupy/kupione', '/moje-allegro/zakupy/'];
  const ALLEGRO_ORDER_PAGE_PATHS_CZ = ['/moje-allegro/nakupy/historie-nakupu', '/moje-allegro/nakupy/'];

  const orderPagePaths =
    currentProvider === 'allegro-cz'
      ? ALLEGRO_ORDER_PAGE_PATHS_CZ
      : ALLEGRO_ORDER_PAGE_PATHS_PL;

  const isOrderPage = orderPagePaths.some((p) => window.location.pathname.startsWith(p));

  if (isOrderPage) {
    const fetchFirstPage = () => {
      const domain = currentProvider === 'allegro-cz' ? 'allegro.cz' : 'allegro.pl';
      const apiUrl = `https://edge.${domain}/myorder-api/myorders?filter=all&limit=15&offset=0&sort=orderdate&order=DESC`;
      fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.allegro.public.v3+json',
        },
        credentials: 'include',
      }).catch(() => {
        // Auth may not be ready yet or CORS error — ignore silently
      });
    };

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      setTimeout(fetchFirstPage, 2000);
    } else {
      window.addEventListener('DOMContentLoaded', () => {
        setTimeout(fetchFirstPage, 2000);
      });
    }
  }
}

// ─── Notify that interception is active ─────────────────────

window.postMessage(
  {
    type: WINDOW_MSG_PREFIX,
    action: 'COLLECTION_STATUS',
    status: { isCollecting: true, providerId: currentProvider },
  },
  window.location.origin,
);

console.debug(LOG_PREFIX, `Active (provider: ${currentProvider})`);
