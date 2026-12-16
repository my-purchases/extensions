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
import { isOlxHost, isOlxOrderApiUrl, looksLikeOlxOrderResponse } from '../providers/olx/interceptor';
import { extractOlxPagination } from '../providers/olx/parser';
import { isTemuOrderApiUrl, looksLikeTemuOrderResponse } from '../providers/temu/interceptor';
import {
  getVintedApiBaseUrl,
  isVintedHost,
  isVintedOrderApiUrl,
  looksLikeVintedOrderResponse,
} from '../providers/vinted/interceptor';
import { extractVintedPagination } from '../providers/vinted/parser';

const LOG_PREFIX = '[MPC:main]';

// ─── Provider detection ─────────────────────────────────────

type Provider = 'aliexpress' | 'temu' | 'allegro-pl' | 'allegro-cz' | 'amazon' | 'olx' | 'vinted' | 'unknown';

function detectProvider(): Provider {
  const hostname = window.location.hostname;
  if (hostname.includes('aliexpress.com')) return 'aliexpress';
  if (hostname.includes('temu.com')) return 'temu';
  if (hostname.includes('allegro.pl')) return 'allegro-pl';
  if (hostname.includes('allegro.cz')) return 'allegro-cz';
  if (isOlxHost(hostname)) return 'olx';
  if (isVintedHost(hostname)) return 'vinted';
  if (isAmazonHost(hostname)) return 'amazon';
  return 'unknown';
}

const currentProvider = detectProvider();

// ─── OLX request template state (for API-based auto-collect) ─

interface OlxCapturedRequest {
  url: string;
  headers: Record<string, string>;
  credentials: RequestCredentials;
  limit: number;
  total: number | null;
}

let olxCapturedRequest: OlxCapturedRequest | null = null;
let olxCollectRunning = false;

function headersToRecord(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;

  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      out[key] = value;
    }
  } else {
    for (const [key, value] of Object.entries(headersInit)) {
      if (typeof value === 'string') {
        out[key] = value;
      }
    }
  }
  return out;
}

function captureOlxRequest(
  url: string,
  headers: Record<string, string>,
  credentials: RequestCredentials,
): void {
  if (currentProvider !== 'olx') return;
  try {
    const u = new URL(url.startsWith('//') ? `https:${url}` : url, window.location.origin);
    const limitParam = Number.parseInt(u.searchParams.get('limit') || '10', 10);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 10;

    olxCapturedRequest = {
      url: u.toString(),
      headers: { ...headers },
      credentials,
      limit,
      total: olxCapturedRequest?.total ?? null,
    };
  } catch {
    // Ignore malformed URLs
  }
}

// ─── Unified URL & payload checks ───────────────────────────

function checkUrl(url: string): boolean {
  if (!url) return false;
  if (currentProvider === 'aliexpress') return isOrderApiUrl(url);
  if (currentProvider === 'temu') return isTemuOrderApiUrl(url);
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return isAllegroOrderApiUrl(url);
  }
  if (currentProvider === 'olx') return isOlxOrderApiUrl(url);
  if (currentProvider === 'vinted') return isVintedOrderApiUrl(url);
  // Amazon does not use JSON APIs — order data is extracted from HTML DOM.
  return false;
}

function containsOrderData(body: unknown): boolean {
  if (currentProvider === 'aliexpress') return looksLikeOrderResponse(body);
  if (currentProvider === 'temu') return looksLikeTemuOrderResponse(body);
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return looksLikeAllegroOrderResponse(body);
  }
  if (currentProvider === 'olx') return looksLikeOlxOrderResponse(body);
  if (currentProvider === 'vinted') return looksLikeVintedOrderResponse(body);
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
      _origin: window.location.origin,
    },
    window.location.origin,
  );
}

