// What a TypeScript suite uses of the bounded waits (waitFor.js).
export interface WaitOptions<T> {
  readonly what: string;
  readonly read: () => T | Promise<T>;
  readonly until: (value: T) => boolean;
  readonly pollCountMax?: number;
  readonly pollIntervalMs?: number;
}

/** The last value observed, and whether `until` held for it within the polls. */
export interface PollOutcome<T> {
  readonly kind: 'reached' | 'timedOut';
  readonly value: T;
  readonly pollCount: number;
}

export function pollUntil<T>(options: WaitOptions<T>): Promise<PollOutcome<T>>;
export function waitFor<T>(options: WaitOptions<T>): Promise<T>;
export function waitForSteady<T>(options: WaitOptions<T> & { readonly steadyPollCount?: number; readonly now?: () => number }): Promise<T>;

declare const waits: {
  readonly waitFor: <T>(options: WaitOptions<T>) => Promise<T>;
};

export default waits;
