import { describe, expect, it } from 'vitest';
import { extractOlxPagination, parseOlxApiResponse } from '@shared/providers/olx/parser';

describe('OLX parser', () => {
  it('parses order-overview/v1/purchases entries with minor-unit prices, UTC dates, and fulfillment attributes', () => {
    const payload = {
      data: {
        entries: [
          {
            id: '7acf9870-96f4-4fed-d6bc-149f91612e40',
            shortId: 'AUT6IWCLSA',
            createdAt: '2025-11-18T12:19:35Z',
            status: {
              name: 'SAFE_DEAL_PAYOUT_REQUESTED',
              tags: ['SAFE_DEAL_PAYOUT_REQUESTED_INPOST'],
              type: 'SUCCESSFUL',
            },
            items: {
              entries: [
                {
                  item: {
                    id: '1038895091',
                    url: 'https://www.olx.pl/d/oferta/sample-cd-CID751-ID18j64r.html',
                    price: { amount: 7500, currency: 'PLN' },
                    title: 'Sample CD Album Set',
                    photoUrl: 'https://ireland.apollo.olxcdn.com:443/v1/files/sample-PL/image;s=800x600',
                  },
                  quantity: 1,
                  totalPrice: { amount: 7500, currency: 'PLN' },
                },
              ],
              totalPrice: { amount: 7500, currency: 'PLN' },
            },
            fulfillment: {
              product: {
                option: {
                  name: 'INPOST',
                  fallback: 'InPost Paczkomat® 24/7',
                },
              },
            },
            seller: {
              companyName: 'Sample Media Store',
            },
          },
          {
            id: '4fccf2fa-daa3-94f3-746d-4cc055c56f0d',
            shortId: 'KMYBK4K3YN',
            createdAt: '2025-09-19T23:30:00Z',
            status: {
              name: 'IN_DELIVERY',
              type: 'IN_PROGRESS',
            },
            items: {
              entries: [
                {
                  item: {
                    id: '1035766858',
                    url: 'https://www.olx.pl/d/oferta/ram-kit-CID99-ID185Yh4.html',
                    price: { amount: 130000, currency: 'PLN' },
                    title: '32GB DDR4 RAM Kit',
                  },
                  quantity: 2,
                  totalPrice: { amount: 130000, currency: 'PLN' },
                },
              ],
            },
            fulfillment: {
              product: {
                deliveryPostingProviders: [{ title: 'DPD Kurier' }],
              },
            },
            seller: {
              username: 'seller_user',
            },
          },
        ],
        criteria: {
          limit: 10,
          offset: 0,
        },
        total: 128,
      },
    };

    const orders = parseOlxApiResponse(payload);
    expect(orders).toHaveLength(2);

    expect(orders[0]).toMatchObject({
      id: 'olx-7acf9870-96f4-4fed-d6bc-149f91612e40-1038895091',
      orderId: 'AUT6IWCLSA',
      orderLineId: '7acf9870-96f4-4fed-d6bc-149f91612e40-0',
      productId: '1038895091',
      title: 'Sample CD Album Set',
      price: '75.00 PLN',
      priceInfo: '75.00 PLN|75|00',
      currency: 'PLN',
      quantity: 1,
      orderDate: 'Nov 18, 2025',
      orderDateIso: '2025-11-18',
      status: 'Completed',
      storeName: 'Sample Media Store',
      storePageUrl: 'https://www.olx.pl',
      productUrl: 'https://www.olx.pl/d/oferta/sample-cd-CID751-ID18j64r.html',
      imageUrl: 'https://ireland.apollo.olxcdn.com:443/v1/files/sample-PL/image;s=800x600',
      attributes: 'InPost Paczkomat® 24/7',
      providerId: 'olx',
    });

    expect(orders[1]).toMatchObject({
      orderId: 'KMYBK4K3YN',
      price: '1300.00 PLN',
      priceInfo: '1300.00 PLN|1300|00',
      quantity: 2,
      orderDateIso: '2025-09-19',
      status: 'In Transit',
      storeName: 'seller_user',
      attributes: 'DPD Kurier',
      providerId: 'olx',
    });
  });

  it('maps OLX status variants cleanly', () => {
    const makeEntry = (name: string, type: string) => ({
      id: name,
      shortId: name,
      createdAt: '2025-10-01T10:00:00Z',
      status: { name, type },
      items: {
        entries: [{ item: { id: '1', title: 'Test' }, quantity: 1 }],
      },
    });

    const parsed = parseOlxApiResponse({
      data: {
        entries: [
          makeEntry('ORDER_CANCELLED', 'CANCELLED'),
          makeEntry('PAYMENT_EXPIRED', 'FAILED'),
          makeEntry('AWAITING_CONFIRMATION', 'IN_PROGRESS'),
          makeEntry('PAYMENT_PENDING', 'IN_PROGRESS'),
        ],
      },
    });

    expect(parsed.map((o) => o.status)).toEqual([
      'Cancelled',
      'Cancelled',
      'Awaiting delivery',
      'Processing',
    ]);
  });

  it('extracts pagination info and handles empty/invalid payloads', () => {
    expect(
      extractOlxPagination({
        data: { entries: [], criteria: { offset: 20, limit: 10 }, total: 128 },
      }),
    ).toEqual({ total: 128, offset: 20, limit: 10 });

    expect(extractOlxPagination(null)).toBeNull();
    expect(parseOlxApiResponse(null)).toEqual([]);
    expect(parseOlxApiResponse({ data: { entries: [] } })).toEqual([]);
  });

  it('derives storePageUrl dynamically for other OLX Europe marketplaces (olx.ro, olx.ua)', () => {
    const orders = parseOlxApiResponse({
      data: {
        entries: [
          {
            id: 'ro-1',
            shortId: 'RO123',
            createdAt: '2025-11-01T10:00:00Z',
            status: { name: 'SAFE_DEAL_PAYOUT_REQUESTED', type: 'SUCCESSFUL' },
            items: {
              entries: [
                {
                  item: {
                    id: '555',
                    url: 'https://www.olx.ro/d/oferta/sample-ID123.html',
                    title: 'Router WiFi',
                    price: { amount: 15000, currency: 'RON' },
                  },
                  quantity: 1,
                },
              ],
            },
            seller: { username: 'VanzatorRO' },
          },
          {
            id: 'ua-1',
            shortId: 'UA456',
            createdAt: '2025-11-02T10:00:00Z',
            status: { name: 'IN_DELIVERY', type: 'IN_PROGRESS' },
            items: {
              entries: [
                {
                  item: {
                    id: '777',
                    url: 'https://www.olx.ua/d/uk/obyavlenie/sample-ID456.html',
                    title: 'Keyboard',
                    price: { amount: 250000, currency: 'UAH' },
                  },
                  quantity: 1,
                },
              ],
            },
            seller: { username: 'SellerUA' },
          },
        ],
      },
    });

    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({
      price: '150.00 RON',
      storePageUrl: 'https://www.olx.ro',
      providerId: 'olx',
    });
    expect(orders[1]).toMatchObject({
      price: '2500.00 UAH',
      storePageUrl: 'https://www.olx.ua',
      providerId: 'olx',
    });
  });
});
