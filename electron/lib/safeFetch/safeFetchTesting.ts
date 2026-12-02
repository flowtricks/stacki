// safeFetch with test seams: a resolver that answers without the network, a dial map that sends a checked public
// address to a local test server, and a test-only certificate authority. Only test suites import this file; the
// creator refuses to run unless STACKI_SAFE_FETCH_TEST_SEAMS=1 and outside Electron, and a test holds that no
// source file imports it (docs/safe-fetch.md, "Test seams").
import { SAFE_FETCH_LIMITS } from './safeFetchLimits';
import { createSafeFetcher, type SafeFetch, type SafeFetchSeams } from './safeFetcher';

export type { SafeFetchEvent, SafeFetchSeams } from './safeFetcher';
export { TEST_SEAMS_VARIABLE } from './safeFetcher';

export type TestSeamsInput = Pick<SafeFetchSeams, 'resolve' | 'dial' | 'ca'> & {
  readonly log?: SafeFetchSeams['log'];
  readonly loopbackAllowed?: boolean;
  readonly admission?: SafeFetchSeams['admission'];
  readonly now?: () => number;
};

export function createTestSafeFetch(input: TestSeamsInput): SafeFetch {
  return createSafeFetcher({
    kind: 'test',
    seams: {
      resolve: input.resolve,
      dial: input.dial,
      ca: input.ca,
      log: input.log ?? (() => undefined),
      loopbackAllowed: input.loopbackAllowed ?? false,
      admission: input.admission ?? SAFE_FETCH_LIMITS,
      now: input.now ?? Date.now,
    },
  });
}
