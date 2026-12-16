/**
 * Isolated-world content script.
 * Runs in the extension's isolated context (world: "ISOLATED").
 * - Bridges window.postMessage from main-world to chrome.runtime.sendMessage
 * - Handles auto-collect: finds and clicks the pagination/"View orders" button
 * - Amazon-specific: parses live DOM and iterates years/pages via fetch() + DOMParser
 */

import { AMAZON_ORDERS_PER_PAGE } from '../constants';
import { type RuntimeMessage, WINDOW_MSG_PREFIX } from '../messages';
import {
  buildAmazonOrderUrl,
  getAmazonDomain,
  isAmazonHost,
  isAmazonOrderPage,
} from '../providers/amazon/interceptor';
import { isOlxHost } from '../providers/olx/interceptor';
import { isVintedHost } from '../providers/vinted/interceptor';
import {
  extractNextPageUrl,
  extractTotalOrderCount,
  parseAmazonOrdersHtml,
} from '../providers/amazon/parser';

const LOG_PREFIX = '[MPC:isolated]';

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

// ─── Safe runtime messaging ─────────────────────────────────

function safeSendMessage(
  message: RuntimeMessage & { _rawApiResponse?: unknown; _providerId?: string; _origin?: string },
): void {
  try {
    const maybePromise = chrome.runtime.sendMessage(message) as Promise<unknown> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Ignore errors when SW is asleep or extension was reloaded
      });
    }
  } catch (err) {
    console.debug(LOG_PREFIX, 'Failed to send message:', err);
  }
}

// ─── Bridge: main-world → service-worker ────────────────────

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || event.origin !== window.location.origin) return;

  const data = event.data;
  if (!data || data.type !== WINDOW_MSG_PREFIX) return;

  if (data.action === 'ORDERS_CAPTURED') {
    safeSendMessage({
      type: 'ORDERS_CAPTURED',
      orders: data.orders ?? [],
      _rawApiResponse: data._rawApiResponse,
      _providerId: data._providerId || currentProvider,
      _origin: data._origin || window.location.origin,
    });
  } else if (data.action === 'COLLECTION_STATUS') {
    safeSendMessage({
      type: 'COLLECTION_STATUS',
      status: data.status,
    });
  }
});

// ─── Auto-collect: pagination automation ────────────────────

let autoCollectRunning = false;
let autoCollectPage = 0;

// ─── AliExpress selectors ───────────────────────────────────

const ALIEXPRESS_LOAD_MORE_SELECTORS = [
  '.order-more button',
  '.order-more .comet-btn',
  'div[data-pl="order_more"] button',
  '.comet-pagination-next:not(.comet-pagination-disabled)',
  '.comet-pagination-next:not(.comet-pagination-disabled) button',
];

const ALIEXPRESS_LOAD_MORE_TEXTS = ['View orders', 'Load more', 'Show more'];

// ─── Temu selectors ─────────────────────────────────────────

const TEMU_LOAD_MORE_SELECTORS = [
  '[class*="loadMore"]',
  '[class*="load-more"]',
  '[class*="LoadMore"]',
  '[class*="pagination"] button:last-child',
  '[class*="Pagination"] button:last-child',
  'button[class*="next"]',
  'button[class*="Next"]',
  'a[class*="next"]',
  'a[class*="Next"]',
  '.pagination .next:not(.disabled)',
  '.pagination-next:not(.disabled)',
];

const TEMU_LOAD_MORE_TEXTS = ['Load more', 'Show more', 'View more', 'See more', 'Next', 'Next page'];

// ─── Allegro selectors ──────────────────────────────────────

const ALLEGRO_LOAD_MORE_SELECTORS = [
  '[data-role="load-more"]',
  '[data-testid="load-more"]',
  'button[class*="loadMore"]',
  'button[class*="load-more"]',
  '[data-role="pagination-next"]',
  '[data-testid="pagination-next"]',
  'a[class*="pagination"][class*="next"]',
  'button[class*="pagination"][class*="next"]',
  'a[rel="next"]',
  'button[aria-label="next"]',
  'button[aria-label="następna"]',
  'button[aria-label="další"]',
];

const ALLEGRO_LOAD_MORE_TEXTS = [
  'Pokaż więcej',
  'Zobrazit více',
  'Show more',
  'Load more',
  'Następna',
  'Další',
  'Next',
];

// ─── Provider-aware selectors ───────────────────────────────

function getLoadMoreSelectors(): string[] {
  if (currentProvider === 'temu') return TEMU_LOAD_MORE_SELECTORS;
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return ALLEGRO_LOAD_MORE_SELECTORS;
  }
  return ALIEXPRESS_LOAD_MORE_SELECTORS;
}

function getLoadMoreTexts(): string[] {
  if (currentProvider === 'temu') return TEMU_LOAD_MORE_TEXTS;
  if (currentProvider === 'allegro-pl' || currentProvider === 'allegro-cz') {
    return ALLEGRO_LOAD_MORE_TEXTS;
  }
  return ALIEXPRESS_LOAD_MORE_TEXTS;
}

