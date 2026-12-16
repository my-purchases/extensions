import { describe, expect, it } from 'vitest';
import { isOrderApiUrl, looksLikeOrderResponse } from '@shared/providers/aliexpress/interceptor';
import { isAllegroOrderApiUrl, looksLikeAllegroOrderResponse } from '@shared/providers/allegro/interceptor';
import {
  buildAmazonOrderUrl,
  getAmazonDomain,
  isAmazonHost,
  isAmazonOrderPage,
} from '@shared/providers/amazon/interceptor';
import {
  getOlxDomain,
  isOlxHost,
  isOlxOrderApiUrl,
  looksLikeOlxOrderResponse,
} from '@shared/providers/olx/interceptor';
import { isTemuOrderApiUrl, looksLikeTemuOrderResponse } from '@shared/providers/temu/interceptor';
import {
  getVintedApiBaseUrl,
  getVintedDomain,
  isVintedHost,
  isVintedOrderApiUrl,
  looksLikeVintedOrderResponse,
} from '@shared/providers/vinted/interceptor';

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

  it('matches OLX Europe hosts, buyer purchases API URLs, and responses', () => {
    expect(isOlxHost('www.olx.pl')).toBe(true);
    expect(isOlxHost('www.olx.ro')).toBe(true);
    expect(isOlxHost('www.olx.ua')).toBe(true);
    expect(isOlxHost('www.olx.bg')).toBe(true);
    expect(isOlxHost('www.olx.pt')).toBe(true);
    expect(isOlxHost('www.olx.kz')).toBe(true);
    expect(isOlxHost('www.olx.com.br')).toBe(false);
    expect(isOlxHost('notolx.pl')).toBe(false);

    expect(getOlxDomain('m.olx.ua')).toBe('olx.ua');
    expect(getOlxDomain('olx.in')).toBeNull();

    expect(
      isOlxOrderApiUrl('https://pl.ps.prd.eu.olx.org/order-overview/v1/purchases?offset=0&limit=10'),
    ).toBe(true);
    expect(
      isOlxOrderApiUrl('https://ro.ps.prd.eu.olx.org/order-overview/v1/purchases?offset=0&limit=10'),
    ).toBe(true);
    expect(
      isOlxOrderApiUrl('https://ua.ps.prd.eu.olx.org/order-overview/v1/purchases?offset=0&limit=10'),
    ).toBe(true);
    expect(isOlxOrderApiUrl('https://www.olx.pl/d/oferta/test.html')).toBe(false);
    expect(isOlxOrderApiUrl('https://evil.example/order-overview/v1/purchases')).toBe(false);

    expect(looksLikeOlxOrderResponse({ data: { entries: [{ shortId: 'ABC123', items: { entries: [] } }], total: 1 } })).toBe(true);
    expect(looksLikeOlxOrderResponse({ data: { entries: [], total: 0 } })).toBe(true);
    expect(looksLikeOlxOrderResponse({ data: { entries: [] } })).toBe(false);
    expect(looksLikeOlxOrderResponse({})).toBe(false);
  });

  it('matches Vinted hosts, API URLs (purchased only), and responses', () => {
    expect(isVintedHost('www.vinted.pl')).toBe(true);
    expect(isVintedHost('api.vinted.de')).toBe(true);
    expect(isVintedHost('www.vinted.co.uk')).toBe(true);
    expect(isVintedHost('www.vinted.com.au')).toBe(true);
    expect(isVintedHost('notvinted.pl')).toBe(false);

    expect(getVintedDomain('api.vinted.fr')).toBe('vinted.fr');
    expect(getVintedApiBaseUrl('www.vinted.pl')).toBe('https://api.vinted.pl');
    expect(getVintedApiBaseUrl('www.vinted.com')).toBe('https://api.www.vinted.com');

    expect(
      isVintedOrderApiUrl(
        'https://api.vinted.pl/escrow-orders/api/v2/current-user/escrow-orders?page=1&per_page=20&type=purchased',
      ),
    ).toBe(true);
    expect(
      isVintedOrderApiUrl(
        'https://api.vinted.pl/escrow-orders/api/v2/current-user/escrow-orders?page=1&per_page=20&type=sold',
      ),
    ).toBe(false);
    expect(
      isVintedOrderApiUrl('https://evil.example/escrow-orders/api/v2/current-user/escrow-orders?type=purchased'),
    ).toBe(false);

    expect(looksLikeVintedOrderResponse({ my_orders: [] })).toBe(true);
    expect(looksLikeVintedOrderResponse({})).toBe(false);
  });
});
