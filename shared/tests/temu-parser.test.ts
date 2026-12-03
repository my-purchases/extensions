import { describe, expect, it } from 'vitest';
import { parseTemuApiResponse } from '@shared/providers/temu/parser';

describe('Temu parser', () => {
  it('parses view_orders entries and skips giveaway sub-orders', () => {
    const payload = {
      view_orders: [
        {
          parent_order_sn: 'PO-162-41938739064775856',
          parent_order_time: 1717977600,
          parent_order_time_format: '10 cze 2024',
          status_prompt: 'Delivered',
          price_desc: {
            currency: 'PLN',
            display_amount: '70.48',
            display_amount_with_symbol: '70,48 zł',
          },
          order_list: [
            {
              order_sn: '162-111',
              is_giveaway_order: false,
              order_goods: {
                goods_name: 'USB C Hub 7 in 1',
                goods_price_with_symbol_display: '70,48 zł',
                goods_price_display: '70.48',
                goods_number: 2,
                goods_id: 601099520349894,
                sku_id: 17592232681688,
                thumb_url: 'https://img.kwcdn.com/hub.jpg',
                spec: 'Space Gray',
                goods_link_url: 'goods.html?goods_id=601099520349894',
              },
            },
            {
              order_sn: '162-222',
              is_giveaway_order: true,
              order_goods: {
                goods_name: 'Free Gift',
                goods_id: 999,
                sku_id: 888,
              },
            },
          ],
        },
      ],
    };

    const orders = parseTemuApiResponse(payload);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      id: '162-111-601099520349894-17592232681688',
      orderId: 'PO-162-41938739064775856',
      orderLineId: '162-111',
      title: 'USB C Hub 7 in 1',
      price: '70,48 zł',
      priceInfo: '70,48 zł|70|48',
      currency: 'PLN',
      quantity: 2,
      status: 'Delivered',
      productUrl: 'https://www.temu.com/goods.html?goods_id=601099520349894',
      attributes: 'Space Gray',
      providerId: 'temu',
    });
    expect(orders[0].orderDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('handles empty or malformed inputs', () => {
    expect(parseTemuApiResponse(null)).toEqual([]);
    expect(parseTemuApiResponse({})).toEqual([]);
    expect(parseTemuApiResponse({ view_orders: [] })).toEqual([]);
  });
});
