// What a TypeScript suite uses of the declared-name lookups (allowlist.js).
export function oneOf<T>(allowed: readonly T[], value: unknown): T | undefined;
export function ownValue<T>(record: Readonly<Record<string, T>>, key: string): T | undefined;
