import { describe, expect, it } from 'vitest';
import { parseApiResponse } from '@shared/providers/aliexpress/parser';

describe('AliExpress parser', () => {
  it('parses BizPlugin/droplet order entries with multiple lines and normalizes protocol-relative URLs', () => {
    const payload = {
      data: {
        pc_om_list_order_3068481379959913: {
          id: '3068481379959913',
          fields: {
            orderId: '3068481379959913',
            orderDateText: 'Feb 10, 2026',
            statusText: 'Completed',
            storeName: 'Savior Global Store',
            storePageUrl: '//www.aliexpress.com/store/1102197259',
            formatPriceInfo: 'US $25.09|25|09',
            totalPriceText: 'US $25.09',
            currencyCode: 'USD',
            orderLines: [
              {
                fields: {
                  orderLineId: '3068481379959914',
                  title: 'Ultrasonic Cleaner 6L',
                  itemImgUrl: '//ae01.alicdn.com/kf/sample.jpg',
                  itemDetailUrl: '//www.aliexpress.com/item/1005008226693966.html',
                  productId: '1005008226693966',
                  skuId: '12000044304276428',
                  skuAttr: 'Color: 6L',
                  quantity: 2,
                },
              },
              {
                fields: {
                  orderLineId: '3068481379959915',
                  title: 'Replacement Basket',
                  productId: '1005008226699999',
                  skuId: '999',
                  quantity: 1,
                },
              },
            ],
          },
        },
      },
    };

    const orders = parseApiResponse(payload);
    expect(orders).toHaveLength(2);

    expect(orders[0]).toMatchObject({
      id: '3068481379959914-1005008226693966-12000044304276428',
      orderId: '3068481379959913',
      title: 'Ultrasonic Cleaner 6L',
      price: 'US $25.09',
      priceInfo: 'US $25.09|25|09',
      currency: 'USD',
      quantity: 2,
      status: 'Completed',
      storeName: 'Savior Global Store',
      storePageUrl: 'https://www.aliexpress.com/store/1102197259',
      productUrl: 'https://www.aliexpress.com/item/1005008226693966.html',
      imageUrl: 'https://ae01.alicdn.com/kf/sample.jpg',
      attributes: 'Color: 6L',
    });
    expect(orders[0].orderDateIso).toMatch(/^2026-02-(09|10)$/);

    expect(orders[1].productUrl).toBe('https://www.aliexpress.com/item/1005008226699999.html');
  });

  it('parses classic API orderList format', () => {
    const payload = {
      data: {
        orderList: [
          {
            orderId: '8181818181',
            orderStatus: 'In Transit',
            createTime: '2025-11-24 12:00:00',
            storeInfo: { storeName: 'Test Store', storeUrl: 'https://www.aliexpress.com/store/1' },
            productList: [
              {
                productId: '555666',
                skuId: '777',
                title: 'ESP32 Board',
                actualPayPrice: 'US $4.50',
                currencyCode: 'USD',
                quantity: 3,
                productUrl: 'https://www.aliexpress.com/item/555666.html',
              },
            ],
          },
        ],
      },
    };

    const orders = parseApiResponse(payload);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      orderId: '8181818181',
      title: 'ESP32 Board',
      quantity: 3,
      status: 'In Transit',
      storeName: 'Test Store',
      orderDateIso: '2025-11-24',
    });
  });

  it('returns empty array for null, primitive, or unrelated payloads', () => {
    expect(parseApiResponse(null)).toEqual([]);
    expect(parseApiResponse('invalid')).toEqual([]);
    expect(parseApiResponse({ foo: 'bar' })).toEqual([]);
  });
});
