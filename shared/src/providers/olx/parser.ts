/**
 * OLX buyer purchases parser.
 *
 * Parses `https://pl.ps.prd.eu.olx.org/order-overview/v1/purchases` responses into OrderItem[].
 */

import type { OrderItem } from '../../types/order';

interface OlxMoney {
  amount?: number;
  currency?: string;
}

interface OlxStatus {
  name?: string;
  tags?: string[];
  type?: string;
}

interface OlxItemDetails {
  id?: string;
  url?: string;
  price?: OlxMoney;
  title?: string;
  photoUrl?: string;
}

interface OlxItemEntry {
  item?: OlxItemDetails;
  quantity?: number;
  totalPrice?: OlxMoney;
}

interface OlxDeliveryProvider {
  title?: string;
}

interface OlxFulfillment {
  product?: {
    option?: {
      name?: string;
      fallback?: string;
    };
    deliveryPostingProviders?: OlxDeliveryProvider[];
  };
}

interface OlxSeller {
  companyName?: string;
  username?: string;
}

interface OlxOrderEntry {
  id?: string;
  shortId?: string;
  createdAt?: string;
  status?: OlxStatus;
  items?: {
    entries?: OlxItemEntry[];
    totalPrice?: OlxMoney;
  };
  fulfillment?: OlxFulfillment;
  seller?: OlxSeller;
}

interface OlxCriteria {
  limit?: number;
  offset?: number;
}

interface OlxPurchasesResponse {
  data?: {
    entries?: OlxOrderEntry[];
    criteria?: OlxCriteria;
    total?: number;
  };
}

export interface OlxPaginationInfo {
  total: number;
  offset: number;
  limit: number;
}

/**
 * Extract pagination metadata from an OLX purchases API response.
 */
export function extractOlxPagination(body: unknown): OlxPaginationInfo | null {
  if (!body || typeof body !== 'object') return null;
  const data = (body as OlxPurchasesResponse).data;
  if (!data || typeof data.total !== 'number') return null;

  return {
    total: data.total,
    offset: typeof data.criteria?.offset === 'number' ? data.criteria.offset : 0,
    limit: typeof data.criteria?.limit === 'number' && data.criteria.limit > 0 ? data.criteria.limit : 10,
  };
}

/**
 * Parse an OLX `order-overview/v1/purchases` API response into OrderItem[].
 */
export function parseOlxApiResponse(body: unknown): OrderItem[] {
  if (!body || typeof body !== 'object') return [];

  const entries = (body as OlxPurchasesResponse).data?.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const items: OrderItem[] = [];

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;

    const itemEntries = entry.items?.entries;
    if (!Array.isArray(itemEntries)) continue;

    for (let idx = 0; idx < itemEntries.length; idx++) {
      const itemEntry = itemEntries[idx];
      const item = itemEntry?.item;
      if (!item) continue;

      const orderId = entry.shortId || entry.id || '';
      const rawEntryId = entry.id || orderId;
      const itemId = String(item.id || idx);
      const id = `olx-${rawEntryId}-${itemId}`;
      const orderLineId = `${rawEntryId}-${idx}`;

      const priceObj = itemEntry.totalPrice ?? item.price ?? entry.items?.totalPrice;
      const currency = priceObj?.currency || 'PLN';
      const { price, priceInfo } = formatMoney(priceObj?.amount, currency);

      const { orderDate, orderDateIso } = formatOlxDate(entry.createdAt);
      const status = mapOlxStatus(entry.status);
      const storeName = entry.seller?.companyName || entry.seller?.username || 'OLX';
      const attributes =
        entry.fulfillment?.product?.option?.fallback ||
        entry.fulfillment?.product?.deliveryPostingProviders?.[0]?.title ||
        '';

      items.push({
        id,
        orderId,
        orderLineId,
        productId: String(item.id || ''),
        skuId: itemId,
        title: item.title || '',
        price,
        priceInfo,
        currency,
        quantity: itemEntry.quantity || 1,
        orderDate,
        orderDateIso,
        status,
        storeName,
        storePageUrl: extractOrigin(item.url) || 'https://www.olx.pl',
        productUrl: item.url || '',
        imageUrl: item.photoUrl || '',
        attributes,
        timestamp: Date.now(),
        ignoreExport: false,
        tags: [],
        providerId: 'olx',
      });
    }
  }

  return items;
}

function extractOrigin(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function formatMoney(
  amount: number | undefined,
  currency: string,
): { price: string; priceInfo: string } {
  if (typeof amount !== 'number' || Number.isNaN(amount)) {
    return { price: '', priceInfo: '' };
  }

  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Math.round(amount));
  const integer = Math.floor(abs / 100);
  const decimal = String(abs % 100).padStart(2, '0');
  const price = `${sign}${integer}.${decimal} ${currency}`;
  const priceInfo = `${price}|${sign}${integer}|${decimal}`;

  return { price, priceInfo };
}

function formatOlxDate(createdAt?: string): { orderDate: string; orderDateIso: string } {
  if (!createdAt) return { orderDate: '', orderDateIso: '' };

  const d = new Date(createdAt);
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

function mapOlxStatus(status?: OlxStatus): string {
  const type = status?.type?.toUpperCase() || '';
  const name = status?.name?.toUpperCase() || '';

  if (type === 'SUCCESSFUL' || /PAYOUT|DELIVERED|COMPLETED|FINISHED/.test(name)) {
    return 'Completed';
  }
  if (type === 'CANCELLED' || type === 'FAILED' || /CANCEL|REJECT|REFUND|FAIL/.test(name)) {
    return 'Cancelled';
  }
  if (/EXPIRED/.test(name)) {
    return 'Expired';
  }
  if (/TRANSIT|SHIPPED|SENT|POSTED|IN_DELIVERY|PICKUP|READY/.test(name)) {
    return 'In Transit';
  }
  if (/AWAIT|WAIT|CONFIRM/.test(name)) {
    return 'Awaiting delivery';
  }
  if (type === 'IN_PROGRESS' || /NEW|PENDING|PROCESS|PAID|CREATED/.test(name)) {
    return 'Processing';
  }

  return status?.name || 'Unknown';
}
