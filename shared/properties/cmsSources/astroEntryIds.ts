// Astro's id rule for a file() loader whose data is an array, so Stacki lists the entries the build makes and no
// others. Verified on Astro 5, 6 and 7 (docs/cms-sources-astro-facts.md §1, astro/dist/content/loaders/file.js):
//   id = (row.id ?? row.slug)?.toString(); a row with no id (or an empty one) is skipped with a logged error;
//   a repeated id replaces the earlier row ("later row wins").
// Before this rule Stacki named an id-less row by its position (ids 0 1 2 3) while the build had none of them.
import { assert } from '../../core/assert';

/** One row the build keeps: its position in the array and its id. */
export interface KeptRow {
  readonly index: number;
  readonly id: string;
}

export interface ArrayIds {
  readonly kept: readonly KeptRow[];
  /** Positions of rows the build skips: no `id` or `slug`. */
  readonly skipped: readonly number[];
  /** Positions of rows a later row with the same id replaces. */
  readonly replaced: readonly number[];
}

/** The ids Astro gives an array's rows, in array order. The array is already bounded by the file reader. */
export function astroArrayIds(rows: readonly unknown[]): ArrayIds {
  const lastAt = new Map<string, number>();
  const ids: (string | undefined)[] = rows.map((row) => astroRowId(row));
  ids.forEach((id, index) => {
    if (id !== undefined) {
      lastAt.set(id, index);
    }
  });
  const kept: KeptRow[] = [];
  const skipped: number[] = [];
  const replaced: number[] = [];
  ids.forEach((id, index) => {
    if (id === undefined) {
      skipped.push(index);
    } else if (lastAt.get(id) === index) {
      kept.push({ index, id });
    } else {
      replaced.push(index);
    }
  });
  assert(kept.length + skipped.length + replaced.length === rows.length, 'Every row is kept, skipped or replaced');
  assert(new Set(kept.map((row) => row.id)).size === kept.length, 'Kept rows have distinct ids');
  return { kept, skipped, replaced };
}

/** One row's id as Astro computes it, or undefined where Astro skips the row. */
export function astroRowId(row: unknown): string | undefined {
  if (typeof row !== 'object' || row === null) {
    return undefined;
  }
  const fields: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(row));
  // `??` as Astro writes it: an `id` of 0 or false is kept, only null and undefined fall through to `slug`.
  const raw = fields['id'] ?? fields['slug'];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  // String() is toString() for JSON data: numbers, booleans, "[object Object]" and comma-joined arrays alike.
  const id = String(raw);
  return id.length === 0 ? undefined : id;
}