function findNextPageButton(): HTMLElement | null {
  const selectors = getLoadMoreSelectors();
  const texts = getLoadMoreTexts();

  for (const selector of selectors) {
    try {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && isVisible(el) && !isDisabled(el)) {
        return el;
      }
    } catch {
      // Invalid selector — skip
    }
  }

  const buttons = document.querySelectorAll<HTMLElement>('button, a[role="button"]');
  for (const btn of buttons) {
    const text = btn.textContent?.trim() || '';
    if (texts.some((t) => text.includes(t)) && isVisible(btn) && !isDisabled(btn)) {
      return btn;
    }
  }

  return null;
}

function isVisible(el: HTMLElement): boolean {
  if (!el.offsetParent && el.style.position !== 'fixed') return false;
  const style = getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function isDisabled(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled')) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.classList.contains('comet-pagination-disabled')) return true;
  if (el.classList.contains('disabled')) return true;
  const parent = el.closest('[class*="pagination"]');
  if (parent?.classList.contains('comet-pagination-disabled')) return true;
  return false;
}

function waitForDataLoad(timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    let resolved = false;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === WINDOW_MSG_PREFIX && event.data?.action === 'ORDERS_CAPTURED') {
        if (!resolved) {
          resolved = true;
          window.removeEventListener('message', onMessage);
          setTimeout(() => resolve(true), 500);
        }
      }
    };

    window.addEventListener('message', onMessage);

    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        window.removeEventListener('message', onMessage);
        resolve(false);
      }
    }, timeoutMs);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Standard auto-collect (AliExpress, Temu, Allegro) ──────

async function runAutoCollectStandard(): Promise<void> {
  while (autoCollectRunning) {
    autoCollectPage++;

    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    await sleep(1000);

    const loadMoreBtn = findNextPageButton();
    if (!loadMoreBtn) {
      reportProgress(autoCollectPage - 1, true);
      break;
    }

    loadMoreBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(500);
    loadMoreBtn.click();

    await waitForDataLoad(8000);
    reportProgress(autoCollectPage, false);

    await sleep(2000);
  }
}

// ─── Amazon auto-collect (year iteration + fetch pagination) ─

const AMAZON_MIN_YEAR = 2005;
const AMAZON_MAX_EMPTY_YEARS = 2;

function getAmazonBaseUrl(): string {
  return `${window.location.protocol}//${window.location.host}`;
}

function getAmazonDomainForParser(): string {
  return getAmazonDomain(window.location.hostname) ?? window.location.hostname;
}

async function fetchAmazonPage(url: string): Promise<string> {
  const fetchUrl = new URL(url);
  fetchUrl.searchParams.set('disableCsd', 'missing-library');

  const response = await fetch(fetchUrl.toString(), {
    credentials: 'include',
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }
  return response.text();
}

function parseAndSendAmazonOrders(html: string, domain: string): number {
  const orders = parseAmazonOrdersHtml(html, domain);

  if (orders.length === 0) {
    console.debug(LOG_PREFIX, 'Amazon: no orders parsed from HTML');
    return 0;
  }

  console.debug(LOG_PREFIX, `Amazon: parsed ${orders.length} order items`);

  safeSendMessage({
    type: 'ORDERS_CAPTURED',
    orders,
    _providerId: 'amazon',
  });

  return orders.length;
}

async function runAutoCollectAmazon(): Promise<void> {
  const baseUrl = getAmazonBaseUrl();
  const domain = getAmazonDomainForParser();
  const currentYear = new Date().getFullYear();
  let consecutiveEmptyYears = 0;
  let totalPagesProcessed = 0;

  console.debug(
    LOG_PREFIX,
    `Amazon auto-collect starting. Base URL: ${baseUrl}, Years: ${currentYear} → ${AMAZON_MIN_YEAR}`,
  );

  const currentPageOrders = parseAndSendAmazonOrders(document.documentElement.outerHTML, domain);
  if (currentPageOrders > 0) {
    totalPagesProcessed++;
    reportProgress(totalPagesProcessed, false);
  }

  for (let year = currentYear; year >= AMAZON_MIN_YEAR && autoCollectRunning; year--) {
    console.debug(LOG_PREFIX, `Amazon: collecting year ${year}...`);

    const firstPageUrl = buildAmazonOrderUrl(baseUrl, year, 0);

    let html: string;
    try {
      html = await fetchAmazonPage(firstPageUrl);
    } catch (err) {
      console.error(LOG_PREFIX, `Amazon: failed to fetch year ${year}:`, err);
      continue;
    }

    await sleep(500);

    const totalOrders = extractTotalOrderCount(html);
    const ordersOnPage = parseAndSendAmazonOrders(html, domain);

    if (ordersOnPage === 0 && totalOrders === 0) {
      consecutiveEmptyYears++;
      if (consecutiveEmptyYears >= AMAZON_MAX_EMPTY_YEARS) {
        console.debug(LOG_PREFIX, `Amazon: ${AMAZON_MAX_EMPTY_YEARS} consecutive empty years, stopping.`);
        break;
      }
      continue;
    }

    consecutiveEmptyYears = 0;
    totalPagesProcessed++;
    reportProgress(totalPagesProcessed, false);

    if (totalOrders > AMAZON_ORDERS_PER_PAGE) {
      let startIndex = AMAZON_ORDERS_PER_PAGE;

      while (startIndex < totalOrders && autoCollectRunning) {
        const pageUrl = buildAmazonOrderUrl(baseUrl, year, startIndex);

        try {
          const pageHtml = await fetchAmazonPage(pageUrl);
          const pageOrders = parseAndSendAmazonOrders(pageHtml, domain);

          if (pageOrders === 0) break;

          totalPagesProcessed++;
          reportProgress(totalPagesProcessed, false);

          if (extractNextPageUrl(pageHtml) === null) break;
        } catch (err) {
          console.error(LOG_PREFIX, `Amazon: failed to fetch page startIndex=${startIndex}:`, err);
          break;
        }

        startIndex += AMAZON_ORDERS_PER_PAGE;
        await sleep(1500);
      }
    }

    await sleep(1000);
  }

  reportProgress(totalPagesProcessed, true);
  console.debug(LOG_PREFIX, `Amazon auto-collect finished. Total pages processed: ${totalPagesProcessed}`);
}

// ─── OLX auto-collect (API pagination in main world) ────────

function runAutoCollectOlx(): Promise<void> {
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== WINDOW_MSG_PREFIX || data.action !== 'OLX_COLLECT_PROGRESS') {
        return;
      }

      if (typeof data.page === 'number') {
        autoCollectPage = data.page;
      }
      const done = Boolean(data.done);
      reportProgress(autoCollectPage, done, data.error as string | undefined);

      if (done) {
        window.removeEventListener('message', onMessage);
        resolve();
      }
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'START_OLX_COLLECT',
      },
      window.location.origin,
    );
  });
}

