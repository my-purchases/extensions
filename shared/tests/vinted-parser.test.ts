import { describe, expect, it } from 'vitest';
import { extractVintedPagination, parseVintedApiResponse } from '@shared/providers/vinted/parser';

describe('Vinted parser', () => {
  it('parses my_orders entries with prices, UTC dates, inbox links, and regional origin', () => {
    const payload = {
      my_orders: [
        {
          conversation_id: '01a280c6-9a5e-7c32-8df9-2c1a0568132b',
          date: '2026-12-16T21:37:19Z',
          escrow_order_id: 25357694336,
          escrow_order_uuid: '01a280c9-d6a6-7663-8271-f7480048e78f',
          kind: 'item',
          photo_url: 'https://images1.vinted.net/t/sample/image.jpeg',
          price: { amount: '149.90', currency_code: 'PLN' },
          status: 'Płatność powiodła się.',
          title: 'Wool Blanket',
          transaction_id: 25357694336,
          transaction_user_status: 'waiting',
        },
        {
          conversation_id: '01b00000-0000-0000-0000-000000000001',
          date: '2026-11-05T10:15:00Z',
          escrow_order_id: 987654321,
          escrow_order_uuid: 'uuid-de-2',
          photo_url: 'https://images1.vinted.net/t/sample/jacket.jpeg',
          price: { amount: '45.00', currency_code: 'EUR' },
          status: 'Transaktion abgeschlossen',
          title: 'Vintage Jacket',
          transaction_id: 987654321,
          transaction_user_status: 'completed',
        },
      ],
      pagination: {
        current_page: 1,
        per_page: 20,
        total_entries: 2,
        total_pages: 1,
      },
    };

    const plOrders = parseVintedApiResponse(payload, 'https://www.vinted.pl');
    expect(plOrders).toHaveLength(2);

    expect(plOrders[0]).toMatchObject({
      id: 'vinted-25357694336',
      orderId: '25357694336',
      orderLineId: '25357694336',
      productId: '25357694336',
      skuId: '01a280c9-d6a6-7663-8271-f7480048e78f',
      title: 'Wool Blanket',
      price: '149.90 PLN',
      priceInfo: '149.90 PLN|149|90',
      currency: 'PLN',
      quantity: 1,
      orderDate: 'Dec 16, 2026',
      orderDateIso: '2026-12-16',
      status: 'Processing',
      storeName: 'Vinted',
      storePageUrl: 'https://www.vinted.pl',
      productUrl: 'https://www.vinted.pl/inbox/01a280c6-9a5e-7c32-8df9-2c1a0568132b',
      imageUrl: 'https://images1.vinted.net/t/sample/image.jpeg',
      attributes: 'Płatność powiodła się.',
      providerId: 'vinted',
    });

    const deOrders = parseVintedApiResponse(payload, 'https://www.vinted.de');
    expect(deOrders[1]).toMatchObject({
      price: '45.00 EUR',
      priceInfo: '45.00 EUR|45|00',
      status: 'Completed',
      storePageUrl: 'https://www.vinted.de',
      productUrl: 'https://www.vinted.de/inbox/01b00000-0000-0000-0000-000000000001',
      attributes: 'Transaktion abgeschlossen',
      providerId: 'vinted',
    });
  });

  it('maps transaction_user_status values cleanly', () => {
    const makeOrder = (id: number, userStatus?: string, rawStatus = 'Custom status') => ({
      transaction_id: id,
      date: '2026-10-01T12:00:00Z',
      title: `Order ${id}`,
      status: rawStatus,
      transaction_user_status: userStatus,
    });

    const parsed = parseVintedApiResponse({
      my_orders: [
        makeOrder(1, 'completed'),
        makeOrder(2, 'failed'),
        makeOrder(3, 'needs_action'),
        makeOrder(4, 'waiting'),
        makeOrder(5, undefined, 'Manual fallback'),
      ],
    });

    expect(parsed.map((o) => o.status)).toEqual([
      'Completed',
      'Cancelled',
      'Awaiting delivery',
      'Processing',
      'Manual fallback',
    ]);
  });

  it('extracts pagination info and handles empty/malformed payloads', () => {
    expect(
      extractVintedPagination({
        my_orders: [],
        pagination: { current_page: 2, total_pages: 5, total_entries: 95, per_page: 20 },
      }),
    ).toEqual({ currentPage: 2, totalPages: 5, totalEntries: 95, perPage: 20 });

    expect(extractVintedPagination(null)).toBeNull();
    expect(parseVintedApiResponse(null)).toEqual([]);
    expect(parseVintedApiResponse({ my_orders: [] })).toEqual([]);
  });
});
