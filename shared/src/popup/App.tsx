import { Check, ExternalLink, Loader2, Play, RefreshCw, ShoppingBag, Square, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WebExtensionBrowserAPI } from '../browser/webextension-adapter';
import type { AutoCollectState, ExportFormat, OrderFilters, RuntimeMessage, RuntimeResponse } from '../messages';
import { isOlxHost } from '../providers/olx/interceptor';
import { isVintedHost } from '../providers/vinted/interceptor';
import type { CollectionStatus, OrderItem } from '../types/order';
import { ExportPanel } from './components/ExportPanel';
import { FilterBar } from './components/FilterBar';
import { LanguageSelector } from './components/LanguageSelector';
import { OrderList } from './components/OrderList';
import { StatusBadge } from './components/StatusBadge';

type ProviderTab = 'all' | 'aliexpress' | 'temu' | 'allegro' | 'amazon' | 'olx' | 'vinted';

const PROVIDER_TAB_KEYS: Record<ProviderTab, string> = {
  all: 'tabs.all',
  aliexpress: 'tabs.aliexpress',
  temu: 'tabs.temu',
  allegro: 'tabs.allegro',
  amazon: 'tabs.amazon',
  olx: 'tabs.olx',
  vinted: 'tabs.vinted',
};

const browserAPI = new WebExtensionBrowserAPI();

function sendMessage(message: RuntimeMessage): Promise<RuntimeResponse> {
  return browserAPI.sendRuntimeMessage<RuntimeResponse>(message);
}

function getExtensionVersion(): string {
  try {
    return chrome.runtime?.getManifest?.().version ?? '1.2.0';
  } catch {
    return '1.2.0';
  }
}

const OLX_DOMAIN_BY_LANG: Record<string, string> = {
  pl: 'olx.pl',
  ro: 'olx.ro',
  uk: 'olx.ua',
  bg: 'olx.bg',
  pt: 'olx.pt',
  kk: 'olx.kz',
};

function getOlxOrdersUrl(uiLanguage?: string): string {
  const candidates = [uiLanguage, typeof navigator !== 'undefined' ? navigator.language : undefined];
  for (const lang of candidates) {
    const code = lang?.split('-')[0]?.toLowerCase();
    if (code && OLX_DOMAIN_BY_LANG[code]) {
      return `https://www.${OLX_DOMAIN_BY_LANG[code]}/myaccount/delivery/buyer/?my_ads=1`;
    }
  }
  return 'https://www.olx.pl/myaccount/delivery/buyer/?my_ads=1';
}

const VINTED_DOMAIN_BY_LANG: Record<string, string> = {
  pl: 'vinted.pl',
  de: 'vinted.de',
  fr: 'vinted.fr',
  es: 'vinted.es',
  it: 'vinted.it',
  pt: 'vinted.pt',
  nl: 'vinted.nl',
  cs: 'vinted.cz',
  sk: 'vinted.sk',
  lt: 'vinted.lt',
  lv: 'vinted.lv',
  et: 'vinted.ee',
  sv: 'vinted.se',
  da: 'vinted.dk',
  fi: 'vinted.fi',
  ro: 'vinted.ro',
  hu: 'vinted.hu',
  hr: 'vinted.hr',
  el: 'vinted.gr',
  sl: 'vinted.si',
  'en-gb': 'vinted.co.uk',
};

function getVintedOrdersUrl(uiLanguage?: string): string {
  const candidates = [uiLanguage, typeof navigator !== 'undefined' ? navigator.language : undefined];
  for (const lang of candidates) {
    if (!lang) continue;
    const full = lang.toLowerCase();
    if (VINTED_DOMAIN_BY_LANG[full]) {
      return `https://www.${VINTED_DOMAIN_BY_LANG[full]}/my_orders?order_type=purchased`;
    }
    const short = full.split('-')[0];
    if (short && VINTED_DOMAIN_BY_LANG[short]) {
      return `https://www.${VINTED_DOMAIN_BY_LANG[short]}/my_orders?order_type=purchased`;
    }
  }
  return 'https://www.vinted.com/my_orders?order_type=purchased';
}