// ─── Vinted auto-collect (API pagination in main world) ─────

function runAutoCollectVinted(): Promise<void> {
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== WINDOW_MSG_PREFIX || data.action !== 'VINTED_COLLECT_PROGRESS') {
        return;
      }

      if (typeof data.page === 'number') {
        autoCollectPage = data.page;
      }
      const done = Boolean(data.done);
      reportProgress(autoCollectPage, done, data.error as string | undefined);

      if (done) {
        window.removeEventListener('message', onMessage);
        resolve();
      }
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'START_VINTED_COLLECT',
      },
      window.location.origin,
    );
  });
}

// ─── Unified auto-collect entry point ───────────────────────

async function runAutoCollect(): Promise<void> {
  autoCollectRunning = true;
  autoCollectPage = 0;
  reportProgress(0, false);

  if (currentProvider === 'amazon') {
    await runAutoCollectAmazon();
  } else if (currentProvider === 'olx') {
    await runAutoCollectOlx();
  } else if (currentProvider === 'vinted') {
    await runAutoCollectVinted();
  } else {
    await runAutoCollectStandard();
  }

  autoCollectRunning = false;
}

function stopAutoCollect(): void {
  autoCollectRunning = false;
  if (currentProvider === 'olx') {
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'STOP_OLX_COLLECT',
      },
      window.location.origin,
    );
  } else if (currentProvider === 'vinted') {
    window.postMessage(
      {
        type: WINDOW_MSG_PREFIX,
        action: 'STOP_VINTED_COLLECT',
      },
      window.location.origin,
    );
  }
}

function reportProgress(page: number, done: boolean, error?: string): void {
  safeSendMessage({
    type: 'AUTO_COLLECT_PROGRESS',
    page,
    totalOrders: 0,
    done,
    error,
  });
}

// ─── Amazon: auto-parse on page load ────────────────────────

if (currentProvider === 'amazon' && isAmazonOrderPage(window.location.pathname)) {
  const parseCurrentPage = () => {
    const domain = getAmazonDomainForParser();
    const html = document.documentElement.outerHTML;
    const count = parseAndSendAmazonOrders(html, domain);
    console.debug(LOG_PREFIX, `Amazon: auto-parsed ${count} orders from current page.`);
  };

  if (document.readyState === 'complete') {
    setTimeout(parseCurrentPage, 1000);
  } else {
    window.addEventListener('load', () => {
      setTimeout(parseCurrentPage, 1000);
    });
  }
}

// ─── Listen for messages from service-worker / popup ────────

chrome.runtime.onMessage.addListener(
  (
    message: RuntimeMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => {
    if (message.type === 'START_AUTO_COLLECT') {
      if (autoCollectRunning) {
        sendResponse({ success: false, error: 'Already running' });
        return;
      }
      runAutoCollect().catch((err) => {
        console.error(LOG_PREFIX, 'Auto-collect error:', err);
        reportProgress(autoCollectPage, true, String(err));
      });
      sendResponse({ success: true });
    } else if (message.type === 'STOP_AUTO_COLLECT') {
      stopAutoCollect();
      sendResponse({ success: true });
    } else if (message.type === 'AUTO_COLLECT_STATUS') {
      sendResponse({
        success: true,
        autoCollect: {
          isRunning: autoCollectRunning,
          currentPage: autoCollectPage,
        },
      });
    }
  },
);
