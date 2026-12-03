import { describe, expect, it } from 'vitest';
import {
  extractNextPageUrl,
  extractTotalOrderCount,
  parseAmazonOrdersHtml,
} from '@shared/providers/amazon/parser';

const SAMPLE_AMAZON_HTML = `
<!DOCTYPE html>
<html>
<body>
  <span class="num-orders">24 orders</span>
  <div class="order-card js-order-card">
    <div class="order-header">
      <div class="a-column a-span3">
        <div><span class="a-size-base a-color-secondary">Order placed</span></div>
        <div><span class="a-size-base a-color-secondary aok-break-word">February 28, 2026</span></div>
      </div>
      <div class="a-column a-span2">
        <div><span class="a-size-base a-color-secondary">Total</span></div>
        <div><span class="a-size-base a-color-secondary aok-break-word">$49.98</span></div>
      </div>
      <div class="a-column a-span3">
        <div><span class="a-size-base a-color-secondary">Ship to</span></div>
      </div>
      <div class="a-column a-span2 yohtmlc-order-id">
        <span class="a-color-secondary">Order #</span>
        <span class="a-color-secondary" dir="ltr">113-4333969-0641019</span>
      </div>
    </div>
    <div class="delivery-box">
      <div class="yohtmlc-shipment-status-primaryText">
        <span>Delivered Feb 29</span>
      </div>
      <div class="item-box">
        <div class="product-image">
          <img src="https://m.media-amazon.com/images/I/radio.jpg" />
        </div>
        <div class="yohtmlc-product-title">
          <a href="/dp/B001F0MNRM?ref=ppx_yo2ov_dt_b_fed_asin_title">Kaito KA500 Emergency Radio</a>
        </div>
      </div>
      <div class="item-box">
        <div class="product-image">
          <img src="https://m.media-amazon.com/images/I/cable.jpg" />
        </div>
        <div class="yohtmlc-product-title">
          <a href="/dp/B009998888">USB Power Cable</a>
        </div>
      </div>
    </div>
  </div>
  <ul class="a-pagination">
    <li class="a-selected"><a href="/your-orders/orders?startIndex=0">1</a></li>
    <li class="a-last"><a href="/your-orders/orders?startIndex=10">Next</a></li>
  </ul>
</body>
</html>
`;

describe('Amazon HTML parser', () => {
  it('parses order cards with multiple items and builds marketplace URLs', () => {
    const orders = parseAmazonOrdersHtml(SAMPLE_AMAZON_HTML, 'amazon.com');
    expect(orders).toHaveLength(2);

    expect(orders[0]).toMatchObject({
      orderId: '113-4333969-0641019',
      productId: 'B001F0MNRM',
      title: 'Kaito KA500 Emergency Radio',
      productUrl: 'https://www.amazon.com/dp/B001F0MNRM?ref=ppx_yo2ov_dt_b_fed_asin_title',
      imageUrl: 'https://m.media-amazon.com/images/I/radio.jpg',
      storeName: 'Amazon',
      storePageUrl: '',
      orderDateIso: '2026-02-28',
      providerId: 'amazon',
    });

    expect(orders[1].productId).toBe('B009998888');
    expect(orders[1].title).toBe('USB Power Cable');
  });

  it('extracts total order count and next page URL', () => {
    expect(extractTotalOrderCount(SAMPLE_AMAZON_HTML)).toBe(24);
    expect(extractNextPageUrl(SAMPLE_AMAZON_HTML)).toBe('/your-orders/orders?startIndex=10');

    const lastPageHtml = SAMPLE_AMAZON_HTML.replace(
      '<li class="a-last">',
      '<li class="a-last a-disabled">',
    );
    expect(extractNextPageUrl(lastPageHtml)).toBeNull();
  });
});
