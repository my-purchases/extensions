import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundHandler } from '@shared/background/message-handler';
import type { BrowserAPI, BrowserTab, TabChangeInfo, TabQueryInfo, Unsubscribe } from '@shared/browser/types';
import { initStorage, type StorageAdapter } from '@shared/storage/orders';

class MockStorageAdapter implements StorageAdapter {
  private readonly store = new Map<string, unknown>();

  async get(key: string): Promise<Record<string, unknown>> {
    return { [key]: this.store.get(key) };
  }

  async set(items: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(items)) {
      this.store.set(k, v);
    }
  }

  async remove(key: string): Promise<void> {
    this.store.delete(key);
  }
}

function createMockBrowserAPI(sessionStore = new Map<string, unknown>()): BrowserAPI {
  return {
    queryTabs: vi.fn(async (_q: TabQueryInfo): Promise<BrowserTab[]> => [
      { id: 101, url: 'https://www.aliexpress.com/p/order/index.html', active: true },
    ]),
    createTab: vi.fn(async (url: string) => ({ id: 102, url, active: true })),
    sendTabMessage: vi.fn(async () => ({ success: true })),
    reloadTab: vi.fn(async () => {}),
    onTabUpdated: vi.fn((_cb: (tabId: number, info: TabChangeInfo) => void): Unsubscribe => () => {}),
    setBadgeText: vi.fn(async () => {}),
    setBadgeBackgroundColor: vi.fn(async () => {}),
    sendRuntimeMessage: vi.fn(async () => ({}) as never),
    onRuntimeMessage: vi.fn(() => () => {}),
    onStorageChanged: vi.fn(() => () => {}),
    getSessionValue: async <T>(key: string) => sessionStore.get(key) as T | undefined,
    setSessionValue: async <T>(key: string, value: T) => {
      sessionStore.set(key, value);
    },
    onInstalled: vi.fn(),
  };
}

