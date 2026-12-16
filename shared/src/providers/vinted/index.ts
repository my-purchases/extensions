export {
  getVintedApiBaseUrl,
  getVintedDomain,
  isVintedHost,
  isVintedOrderApiUrl,
  looksLikeVintedOrderResponse,
} from './interceptor';
export { extractVintedPagination, parseVintedApiResponse } from './parser';
export type { VintedPaginationInfo } from './parser';
