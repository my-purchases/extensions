/**
 * Unified WebExtension implementation of BrowserAPI and StorageAdapter.
 * Both Chromium (Chrome, Brave, Edge, Opera, Vivaldi) and Safari MV3
 * support the `chrome.*` namespace.
 */

import type { StorageAdapter } from '../storage/orders';
import type {
  BrowserAPI,
  BrowserTab,
  TabChangeInfo,
  TabQueryInfo,
  Unsubscribe,
} from './types';

export class WebExtensionBrowserAPI implements BrowserAPI {
  private readonly sessionFallback = new Map<string, unknown>();

  // ── Tabs ────────────────────────────────────────────────

  async queryTabs(queryInfo: TabQueryInfo): Promise<BrowserTab[]> {
    return chrome.tabs.query(queryInfo);
  }

  async createTab(url: string): Promise<BrowserTab> {
    return chrome.tabs.create({ url });
  }

  async sendTabMessage(tabId: number, message: unknown): Promise<unknown> {
    return chrome.tabs.sendMessage(tabId, message);
  }

  async reloadTab(tabId: number): Promise<void> {
    await chrome.tabs.reload(tabId);
  }

  onTabUpdated(
    callback: (tabId: number, changeInfo: TabChangeInfo) => void,
  ): Unsubscribe {
    const listener = (
      tabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo,
    ) => {
      callback(tabId, changeInfo);
    };
    chrome.tabs.onUpdated.addListener(listener);
    return () => chrome.tabs.onUpdated.removeListener(listener);
  }

  // ── Action / Badge ──────────────────────────────────────

  async setBadgeText(text: string): Promise<void> {
    await chrome.action.setBadgeText({ text });
  }

  async setBadgeBackgroundColor(color: string): Promise<void> {
    await chrome.action.setBadgeBackgroundColor({ color });
  }

  // ── Runtime messaging ───────────────────────────────────

  async sendRuntimeMessage<T = unknown>(message: unknown): Promise<T> {
    return chrome.runtime.sendMessage(message);
  }

  onRuntimeMessage(
    callback: (
      message: unknown,
      sender: unknown,
      sendResponse: (response: unknown) => void,
    ) => boolean | undefined,
  ): Unsubscribe {
    const listener = (
      message: unknown,
      sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ): boolean | undefined => {
      return callback(message, sender, sendResponse);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }

  // ── Storage events ──────────────────────────────────────

  onStorageChanged(callback: () => void): Unsubscribe {
    const listener = () => callback();
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  // ── Session storage ─────────────────────────────────────

  async getSessionValue<T>(key: string): Promise<T | undefined> {
    const sessionArea = chrome.storage?.session;
    if (sessionArea) {
      try {
        const result = await sessionArea.get(key);
        return result[key] as T | undefined;
      } catch {
        // Fallback if session storage is unavailable in this browser/context
      }
    }
    return this.sessionFallback.get(key) as T | undefined;
  }

  async setSessionValue<T>(key: string, value: T): Promise<void> {
    this.sessionFallback.set(key, value);
    const sessionArea = chrome.storage?.session;
    if (sessionArea) {
      try {
        await sessionArea.set({ [key]: value });
      } catch {
        // Fallback already updated
      }
    }
  }

  // ── Lifecycle ───────────────────────────────────────────

  onInstalled(callback: (details: { reason: string }) => void): void {
    chrome.runtime.onInstalled.addListener(callback);
  }
}

export class WebExtensionStorageAdapter implements StorageAdapter {
  async get(key: string): Promise<Record<string, unknown>> {
    return chrome.storage.local.get(key);
  }

  async set(items: Record<string, unknown>): Promise<void> {
    await chrome.storage.local.set(items);
  }

  async remove(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  }
}