describe('Background message handler', () => {
  let sessionStore: Map<string, unknown>;
  let api: BrowserAPI;

  beforeEach(() => {
    initStorage(new MockStorageAdapter());
    sessionStore = new Map<string, unknown>();
    api = createMockBrowserAPI(sessionStore);
  });

  it('routes raw API responses to provider parser and updates badge', async () => {
    const handler = createBackgroundHandler(api);

    const res = await handler.handleMessage({
      type: 'ORDERS_CAPTURED',
      orders: [],
      _providerId: 'temu',
      _rawApiResponse: {
        view_orders: [
          {
            parent_order_sn: 'PO-1',
            parent_order_time: 1717977600,
            status_prompt: 'Completed',
            price_desc: { currency: 'USD', display_amount: '12.99', display_amount_with_symbol: '$12.99' },
            order_list: [
              {
                order_sn: 'S-1',
                order_goods: { goods_name: 'Temu Gadget', goods_id: 10, sku_id: 20 },
              },
            ],
          },
        ],
      },
    });

    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.orders).toHaveLength(1);
      expect(res.orders?.[0].providerId).toBe('temu');
    }
    expect(api.setBadgeText).toHaveBeenCalledWith('1');
  });

  it('filters GET_ORDERS by providerId array, search, status, and date range', async () => {
    const handler = createBackgroundHandler(api);

    await handler.handleMessage({
      type: 'ORDERS_CAPTURED',
      _providerId: 'allegro-pl',
      orders: [
        {
          id: 'pl-1',
          orderId: 'pl-1',
          orderLineId: 'pl-1',
          productId: 'p1',
          skuId: 's1',
          title: 'Laptop Stand',
          price: '50 PLN',
          priceInfo: '50 PLN|50|00',
          currency: 'PLN',
          quantity: 1,
          orderDate: '2026-02-01',
          orderDateIso: '2026-02-01',
          status: 'Completed',
          storeName: 'TechShop',
          storePageUrl: '',
          productUrl: '',
          imageUrl: '',
          attributes: '',
          timestamp: 1,
          ignoreExport: false,
          tags: [],
          providerId: 'allegro-pl',
        },
        {
          id: 'cz-1',
          orderId: 'cz-1',
          orderLineId: 'cz-1',
          productId: 'p2',
          skuId: 's2',
          title: 'Mouse Pad',
          price: '200 CZK',
          priceInfo: '200 CZK|200|00',
          currency: 'CZK',
          quantity: 1,
          orderDate: '2026-01-01',
          orderDateIso: '2026-01-01',
          status: 'In Transit',
          storeName: 'OfficeCZ',
          storePageUrl: '',
          productUrl: '',
          imageUrl: '',
          attributes: '',
          timestamp: 1,
          ignoreExport: false,
          tags: [],
          providerId: 'allegro-cz',
        },
      ],
    });

    const filtered = await handler.handleMessage({
      type: 'GET_ORDERS',
      filters: {
        providerId: ['allegro-pl', 'allegro-cz'],
        search: 'laptop',
        status: 'Completed',
        dateFrom: '2026-01-15',
      },
    });

    expect(filtered.success).toBe(true);
    if (filtered.success) {
      expect(filtered.orders).toHaveLength(1);
      expect(filtered.orders?.[0].id).toBe('pl-1');
    }
  });

  it('persists autoCollectState in session storage across MV3 service worker restarts', async () => {
    const handler1 = createBackgroundHandler(api);

    const startRes = await handler1.handleMessage({ type: 'START_AUTO_COLLECT' });
    expect(startRes.success).toBe(true);

    await handler1.handleMessage({
      type: 'AUTO_COLLECT_PROGRESS',
      page: 3,
      totalOrders: 0,
      done: false,
    });

    // Simulate MV3 Service Worker waking up in a fresh instance with the same session storage
    const handler2 = createBackgroundHandler(createMockBrowserAPI(sessionStore));
    const statusRes = await handler2.handleMessage({ type: 'AUTO_COLLECT_STATUS' });

    expect(statusRes.success).toBe(true);
    if (statusRes.success) {
      expect(statusRes.autoCollect).toMatchObject({
        isRunning: true,
        currentPage: 3,
      });
    }
  });

  it('routes OLX raw API responses and prefers an active OLX tab in findOrderTab', async () => {
    const multiTabApi = createMockBrowserAPI(sessionStore);
    multiTabApi.queryTabs = vi.fn(async (query: TabQueryInfo): Promise<BrowserTab[]> => {
      const urls = Array.isArray(query.url) ? query.url : [query.url ?? ''];
      if (urls.some((u) => u.includes('aliexpress.com'))) {
        return [{ id: 101, url: 'https://www.aliexpress.com/p/order/index.html', active: false }];
      }
      if (urls.some((u) => u.includes('olx.pl'))) {
        return [{ id: 202, url: 'https://www.olx.pl/myaccount/delivery/buyer/?my_ads=1', active: true }];
      }
      return [];
    });

    const handler = createBackgroundHandler(multiTabApi);

    const captureRes = await handler.handleMessage({
      type: 'ORDERS_CAPTURED',
      orders: [],
      _providerId: 'olx',
      _rawApiResponse: {
        data: {
          entries: [
            {
              id: 'olx-uuid-1',
              shortId: 'AUT6IWCLSA',
              createdAt: '2025-11-18T12:19:35Z',
              status: { name: 'SAFE_DEAL_PAYOUT_REQUESTED', type: 'SUCCESSFUL' },
              items: {
                entries: [
                  {
                    item: { id: '1038895091', title: 'Morcheeba CD', price: { amount: 7500, currency: 'PLN' } },
                    quantity: 1,
                    totalPrice: { amount: 7500, currency: 'PLN' },
                  },
                ],
              },
              seller: { username: 'SellerPL' },
            },
          ],
          total: 1,
        },
      },
    });

    expect(captureRes.success).toBe(true);
    if (captureRes.success) {
      expect(captureRes.orders).toHaveLength(1);
      expect(captureRes.orders?.[0]).toMatchObject({
        orderId: 'AUT6IWCLSA',
        price: '75.00 PLN',
        providerId: 'olx',
      });
    }
    expect(multiTabApi.setBadgeText).toHaveBeenCalledWith('1');

    const startRes = await handler.handleMessage({ type: 'START_AUTO_COLLECT' });
    expect(startRes.success).toBe(true);
    expect(multiTabApi.sendTabMessage).toHaveBeenCalledWith(202, { type: 'START_AUTO_COLLECT' });
  });

  it('routes Vinted raw API responses with regional origin and targets active Vinted tab', async () => {
    const vintedTabApi = createMockBrowserAPI(sessionStore);
    vintedTabApi.queryTabs = vi.fn(async (query: TabQueryInfo): Promise<BrowserTab[]> => {
      const urls = Array.isArray(query.url) ? query.url : [query.url ?? ''];
      if (urls.some((u) => u.includes('vinted.pl'))) {
        return [{ id: 303, url: 'https://www.vinted.pl/my_orders?order_type=purchased', active: true }];
      }
      return [];
    });

    const handler = createBackgroundHandler(vintedTabApi);

    const captureRes = await handler.handleMessage({
      type: 'ORDERS_CAPTURED',
      orders: [],
      _providerId: 'vinted',
      _origin: 'https://www.vinted.pl',
      _rawApiResponse: {
        my_orders: [
          {
            conversation_id: '01a280c6-9a5e-7c32-8df9-2c1a0568132b',
            date: '2026-12-16T21:37:19Z',
            escrow_order_id: 25357694336,
            escrow_order_uuid: '01a280c9-d6a6-7663-8271-f7480048e78f',
            price: { amount: '149.90', currency_code: 'PLN' },
            status: 'Płatność powiodła się.',
            title: 'Wool Blanket',
            transaction_id: 25357694336,
            transaction_user_status: 'waiting',
          },
        ],
        pagination: { current_page: 1, total_pages: 1, total_entries: 1, per_page: 20 },
      },
    });

    expect(captureRes.success).toBe(true);
    if (captureRes.success) {
      expect(captureRes.orders).toHaveLength(1);
      expect(captureRes.orders?.[0]).toMatchObject({
        orderId: '25357694336',
        price: '149.90 PLN',
        productUrl: 'https://www.vinted.pl/inbox/01a280c6-9a5e-7c32-8df9-2c1a0568132b',
        providerId: 'vinted',
      });
    }

    const startRes = await handler.handleMessage({ type: 'START_AUTO_COLLECT' });
    expect(startRes.success).toBe(true);
    expect(vintedTabApi.sendTabMessage).toHaveBeenCalledWith(303, { type: 'START_AUTO_COLLECT' });
  });
});