function detectProviderTabFromUrl(url: string): ProviderTab | null {
  try {
    const hostname = new URL(url).hostname;
    if (hostname.includes('aliexpress.com')) return 'aliexpress';
    if (hostname.includes('temu.com')) return 'temu';
    if (hostname.includes('allegro.pl') || hostname.includes('allegro.cz')) return 'allegro';
    if (isOlxHost(hostname)) return 'olx';
    if (isVintedHost(hostname)) return 'vinted';
    if (hostname.includes('amazon.')) return 'amazon';
  } catch {
    // Invalid URL, ignore
  }
  return null;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [status, setStatus] = useState<CollectionStatus | null>(null);
  const [filters, setFilters] = useState<OrderFilters>({});
  const [loading, setLoading] = useState(true);
  const [showExport, setShowExport] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [providerTab, setProviderTab] = useState<ProviderTab>('all');
  const [autoCollect, setAutoCollect] = useState<AutoCollectState>({
    isRunning: false,
    currentPage: 0,
    totalOrders: 0,
  });

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appVersion = getExtensionVersion();

  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setNotice({ type, text });
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Auto-detect provider tab from current browser tab URL
  useEffect(() => {
    browserAPI
      .queryTabs({ active: true, currentWindow: true })
      .then((tabs) => {
        const activeTab = tabs[0];
        if (activeTab?.url) {
          const detected = detectProviderTabFromUrl(activeTab.url);
          if (detected) {
            setProviderTab(detected);
          }
        }
      })
      .catch(() => {
        // Ignore tab query errors
      });
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const appliedFilters: OrderFilters = { ...filters };
      if (providerTab === 'allegro') {
        appliedFilters.providerId = ['allegro-pl', 'allegro-cz'];
      } else if (providerTab === 'amazon') {
        appliedFilters.providerId = 'amazon';
      } else if (providerTab !== 'all') {
        appliedFilters.providerId = providerTab;
      }
      const res = await sendMessage({ type: 'GET_ORDERS', filters: appliedFilters });
      if (res.success && res.orders) {
        setOrders(res.orders);
      }
    } catch (err) {
      console.error('Failed to load orders:', err);
    }
    setLoading(false);
  }, [filters, providerTab]);

  const loadStatus = useCallback(async () => {
    try {
      const res = await sendMessage({ type: 'GET_STATUS' });
      if (res.success && res.status) {
        setStatus(res.status);
      }
    } catch (err) {
      console.error('Failed to load status:', err);
    }
  }, []);

  const loadAutoCollectStatus = useCallback(async () => {
    try {
      const res = await sendMessage({ type: 'AUTO_COLLECT_STATUS' });
      if (res.success && res.autoCollect) {
        setAutoCollect(res.autoCollect);
        if (!res.autoCollect.isRunning && pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
          loadOrders();
        }
      }
    } catch {
      // Ignore
    }
  }, [loadOrders]);

  useEffect(() => {
    loadOrders();
    loadStatus();
    loadAutoCollectStatus();
  }, [loadOrders, loadStatus, loadAutoCollectStatus]);

  // Listen for storage changes (real-time updates from content scripts)
  useEffect(() => {
    return browserAPI.onStorageChanged(() => {
      loadOrders();
      loadStatus();
    });
  }, [loadOrders, loadStatus]);

  // Poll auto-collect status while running
  useEffect(() => {
    if (autoCollect.isRunning && !pollRef.current) {
      pollRef.current = setInterval(() => {
        loadAutoCollectStatus();
      }, 2000);
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [autoCollect.isRunning, loadAutoCollectStatus]);

  const handleConfirmClearAll = async () => {
    setConfirmClear(false);
    await sendMessage({ type: 'CLEAR_ORDERS' });
    setOrders([]);
  };

  const handleExport = async (format: ExportFormat) => {
    const res = await sendMessage({ type: 'EXPORT_ORDERS', format });
    if (!res.success || !res.data) return;

    if (format === 'clipboard') {
      await navigator.clipboard.writeText(res.data);
      showNotice('success', t('dialogs.copiedToClipboard'));
      return;
    }

    const mimeTypes: Record<string, string> = {
      csv: 'text/csv',
      json: 'application/json',
      html: 'text/html',
    };
    const extensions: Record<string, string> = {
      csv: 'csv',
      json: 'json',
      html: 'html',
    };

    const blob = new Blob([res.data], { type: mimeTypes[format] });
    const url = URL.createObjectURL(blob);
    const date = new Date().toISOString().slice(0, 10);

    const a = document.createElement('a');
    a.href = url;
    a.download = `my-purchases-${date}.${extensions[format]}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenOrders = () => {
    if (providerTab === 'temu') {
      browserAPI.createTab('https://www.temu.com/bgt_orders.html');
    } else if (providerTab === 'allegro') {
      browserAPI.createTab('https://allegro.pl/moje-allegro/zakupy/kupione');
    } else if (providerTab === 'amazon') {
      browserAPI.createTab('https://www.amazon.com/gp/css/order-history');
    } else if (providerTab === 'olx') {
      browserAPI.createTab(getOlxOrdersUrl(i18n.language));
    } else if (providerTab === 'vinted') {
      browserAPI.createTab(getVintedOrdersUrl(i18n.language));
    } else {
      browserAPI.createTab('https://www.aliexpress.com/p/order/index.html');
    }
  };

  const handleStartAutoCollect = async () => {
    const res = await sendMessage({ type: 'START_AUTO_COLLECT' });
    if (res.success) {
      setAutoCollect({ isRunning: true, currentPage: 0, totalOrders: orders.length });
      if (!pollRef.current) {
        pollRef.current = setInterval(() => {
          loadAutoCollectStatus();
        }, 2000);
      }
    } else if (!res.success) {
      showNotice('error', res.error || 'Failed to start auto-collect');
    }
  };

  const handleStopAutoCollect = async () => {
    await sendMessage({ type: 'STOP_AUTO_COLLECT' });
    setAutoCollect((prev) => ({ ...prev, isRunning: false }));
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    loadOrders();
  };

  const getEmptyInstructions = (): string => {
    switch (providerTab) {
      case 'temu':
        return t('empty.instructionsTemu');
      case 'allegro':
        return t('empty.instructionsAllegro');
      case 'aliexpress':
        return t('empty.instructionsAliexpress');
      case 'amazon':
        return t('empty.instructionsAmazon');
      case 'olx':
        return t('empty.instructionsOlx');
      case 'vinted':
        return t('empty.instructionsVinted');
      default:
        return t('empty.instructionsAll');
    }
  };

  const getGoToLabel = (): string => {
    switch (providerTab) {
      case 'temu':
        return t('empty.goToTemu');
      case 'allegro':
        return t('empty.goToAllegro');
      case 'amazon':
        return t('empty.goToAmazon');
      case 'olx':
        return t('empty.goToOlx');
      case 'vinted':
        return t('empty.goToVinted');
      default:
        return t('empty.goToAliexpress');
    }
  };

  return (
    <div className="flex flex-col bg-gray-50 text-gray-900" style={{ minHeight: 'var(--popup-height)' }}>
      {/* Header */}
      <header className="bg-blue-600 text-white px-4 py-3 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-2">
          <ShoppingBag size={20} />
          <h1 className="text-sm font-semibold">{t('header.title')}</h1>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={status} orderCount={orders.length} />
          <LanguageSelector />
        </div>
      </header>

      {/* Provider tabs */}
      <div className="flex overflow-x-auto bg-white border-b border-gray-200">
        {(['all', 'aliexpress', 'temu', 'allegro', 'amazon', 'olx', 'vinted'] as ProviderTab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setProviderTab(tab)}
            className={`flex-1 px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              providerTab === tab
                ? 'text-blue-600 border-b-2 border-blue-600 bg-blue-50'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t(PROVIDER_TAB_KEYS[tab])}
          </button>
        ))}
      </div>

      {/* Actions bar */}
      <div className="flex items-center gap-2 px-4 py-2 bg-white border-b border-gray-200">
        <button
          onClick={handleOpenOrders}
          className="flex items-center gap-1 text-xs px-3 py-1.5 bg-blue-50 text-blue-700 rounded-md hover:bg-blue-100 transition-colors"
        >
          <ExternalLink size={14} />
          {t('actions.openOrders')}
        </button>

        {/* Auto-collect button */}
        {autoCollect.isRunning ? (
          <button
            onClick={handleStopAutoCollect}
            className="flex items-center gap-1 text-xs px-3 py-1.5 bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors"
          >
            <Square size={14} />
            {t('actions.stop')}
          </button>
        ) : (
          <button
            onClick={handleStartAutoCollect}
            className="flex items-center gap-1 text-xs px-3 py-1.5 bg-orange-50 text-orange-700 rounded-md hover:bg-orange-100 transition-colors"
            title={t('actions.collectAllTitle')}
          >
            <Play size={14} />
            {t('actions.collectAll')}
          </button>
        )}

        <button
          onClick={() => {
            loadOrders();
            loadStatus();
          }}
          className="flex items-center gap-1 text-xs px-2 py-1.5 text-gray-500 hover:bg-gray-100 rounded-md transition-colors"
          title={t('actions.refresh')}
        >
          <RefreshCw size={14} />
        </button>

        <div className="flex-1" />

        <button
          onClick={() => setShowExport(!showExport)}
          disabled={orders.length === 0}
          className="text-xs px-3 py-1.5 bg-green-50 text-green-700 rounded-md hover:bg-green-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {t('actions.export', { count: orders.length })}
        </button>
        <button
          onClick={() => setConfirmClear((prev) => !prev)}
          disabled={orders.length === 0}
          className="flex items-center gap-1 text-xs px-2 py-1.5 text-red-500 hover:bg-red-50 rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Inline clear confirmation */}
      {confirmClear && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2">
          <span className="text-xs text-red-700">{t('dialogs.deleteConfirm')}</span>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={handleConfirmClearAll}
              className="p-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
              aria-label="Confirm delete"
            >
              <Check size={14} />
            </button>
            <button
              onClick={() => setConfirmClear(false)}
              className="p-1 bg-white text-gray-600 border border-gray-200 rounded hover:bg-gray-100 transition-colors"
              aria-label="Cancel delete"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Inline notification banner */}
      {notice && (
        <div
          className={`px-4 py-2 border-b flex items-center justify-between gap-2 text-xs ${
            notice.type === 'success'
              ? 'bg-green-50 border-green-200 text-green-700'
              : 'bg-red-50 border-red-200 text-red-600'
          }`}
        >
          <span>{notice.text}</span>
          <button
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 transition-opacity"
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Auto-collect progress bar */}
      {autoCollect.isRunning && (
        <div className="px-4 py-2 bg-orange-50 border-b border-orange-100 flex items-center gap-2">
          <Loader2 size={14} className="text-orange-600 animate-spin" />
          <span className="text-xs text-orange-700">
            {t('autoCollect.collecting', { page: autoCollect.currentPage })}
            {autoCollect.totalOrders > 0 && ` ${t('autoCollect.orders', { count: autoCollect.totalOrders })}`}
          </span>
        </div>
      )}

      {/* Auto-collect error */}
      {!autoCollect.isRunning && autoCollect.error && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-100 text-xs text-red-600">
          {autoCollect.error}
        </div>
      )}

      {/* Export panel (collapsible) */}
      {showExport && <ExportPanel onExport={handleExport} orderCount={orders.length} />}

      {/* Filters */}
      <FilterBar filters={filters} onChange={setFilters} />

      {/* Order list */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-gray-400 text-sm">
            {t('loading')}
          </div>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
            <ShoppingBag size={40} className="text-gray-300 mb-3" />
            <p className="text-sm text-gray-500 mb-1">{t('empty.noOrders')}</p>
            <p className="text-xs text-gray-400">{getEmptyInstructions()}</p>
            <button
              onClick={handleOpenOrders}
              className="mt-4 text-xs px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              {getGoToLabel()}
            </button>
          </div>
        ) : (
          <OrderList orders={orders} />
        )}
      </div>

      {/* Footer */}
      <footer className="px-4 py-2 bg-white border-t border-gray-200 text-[10px] text-gray-400 text-center">
        {t('footer', { version: appVersion })}
      </footer>
    </div>
  );
}
