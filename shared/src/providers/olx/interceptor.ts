import { OLX_API_PATTERNS, OLX_DOMAINS } from '../../constants';

/**
 * Check if a hostname belongs to a supported OLX Europe marketplace.
 */
export function isOlxHost(hostname: string): boolean {
  return OLX_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
}

/**
 * Extract the OLX Europe marketplace domain from a hostname.
 * e.g. "www.olx.ro" -> "olx.ro"
 */
export function getOlxDomain(hostname: string): string | null {
  for (const domain of OLX_DOMAINS) {
    if (hostname === domain || hostname.endsWith(`.${domain}`)) {
      return domain;
    }
  }
  return null;
}

/**
 * Check if a URL matches known OLX buyer purchases API patterns.
 * Real endpoint: GET https://{cc}.ps.prd.eu.olx.org/order-overview/v1/purchases?offset=0&limit=10
 */
export function isOlxOrderApiUrl(url: string): boolean {
  if (!url) return false;
  try {
    const normalized = url.startsWith('//') ? `https:${url}` : url;
    const u = new URL(normalized);
    if (!u.hostname.includes('olx.org') && !isOlxHost(u.hostname)) {
      return false;
    }

    const full = u.pathname + u.search;
    return OLX_API_PATTERNS.some((pattern) => full.includes(pattern));
  } catch {
    return OLX_API_PATTERNS.some((pattern) => url.includes(pattern));
  }
}

/**
 * Check if a response body looks like an OLX buyer purchases response.
 */
export function looksLikeOlxOrderResponse(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;

  const obj = body as Record<string, unknown>;
  const data = obj.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) {
    return false;
  }

  if (data.entries.length === 0) {
    return typeof data.total === 'number';
  }

  const first = data.entries[0];
  if (!first || typeof first !== 'object') return false;
  return 'shortId' in first || 'items' in first;
}