function processInterceptedResponse(url: string, body: unknown): void {
  if (!checkUrl(url)) return;

  if (currentProvider === 'olx') {
    const pagination = extractOlxPagination(body);
    if (pagination && olxCapturedRequest) {
      olxCapturedRequest.total = pagination.total;
      olxCapturedRequest.limit = pagination.limit;
    }
  }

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
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  if (currentProvider === 'olx' && checkUrl(url)) {
    try {
      const reqHeaders =
        init?.headers ?? (input instanceof Request ? input.headers : undefined);
      const credentials =
        init?.credentials ?? (input instanceof Request ? input.credentials : 'include');
      captureOlxRequest(url, headersToRecord(reqHeaders), credentials);
    } catch {
      // Ignore header extraction errors
    }
  }

  const response = await originalFetch.call(this, input, init);

  try {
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
const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
const originalXhrSend = XMLHttpRequest.prototype.send;

type TrackedXhr = XMLHttpRequest & {
  _mpcUrl?: string;
  _mpcHeaders?: Record<string, string>;
};

XMLHttpRequest.prototype.open = function patchedOpen(
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null,
): void {
  const tracked = this as TrackedXhr;
  tracked._mpcUrl = typeof url === 'string' ? url : url.href;
  tracked._mpcHeaders = {};
  originalXhrOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
};

XMLHttpRequest.prototype.setRequestHeader = function patchedSetRequestHeader(
  name: string,
  value: string,
): void {
  const tracked = this as TrackedXhr;
  if (tracked._mpcHeaders) {
    tracked._mpcHeaders[name] = value;
  }
  originalXhrSetRequestHeader.call(this, name, value);
};

XMLHttpRequest.prototype.send = function patchedSend(
  body?: Document | XMLHttpRequestBodyInit | null,
): void {
  const xhr = this as TrackedXhr;
  const url = xhr._mpcUrl;

  if (url && checkUrl(url)) {
    if (currentProvider === 'olx') {
      captureOlxRequest(
        url,
        xhr._mpcHeaders ?? {},
        xhr.withCredentials ? 'include' : 'same-origin',
      );
    }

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

// ─── OLX: API-based auto-collect loop ───────────────────────

if (currentProvider === 'olx') {
  const postOlxProgress = (page: number, done: boolean, error?: string) => {
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'OLX_COLLECT_PROGRESS',
        page,
        done,
        error,
      },
      window.location.origin,
    );
  };

  const runOlxCollect = async () => {
    if (!olxCapturedRequest) {
      postOlxProgress(
        0,
        true,
        'Refresh the OLX purchases page first so the extension can detect your session, then click Collect All again.',
      );
      return;
    }

    olxCollectRunning = true;
    let page = 0;
    let offset = 0;
    const limit = olxCapturedRequest.limit || 10;
    let total = olxCapturedRequest.total;

    try {
      while (olxCollectRunning) {
        const reqUrl = new URL(olxCapturedRequest.url);
        reqUrl.searchParams.set('offset', String(offset));
        reqUrl.searchParams.set('limit', String(limit));

        const res = await originalFetch.call(window, reqUrl.toString(), {
          method: 'GET',
          headers: olxCapturedRequest.headers,
          credentials: olxCapturedRequest.credentials,
        });

        if (!res.ok) {
          postOlxProgress(page, true, `HTTP ${res.status}`);
          olxCollectRunning = false;
          return;
        }

        const json = (await res.json()) as { data?: { entries?: unknown[] } };
        if (!looksLikeOlxOrderResponse(json)) {
          break;
        }

        const pagination = extractOlxPagination(json);
        if (pagination) {
          total = pagination.total;
        }

        const entriesCount = json.data?.entries?.length ?? 0;
        if (entriesCount > 0) {
          postOrderData(json);
        }

        page++;
        postOlxProgress(page, false);

        offset += limit;
        if (entriesCount === 0 || (total !== null && offset >= total)) {
          break;
        }

        await new Promise((r) => setTimeout(r, 600));
      }

      postOlxProgress(page, true);
    } catch (err) {
      postOlxProgress(page, true, String(err));
    } finally {
      olxCollectRunning = false;
    }
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== WINDOW_MSG_PREFIX) return;

    if (data.action === 'START_OLX_COLLECT') {
      if (!olxCollectRunning) {
        runOlxCollect();
      }
    } else if (data.action === 'STOP_OLX_COLLECT') {
      olxCollectRunning = false;
    }
  });
}

// ─── Vinted: proactive fetch + API-based auto-collect ───────

if (currentProvider === 'vinted') {
  let vintedCollectRunning = false;

  const buildVintedHeaders = (): Record<string, string> => {
    const locale =
      document.querySelector('meta[name="iso-locale"]')?.getAttribute('content') ||
      document.documentElement.lang ||
      'en-GB';
    return {
      Accept: 'application/json',
      Platform: 'web',
      Locale: locale,
      'X-Next-App': 'marketplace-web',
    };
  };

  const fetchVintedPage = (page: number, perPage = 20): Promise<Response> => {
    const baseUrl = getVintedApiBaseUrl(window.location.hostname);
    const apiUrl = `${baseUrl}/escrow-orders/api/v2/current-user/escrow-orders?page=${page}&per_page=${perPage}&type=purchased`;
    return originalFetch.call(window, apiUrl, {
      method: 'GET',
      headers: buildVintedHeaders(),
      credentials: 'include',
    });
  };

  const postVintedProgress = (page: number, done: boolean, error?: string) => {
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'VINTED_COLLECT_PROGRESS',
        page,
        done,
        error,
      },
      window.location.origin,
    );
  };

  if (window.location.pathname.startsWith('/my_orders')) {
    const fetchFirstPage = async () => {
      try {
        const res = await fetchVintedPage(1);
        if (!res.ok) return;
        const json = await res.json();
        if (looksLikeVintedOrderResponse(json)) {
          postOrderData(json);
        }
      } catch {
        // Auth or network may not be ready yet — ignore silently
      }
    };

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      setTimeout(fetchFirstPage, 1500);
    } else {
      window.addEventListener('DOMContentLoaded', () => {
        setTimeout(fetchFirstPage, 1500);
      });
    }
  }

  const runVintedCollect = async () => {
    vintedCollectRunning = true;
    let page = 0;
    let totalPages: number | null = null;

    try {
      while (vintedCollectRunning) {
        const nextPage = page + 1;
        const res = await fetchVintedPage(nextPage);

        if (!res.ok) {
          postVintedProgress(page, true, `HTTP ${res.status}`);
          vintedCollectRunning = false;
          return;
        }

        const json = (await res.json()) as { my_orders?: unknown[] };
        if (!looksLikeVintedOrderResponse(json)) {
          break;
        }

        const pagination = extractVintedPagination(json);
        if (pagination) {
          totalPages = pagination.totalPages;
        }

        const entriesCount = json.my_orders?.length ?? 0;
        if (entriesCount > 0) {
          postOrderData(json);
        }

        page = nextPage;
        postVintedProgress(page, false);

        if (entriesCount === 0 || (totalPages !== null && page >= totalPages)) {
          break;
        }

        await new Promise((r) => setTimeout(r, 600));
      }

      postVintedProgress(page, true);
    } catch (err) {
      postVintedProgress(page, true, String(err));
    } finally {
      vintedCollectRunning = false;
    }
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== WINDOW_MSG_PREFIX) return;

    if (data.action === 'START_VINTED_COLLECT') {
      if (!vintedCollectRunning) {
        runVintedCollect();
      }
    } else if (data.action === 'STOP_VINTED_COLLECT') {
      vintedCollectRunning = false;
    }
  });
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
