import type { OrderItem } from '../types/order';

/**
 * Export orders as tab-separated text for pasting into Google Sheets / Excel.
 */
function sanitizeCell(value: string | undefined | null): string {
  if (!value) return '';
  return value.replace(/[\t\r\n]+/g, ' ');
}

export function exportToClipboard(orders: OrderItem[]): string {
  const headers = [
    'Order Date',
    'Order ID',
    'Title',
    'Qty',
    'Price',
    'Currency',
    'Status',
    'Store',
    'Product URL',
    'Image URL',
    'Attributes',
    'Tags',
  ];

  const rows = orders.map((o) =>
    [
      sanitizeCell(o.orderDate),
      sanitizeCell(o.orderId),
      sanitizeCell(o.title),
      String(o.quantity),
      sanitizeCell(o.price),
      sanitizeCell(o.currency),
      sanitizeCell(o.status),
      sanitizeCell(o.storeName),
      sanitizeCell(o.productUrl),
      sanitizeCell(o.imageUrl),
      sanitizeCell(o.attributes),
      sanitizeCell((o.tags ?? []).join('; ')),
    ].join('\t'),
  );

  return [headers.join('\t'), ...rows].join('\n');
}
