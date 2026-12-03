import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearOrders,
  deleteOrders,
  getOrders,
  getStatus,
  initStorage,
  mergeOrders,
  type StorageAdapter,
  updateOrder,
  updateStatus,
} from '@shared/storage/orders';
import type { OrderItem } from '@shared/types/order';

class MemoryStorageAdapter implements StorageAdapter {
  private readonly store = new Map<string, unknown>();

  async get(key: string): Promise<Record<string, unknown>> {
    // Yield a microtask to simulate async chrome.storage.local
    await Promise.resolve();
    return { [key]: this.store.get(key) };
  }

  async set(items: Record<string, unknown>): Promise<void> {
    await Promise.resolve();
    for (const [k, v] of Object.entries(items)) {
      this.store.set(k, v);
    }
  }

  async remove(key: string): Promise<void> {
    await Promise.resolve();
    this.store.delete(key);
  }
}

function makeOrder(id: string, orderDateIso: string, title = `Order ${id}`): OrderItem {
  return {
    id,
    orderId: id,
    orderLineId: id,
    productId: id,
    skuId: 'sku',
    title,
    price: '$10.00',
    priceInfo: '$10.00|10|00',
    currency: 'USD',
    quantity: 1,
    orderDate: orderDateIso,
    orderDateIso,
    status: 'Completed',
    storeName: 'Store',
    storePageUrl: '',
    productUrl: '',
    imageUrl: '',
    attributes: '',
    timestamp: 1,
    ignoreExport: false,
    tags: [],
  };
}

describe('Orders storage', () => {
  beforeEach(() => {
    initStorage(new MemoryStorageAdapter());
  });

  it('merges, deduplicates, and sorts orders descending by date', async () => {
    const added1 = await mergeOrders([
      makeOrder('old', '2025-01-01'),
      makeOrder('new', '2026-02-01'),
    ]);
    expect(added1).toBe(2);

    const added2 = await mergeOrders([makeOrder('old', '2025-01-01', 'Updated Title')]);
    expect(added2).toBe(0);

    const orders = await getOrders();
    expect(orders.map((o) => o.id)).toEqual(['new', 'old']);
    expect(orders[1].title).toBe('Updated Title');
  });

  it('serializes concurrent mergeOrders calls without losing updates', async () => {
    await Promise.all([
      mergeOrders([makeOrder('a', '2026-01-01')]),
      mergeOrders([makeOrder('b', '2026-01-02')]),
      mergeOrders([makeOrder('c', '2026-01-03')]),
    ]);

    const orders = await getOrders();
    expect(orders).toHaveLength(3);
    expect(orders.map((o) => o.id)).toEqual(['c', 'b', 'a']);
  });

  it('supports updateOrder, deleteOrders, clearOrders, and updateStatus', async () => {
    await mergeOrders([makeOrder('1', '2026-01-01'), makeOrder('2', '2026-01-02')]);
    await updateOrder('1', { ignoreExport: true });

    let orders = await getOrders();
    expect(orders.find((o) => o.id === '1')?.ignoreExport).toBe(true);

    await deleteOrders(['2']);
    orders = await getOrders();
    expect(orders).toHaveLength(1);

    await clearOrders();
    expect(await getOrders()).toEqual([]);

    const status = await updateStatus({ ordersCollected: 5, isCollecting: true });
    expect(status.ordersCollected).toBe(5);
    expect((await getStatus()).isCollecting).toBe(true);
  });
});
