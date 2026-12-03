import { describe, expect, it } from 'vitest';
import { exportToClipboard, exportToCsv, exportToHtml, exportToJson } from '@shared/export';
import type { OrderItem } from '@shared/types/order';

function makeOrder(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: '1-2-3',
    orderId: 'ORD-1',
    orderLineId: '1',
    productId: '2',
    skuId: '3',
    title: 'Sample Product',
    price: '$10.00',
    priceInfo: '$10.00|10|00',
    currency: 'USD',
    quantity: 1,
    orderDate: 'Feb 10, 2026',
    orderDateIso: '2026-02-10',
    status: 'Completed',
    storeName: 'Sample Store',
    storePageUrl: 'https://example.com/store',
    productUrl: 'https://example.com/item',
    imageUrl: 'https://example.com/img.jpg',
    attributes: 'Color: Blue',
    timestamp: 1700000000000,
    ignoreExport: false,
    tags: ['electronics', 'home'],
    providerId: 'aliexpress',
    ...overrides,
  };
}

describe('Exporters', () => {
  it('escapes CSV quotes, newlines, CR, and prevents formula injection', () => {
    const csv = exportToCsv([
      makeOrder({
        title: '=HYPERLINK("http://evil.com","Click")',
        attributes: 'Line1\r\nLine2, "Quoted"',
      }),
    ]);

    const lines = csv.split('\n');
    expect(lines[0]).toContain('Order Date,Order ID,Title');
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.com"",""Click"")"`);
    expect(csv).toContain('"Line1\r\nLine2, ""Quoted"""');
  });

  it('exports valid JSON array', () => {
    const order = makeOrder();
    const parsed = JSON.parse(exportToJson([order]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].orderId).toBe('ORD-1');
  });

  it('escapes HTML entities, rejects non-http(s) URLs, and adds noopener noreferrer', () => {
    const html = exportToHtml([
      makeOrder({
        title: '<script>alert(1)</script>',
        productUrl: 'javascript:alert(1)',
        imageUrl: 'data:text/html,<script>',
        storePageUrl: 'https://example.com/store',
      }),
    ]);

    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('javascript:alert(1)');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('sanitizes tabs and newlines in clipboard TSV export', () => {
    const tsv = exportToClipboard([
      makeOrder({
        title: 'Product\twith\ttabs\nand\r\nnewlines',
      }),
    ]);

    const rows = tsv.split('\n');
    expect(rows).toHaveLength(2);
    expect(rows[1].split('\t')).toHaveLength(12);
    expect(rows[1]).toContain('Product with tabs and newlines');
  });
});
