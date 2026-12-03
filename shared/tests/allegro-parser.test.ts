import { describe, expect, it } from 'vitest';
import { parseAllegroApiResponse } from '@shared/providers/allegro/parser';

describe('Allegro parser', () => {
  it('parses allegro-pl orderGroups into OrderItems', () => {
    const payload = {
      orderGroups: [
        {
          groupId: 'grp-1',
          myorders: [
            {
              id: 'ord-1',
              seller: { id: '42', login: 'Zdrowa_Dolinka' },
              orderDate: '2026-02-05T10:30:00.000Z',
              status: {
                primary: { status: 'DELIVERED' },
                primaryCustom: { label: 'Przesyłka odebrana' },
              },
              offers: [
                {
                  id: '17461178942',
                  orderOfferId: 'oo-1',
                  productId: 'prod-1',
                  title: 'IBUVIT D3 4000 IU',
                  friendlyUrl: 'https://allegro.pl/oferta/17461178942',
                  unitPrice: { amount: '13.88', currency: 'PLN' },
                  quantity: 2,
                  imageUrl: 'https://a.allegroimg.com/img.jpg',
                },
              ],
            },
          ],
        },
      ],
    };

    const orders = parseAllegroApiResponse(payload, 'allegro-pl');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      id: 'oo-1-17461178942-prod-1',
      orderId: 'ord-1',
      title: 'IBUVIT D3 4000 IU',
      price: '13.88 PLN',
      priceInfo: '13.88 PLN|13|88',
      currency: 'PLN',
      quantity: 2,
      status: 'Przesyłka odebrana',
      storeName: 'Zdrowa_Dolinka',
      storePageUrl: 'https://allegro.pl/uzytkownik/Zdrowa_Dolinka',
      productUrl: 'https://allegro.pl/oferta/17461178942',
      orderDateIso: '2026-02-05',
      providerId: 'allegro-pl',
    });
  });

  it('constructs allegro.cz URLs and falls back to status enum when custom label is missing', () => {
    const payload = {
      orderGroups: [
        {
          groupId: 'grp-cz',
          myorders: [
            {
              id: 'ord-cz',
              seller: { id: '77', login: 'CzechShop' },
              orderDate: '2026-01-15T12:00:00.000Z',
              status: { primary: { status: 'IN_TRANSIT' } },
              offers: [
                {
                  id: '987654',
                  orderOfferId: 'oo-cz',
                  title: 'Káva zrnková',
                  unitPrice: { amount: '299.00', currency: 'CZK' },
                },
              ],
            },
          ],
        },
      ],
    };

    const orders = parseAllegroApiResponse(payload, 'allegro-cz');
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe('In Transit');
    expect(orders[0].storePageUrl).toBe('https://allegro.cz/uzytkownik/CzechShop');
    expect(orders[0].productUrl).toBe('https://allegro.cz/oferta/987654');
    expect(orders[0].providerId).toBe('allegro-cz');
  });

  it('returns empty array on empty or invalid responses', () => {
    expect(parseAllegroApiResponse(null)).toEqual([]);
    expect(parseAllegroApiResponse({ orderGroups: [] })).toEqual([]);
  });
});
