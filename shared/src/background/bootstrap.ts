/**
 * Shared MV3 Service Worker bootstrap.
 * Initializes WebExtension adapters and wires runtime listeners
 * to the shared background message handler.
 */

import { WebExtensionBrowserAPI, WebExtensionStorageAdapter } from '../browser/webextension-adapter';
import type { RuntimeMessage, RuntimeResponse } from '../messages';
import { initStorage } from '../storage/orders';
import { createBackgroundHandler } from './message-handler';

export function initServiceWorker(): void {
  const browserAPI = new WebExtensionBrowserAPI();
  initStorage(new WebExtensionStorageAdapter());

  const { handleMessage, onInstalled } = createBackgroundHandler(browserAPI);

  browserAPI.onRuntimeMessage((message, _sender, sendResponse) => {
    handleMessage(message as RuntimeMessage & { _rawApiResponse?: unknown; _providerId?: string })
      .then((res: RuntimeResponse) => sendResponse(res))
      .catch((err) => {
        console.error('[MPC:sw]', 'Error handling message:', err);
        sendResponse({ success: false, error: String(err) });
      });

    // Return true to indicate async response
    return true;
  });

  browserAPI.onInstalled((details) => {
    onInstalled(details.reason);
  });
}
