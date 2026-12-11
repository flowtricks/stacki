// A content collection ordered by a number field, and a drag that reorders it.
//
// Astro keeps no order for a collection of its own: getCollection() sorts by id
// in Astro 6 and 7, so a site that shows its entries in a chosen order sorts them
// by a field it reads. A number field named `order` is the common convention, so
// a collection whose schema has one is listed by it and may be dragged. A drag
// writes new values to that field only, to as few entries as it can:
//
// 1. Where the neighbours it lands between leave room (10 and 20), the moved
//    entry alone takes a whole number between them, so one file changes.
// 2. Otherwise the values the entries already hold are handed out again in the
//    new order, so only the entries between the two ends of the move change.
// 3. Where the values are missing or repeat, the entries are numbered 1, 2, 3.
//
// Fewer files written means a smaller change to review and to publish: Studio
// commits a drag's files together (studio/src/features/cms/cmsCommit.ts).
//
// Free of Node imports: the planning is pure, the service writes what it plans.
import { assert } from '../../shared/core/assert';
import type { RemoteMove } from '../../shared/properties/cmsRemote';
import type { RemoteSchemaField } from '../../shared/properties/cmsRemoteSchema';

/** The name of the field a collection is ordered by. */
export const ORDER_FIELD = 'order';

/** One entry as ordering sees it: its id, and its order value where it holds a finite number. */
export interface OrderedItem {
  readonly id: string;
  readonly value: number | undefined;
}

/** A value to write: the entry, and the order value it takes. */
export interface OrderChange {
  readonly id: string;
  readonly value: number;
}

/** The field a collection is ordered by: a top-level number field named `order`, or none. */
export function orderFieldOf(fields: readonly RemoteSchemaField[]): string | undefined {
  const field = fields.find((each) => each.name === ORDER_FIELD);
  if (field === undefined) {
    return undefined;
  }
  return field.type.kind === 'number' ? field.name : undefined;
}

/** An entry's order value: a finite number, or undefined for anything else. */
export function orderValueOf(data: unknown, field: string): number | undefined {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return undefined;
  }
  const value: unknown = Object.getOwnPropertyDescriptor(data, field)?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * The items by their order value, lowest first. Equal values keep the order they
 * were given in; items without a value follow every item with one, in their
 * given order too, as a site's `a.data.order - b.data.order` leaves them.
 */
export function sortByOrder<T>(items: readonly T[], valueOf: (item: T) => number | undefined): readonly T[] {
  const ranked = items.map((item, index) => ({ item, index, value: valueOf(item) }));
  ranked.sort((left, right) => {
    if (left.value !== undefined) {
      if (right.value !== undefined) {
        return left.value - right.value || left.index - right.index;
      }
      return -1;
    }
    if (right.value !== undefined) {
      return 1;
    }
    return left.index - right.index;
  });
  assert(ranked.length === items.length, 'Sorting keeps every item');
  return ranked.map(({ item }) => item);
}

/**
 * The values to write so `move.id` lands between `move.after` and `move.before`
 * in `items`, which are listed in their current order. Answers no changes when
 * the entry is already there. Throws in words when the move names an entry the
 * list does not hold: the list changed since the panel read it.
 */
export function planOrderMove(items: readonly OrderedItem[], move: Pick<RemoteMove, 'id' | 'after' | 'before'>): readonly OrderChange[] {
  const moved = items.find((item) => item.id === move.id);
  if (moved === undefined) {
    throw new Error('This entry is no longer in the collection. Reload the list and drag it again.');
  }
  const rest = items.filter((item) => item.id !== move.id);
  const at = landingIndex(rest, move);
  if (at === items.indexOf(moved)) {
    return [];
  }
  const between = valueBetween(rest[at - 1]?.value, rest[at]?.value, { first: at === 0, last: at === rest.length });
  if (between !== undefined && strictlyRising(items)) {
    return [{ id: moved.id, value: between }];
  }
  const order = [...rest.slice(0, at), moved, ...rest.slice(at)];
  assert(order.length === items.length, 'A move keeps every entry');
  const slots = slotValues(items);
  const changes: OrderChange[] = [];
  for (const [index, item] of order.entries()) {
    const value = slots[index];
    assert(value !== undefined, 'Every position has a value');
    if (item.value !== value) {
      changes.push({ id: item.id, value });
    }
  }
  return changes;
}

// Where in `rest` (the list without the moved entry) the entry goes: right after
// `after`, else right before `before`, else at the start when neither is named.
function landingIndex(rest: readonly OrderedItem[], move: Pick<RemoteMove, 'after' | 'before'>): number {
  if (move.after !== undefined) {
    const index = rest.findIndex((item) => item.id === move.after);
    if (index < 0) {
      throw new Error('The entry it was dropped next to is no longer in the collection. Reload the list and drag it again.');
    }
    return index + 1;
  }
  if (move.before !== undefined) {
    const index = rest.findIndex((item) => item.id === move.before);
    if (index < 0) {
      throw new Error('The entry it was dropped next to is no longer in the collection. Reload the list and drag it again.');
    }
    return index;
  }
  return 0;
}

/** The order value a new entry takes so it lists last: one past the highest, or 1 in a collection with none. */
export function nextOrderValue(values: readonly (number | undefined)[]): number {
  let highest: number | undefined = undefined;
  for (const value of values) {
    if (value !== undefined && (highest === undefined || value > highest)) {
      highest = value;
    }
  }
  return highest === undefined ? 1 : Math.floor(highest) + 1;
}

// A whole number strictly between the neighbours the entry lands between, or undefined where they leave no room. At
// the end of the list it is one past the last value; at the start it is halfway down to zero, as long as that stays
// at 1 or above, so a site's numbering never turns negative.
function valueBetween(previous: number | undefined, next: number | undefined, at: { readonly first: boolean; readonly last: boolean }): number | undefined {
  if (at.last) {
    return previous === undefined ? undefined : Math.floor(previous) + 1;
  }
  if (next === undefined) {
    return undefined;
  }
  const lower = at.first ? 0 : previous;
  if (lower === undefined) {
    return undefined;
  }
  const value = Math.floor((lower + next) / 2);
  if (value > lower) {
    if (value < next) {
      return value >= 1 ? value : undefined;
    }
  }
  return undefined;
}

// Whether every item holds a value and each is higher than the one before: only then is a value between two
// neighbours a position, rather than a tie with another entry.
function strictlyRising(items: readonly OrderedItem[]): boolean {
  let previous: number | undefined = undefined;
  for (const item of items) {
    if (item.value === undefined) {
      return false;
    }
    if (previous !== undefined && item.value <= previous) {
      return false;
    }
    previous = item.value;
  }
  return true;
}

// The value each position holds after a move: the list's own values when every
// item has one and they rise strictly, otherwise 1, 2, 3 for every position.
function slotValues(items: readonly OrderedItem[]): readonly number[] {
  const kept: number[] = [];
  for (const item of items) {
    const previous = kept.at(-1);
    if (item.value === undefined) {
      return items.map((_, index) => index + 1);
    }
    if (previous !== undefined && item.value <= previous) {
      return items.map((_, index) => index + 1);
    }
    kept.push(item.value);
  }
  return kept;
}
