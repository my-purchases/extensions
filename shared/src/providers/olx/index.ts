export {
  getOlxDomain,
  isOlxHost,
  isOlxOrderApiUrl,
  looksLikeOlxOrderResponse,
} from './interceptor';
export { extractOlxPagination, parseOlxApiResponse } from './parser';
export type { OlxPaginationInfo } from './parser';
