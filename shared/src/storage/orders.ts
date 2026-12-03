import type { OrderItem, CollectionStatus } from '../types/order';
import { STORAGE_KEY_ORDERS, STORAGE_KEY_STATUS } from '../constants';

// ─── Browser Storage Abstraction ────────────────────────────

/**
 * Abstract storage adapter interface.
 * Chrome uses chrome.storage.local, Safari uses browser.storage.local.
 * Each platform provides its own implementation.
 */
export interface StorageAdapter {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Module-level storage adapter — must be initialized before use. */
let storageAdapter: StorageAdapter | null = null;

/**
 * Initialize the storage module with a platform-specific adapter.
 * Must be called once at startup (e.g. in the service worker or popup entry point).
 */
export function initStorage(adapter: StorageAdapter): void {
  storageAdapter = adapter;
}

function getAdapter(): StorageAdapter {
  if (!storageAdapter) {
    throw new Error('[MPC] Storage adapter not initialized. Call initStorage() first.');
  }
  return storageAdapter;
}

/**
 * Serialize read-modify-write storage operations so concurrent updates
 * (e.g. parallel API interceptions) cannot overwrite each other.
 */
let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueStorageOp<T>(op: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(op);
  // Keep queue chain alive even if an individual operation rejects
  storageQueue = next.catch(() => {});
  return next;
}

// ─── Orders ─────────────────────────────────────────────────

/** Get all stored orders */
export async function getOrders(): Promise<OrderItem[]> {
  const result = await getAdapter().get(STORAGE_KEY_ORDERS);
  return (result[STORAGE_KEY_ORDERS] as OrderItem[]) ?? [];
}

/** Save orders (replaces all) */
export function setOrders(orders: OrderItem[]): Promise<void> {
  return enqueueStorageOp(async () => {
    await getAdapter().set({ [STORAGE_KEY_ORDERS]: orders });
  });
}

/**
 * Merge new orders with existing ones.
 * Deduplicates by order ID — newer entries replace older ones.
 * Returns the count of newly added orders.
 */
export function mergeOrders(newOrders: OrderItem[]): Promise<number> {
  return enqueueStorageOp(async () => {
    const existing = await getOrders();
    const map = new Map<string, OrderItem>();

    // Existing orders first
    for (const order of existing) {
      map.set(order.id, order);
    }

    // New orders overwrite existing with same ID
    let addedCount = 0;
    for (const order of newOrders) {
      if (!map.has(order.id)) {
        addedCount++;
      }
      map.set(order.id, order);
    }

    const merged = Array.from(map.values());
    // Sort by date descending (newest first)
    merged.sort((a, b) => {
      const dateA = new Date(a.orderDateIso || a.orderDate).getTime() || 0;
      const dateB = new Date(b.orderDateIso || b.orderDate).getTime() || 0;
      return dateB - dateA;
    });

    await getAdapter().set({ [STORAGE_KEY_ORDERS]: merged });
    return addedCount;
  });
}

/** Delete orders by IDs */
export function deleteOrders(ids: string[]): Promise<void> {
  return enqueueStorageOp(async () => {
    const idSet = new Set(ids);
    const existing = await getOrders();
    const filtered = existing.filter((o) => !idSet.has(o.id));
    await getAdapter().set({ [STORAGE_KEY_ORDERS]: filtered });
  });
}

/** Update a single order */
export function updateOrder(id: string, updates: Partial<OrderItem>): Promise<void> {
  return enqueueStorageOp(async () => {
    const existing = await getOrders();
    const idx = existing.findIndex((o) => o.id === id);
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], ...updates };
      await getAdapter().set({ [STORAGE_KEY_ORDERS]: existing });
    }
  });
}

/** Clear all orders */
export function clearOrders(): Promise<void> {
  return enqueueStorageOp(async () => {
    await getAdapter().remove(STORAGE_KEY_ORDERS);
  });
}

// ─── Collection Status ──────────────────────────────────────

const defaultStatus: CollectionStatus = {
  providerId: 'aliexpress',
  isCollecting: false,
  ordersCollected: 0,
  lastCollectedAt: null,
  error: null,
};

export async function getStatus(): Promise<CollectionStatus> {
  const result = await getAdapter().get(STORAGE_KEY_STATUS);
  return { ...defaultStatus, ...(result[STORAGE_KEY_STATUS] as Partial<CollectionStatus>) };
}

export function updateStatus(updates: Partial<CollectionStatus>): Promise<CollectionStatus> {
  return enqueueStorageOp(async () => {
    const current = await getStatus();
    const updated = { ...current, ...updates };
    await getAdapter().set({ [STORAGE_KEY_STATUS]: updated });
    return updated;
  });
}
