import { describe, expect, it } from 'vitest';
import { isOrderApiUrl, looksLikeOrderResponse } from '@shared/providers/aliexpress/interceptor';
import { isAllegroOrderApiUrl, looksLikeAllegroOrderResponse } from '@shared/providers/allegro/interceptor';
import {
  buildAmazonOrderUrl,
  getAmazonDomain,
  isAmazonHost,
  isAmazonOrderPage,
} from '@shared/providers/amazon/interceptor';
import { isTemuOrderApiUrl, looksLikeTemuOrderResponse } from '@shared/providers/temu/interceptor';

describe('Provider interceptors', () => {
  it('matches AliExpress URLs and responses', () => {
    expect(isOrderApiUrl('//acs.aliexpress.com/h5/mtop.aliexpress.trade.buyer.order.list/1.0/')).toBe(true);
    expect(isOrderApiUrl('https://www.google.com/search?q=aliexpress')).toBe(false);

    expect(looksLikeOrderResponse({ data: { pc_om_list_order_123: {} } })).toBe(true);
    expect(looksLikeOrderResponse({ data: { orderList: [] } })).toBe(true);
    expect(looksLikeOrderResponse({ unrelated: true })).toBe(false);
  });

  it('matches Temu URLs and responses', () => {
    expect(isTemuOrderApiUrl('https://www.temu.com/pl/api/bg/aristotle/user_order_list')).toBe(true);
    expect(isTemuOrderApiUrl('https://evil.example/api/bg/aristotle/user_order_list')).toBe(false);

    expect(looksLikeTemuOrderResponse({ view_orders: [] })).toBe(true);
    expect(looksLikeTemuOrderResponse({ data: { view_orders: [] } })).toBe(true);
    expect(looksLikeTemuOrderResponse({})).toBe(false);
  });

  it('matches Allegro PL and CZ URLs and responses', () => {
    expect(isAllegroOrderApiUrl('https://edge.allegro.pl/myorder-api/myorders?offset=0')).toBe(true);
    expect(isAllegroOrderApiUrl('https://edge.allegro.cz/myorder-api/myorders?offset=0')).toBe(true);
    expect(isAllegroOrderApiUrl('https://allegro.pl/oferta/123')).toBe(false);

    expect(looksLikeAllegroOrderResponse({ orderGroups: [] })).toBe(true);
    expect(looksLikeAllegroOrderResponse({})).toBe(false);
  });

  it('detects Amazon marketplace hosts and builds order URLs', () => {
    expect(isAmazonHost('www.amazon.pl')).toBe(true);
    expect(isAmazonHost('smile.amazon.co.uk')).toBe(true);
    expect(isAmazonHost('notamazon.com')).toBe(false);

    expect(getAmazonDomain('www.amazon.de')).toBe('amazon.de');
    expect(getAmazonDomain('example.com')).toBeNull();

    expect(isAmazonOrderPage('/your-orders/orders')).toBe(true);
    expect(isAmazonOrderPage('/gp/css/order-history')).toBe(true);
    expect(isAmazonOrderPage('/dp/B001')).toBe(false);

    expect(buildAmazonOrderUrl('https://www.amazon.pl', 2025, 20)).toBe(
      'https://www.amazon.pl/your-orders/orders?timeFilter=year-2025&startIndex=20',
    );
  });
});
