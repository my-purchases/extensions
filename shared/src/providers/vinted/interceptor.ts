import { VINTED_API_PATTERNS, VINTED_DOMAINS } from '../../constants';

/**
 * Check if a hostname belongs to a supported Vinted marketplace.
 */
export function isVintedHost(hostname: string): boolean {
  return VINTED_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
}

/**
 * Extract the Vinted marketplace domain from a hostname.
 * e.g. "www.vinted.pl" -> "vinted.pl", "api.vinted.de" -> "vinted.de"
 */
export function getVintedDomain(hostname: string): string | null {
  for (const domain of VINTED_DOMAINS) {
    if (hostname === domain || hostname.endsWith(`.${domain}`)) {
      return domain;
    }
  }
  return null;
}

/**
 * Resolve the Vinted API base URL for a given page hostname.
 * Mirrors Vinted's frontend client: `https://api.<domain>` (and `https://api.www.vinted.com` for US).
 */
export function getVintedApiBaseUrl(hostname: string): string {
  const domain = getVintedDomain(hostname);
  if (!domain) return '/web/gateway';
  if (domain === 'vinted.com') return 'https://api.www.vinted.com';
  return `https://api.${domain}`;
}

/**
 * Check if a URL matches known Vinted buyer purchases API patterns.
 * Requires `type=purchased` so seller orders (`type=sold`) are excluded.
 */
export function isVintedOrderApiUrl(url: string): boolean {
  if (!url) return false;
  try {
    const normalized = url.startsWith('//') ? `https:${url}` : url;
    const u = new URL(normalized);
    if (!isVintedHost(u.hostname)) {
      return false;
    }

    if (!VINTED_API_PATTERNS.some((pattern) => u.pathname.includes(pattern))) {
      return false;
    }

    return u.searchParams.get('type') === 'purchased';
  } catch {
    return (
      VINTED_API_PATTERNS.some((pattern) => url.includes(pattern)) &&
      url.includes('type=purchased')
    );
  }
}

/**
 * Check if a response body looks like a Vinted `my_orders` API response.
 */
export function looksLikeVintedOrderResponse(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const obj = body as Record<string, unknown>;
  return Array.isArray(obj.my_orders);
}
