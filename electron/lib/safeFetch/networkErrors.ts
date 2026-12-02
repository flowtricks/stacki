// A thrown network error, as one of safeFetch's problem codes. Only operating failures become values (AGENTS.md §3):
// an assertion failure is rethrown so a programmer error still crashes, never hidden as "couldn't connect".
import { toRecord } from '../../../shared/core/record';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import { SAFE_FETCH_LIMITS } from './safeFetchLimits';

export type NetworkPhase = 'resolve' | 'connect' | 'response';

const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NODATA', 'EAI_NONAME', 'ENODATA', 'ESERVFAIL', 'ETIMEOUT']);
// OpenSSL's certificate verification codes, as Node reports them.
const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'EPROTO',
  'HOSTNAME_MISMATCH',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

export function problemOfNetworkError(error: unknown, phase: NetworkPhase): FetchProblem {
  if (error instanceof Error && error.message.startsWith('Assertion failed')) {
    throw error;
  }
  const record = toRecord(error);
  if (record?.['name'] === 'AbortError' || record?.['name'] === 'TimeoutError') {
    return { code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.connectTimeoutMs };
  }
  const code = typeof record?.['code'] === 'string' ? record['code'] : '';
  if (phase === 'resolve') {
    return { code: 'dns-failure' };
  }
  if (DNS_CODES.has(code)) {
    return { code: 'dns-failure' };
  }
  if (TLS_CODES.has(code) || code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_') || code.startsWith('CERT_')) {
    return { code: 'tls-failure' };
  }
  // Node's HTTP parser: oversized headers (HPE_HEADER_OVERFLOW), a malformed status line, a broken chunk.
  if (code.startsWith('HPE_')) {
    return { code: 'bad-response' };
  }
  return phase === 'response' ? { code: 'bad-response' } : { code: 'connect-failure' };
}
