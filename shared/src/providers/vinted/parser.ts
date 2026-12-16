/**
 * Vinted buyer purchases parser.
 *
 * Parses `GET /escrow-orders/api/v2/current-user/escrow-orders?type=purchased` responses into OrderItem[].
 */

import type { OrderItem } from '../../types/order';

interface VintedPrice {
  amount?: string;
  currency_code?: string;
}

interface VintedOrderEntry {
  conversation_id?: string;
  date?: string;
  escrow_order_id?: number | string;
  escrow_order_uuid?: string;
  kind?: string;
  photo_url?: string;
  price?: VintedPrice;
  status?: string;
  title?: string;
  transaction_id?: number | string;
  transaction_user_status?: string;
}

interface VintedPaginationRaw {
  current_page?: number;
  per_page?: number;
  total_entries?: number;
  total_pages?: number;
}

interface VintedOrdersResponse {
  my_orders?: VintedOrderEntry[];
  pagination?: VintedPaginationRaw;
}

export interface VintedPaginationInfo {
  currentPage: number;
  totalPages: number;
  totalEntries: number;
  perPage: number;
}

/**
 * Extract pagination metadata from a Vinted `my_orders` response.
 */
export function extractVintedPagination(body: unknown): VintedPaginationInfo | null {
  if (!body || typeof body !== 'object') return null;
  const p = (body as VintedOrdersResponse).pagination;
  if (!p || typeof p !== 'object') return null;

  return {
    currentPage: typeof p.current_page === 'number' ? p.current_page : 1,
    totalPages: typeof p.total_pages === 'number' ? p.total_pages : 1,
    totalEntries: typeof p.total_entries === 'number' ? p.total_entries : 0,
    perPage: typeof p.per_page === 'number' && p.per_page > 0 ? p.per_page : 20,
  };
}

/**
 * Parse a Vinted `escrow-orders` API response into OrderItem[].
 */
export function parseVintedApiResponse(
  body: unknown,
  origin = 'https://www.vinted.pl',
): OrderItem[] {
  if (!body || typeof body !== 'object') return [];

  const myOrders = (body as VintedOrdersResponse).my_orders;
  if (!Array.isArray(myOrders) || myOrders.length === 0) {
    return [];
  }

  const normalizedOrigin = normalizeOrigin(origin);
  const items: OrderItem[] = [];

  for (const order of myOrders) {
    if (!order || typeof order !== 'object') continue;

    const rawId = String(
      order.transaction_id ??
        order.escrow_order_id ??
        order.escrow_order_uuid ??
        order.conversation_id ??
        '',
    );
    if (!rawId) continue;

    const amount = order.price?.amount || '';
    const currency = order.price?.currency_code || 'EUR';
    const price = amount ? `${amount} ${currency}` : '';
    const priceInfo = buildPriceInfo(price, amount);

    const { orderDate, orderDateIso } = formatVintedDate(order.date);
    const mappedStatus = mapVintedStatus(order.transaction_user_status, order.status);
    const attributes =
      order.status && order.status !== mappedStatus ? order.status : '';

    items.push({
      id: `vinted-${rawId}`,
      orderId: rawId,
      orderLineId: rawId,
      productId: String(order.escrow_order_id ?? order.transaction_id ?? rawId),
      skuId: order.escrow_order_uuid || rawId,
      title: order.title || '',
      price,
      priceInfo,
      currency,
      quantity: 1,
      orderDate,
      orderDateIso,
      status: mappedStatus,
      storeName: 'Vinted',
      storePageUrl: normalizedOrigin,
      productUrl: order.conversation_id
        ? `${normalizedOrigin}/inbox/${order.conversation_id}`
        : '',
      imageUrl: order.photo_url || '',
      attributes,
      timestamp: Date.now(),
      ignoreExport: false,
      tags: [],
      providerId: 'vinted',
    });
  }

  return items;
}

function normalizeOrigin(origin: string): string {
  try {
    return new URL(origin).origin;
  } catch {
    return 'https://www.vinted.pl';
  }
}

function buildPriceInfo(displayPrice: string, rawAmount: string): string {
  if (!rawAmount) return '';
  const parts = rawAmount.split('.');
  const integer = parts[0] || '0';
  const decimal = (parts[1] || '00').padEnd(2, '0').slice(0, 2);
  return `${displayPrice}|${integer}|${decimal}`;
}

function formatVintedDate(isoDate?: string): { orderDate: string; orderDateIso: string } {
  if (!isoDate) return { orderDate: '', orderDateIso: '' };

  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return { orderDate: '', orderDateIso: '' };
  }

  return {
    orderDateIso: d.toISOString().slice(0, 10),
    orderDate: d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
  };
}

function mapVintedStatus(userStatus?: string, rawStatus?: string): string {
  switch (userStatus?.toLowerCase()) {
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Cancelled';
    case 'needs_action':
      return 'Awaiting delivery';
    case 'waiting':
      return 'Processing';
    default:
      return rawStatus || 'Unknown';
  }
}
