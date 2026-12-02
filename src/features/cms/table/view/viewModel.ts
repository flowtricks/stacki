// A saved view applied to the table's columns, and the changes a person makes to it, as pure functions of values.
// The title column is always first and always pinned, as Airtable's primary field is: it is never hidden, moved or
// unpinned. Every other field may be hidden, moved, pinned and resized. A view naming a field the schema no longer
// has is drawn without it (`fitView`), and says which keys it dropped so the table can tell the person once.
import { assert } from '../../../../../shared/core/assert';
import { CMS_VIEWS_LIMITS, type CmsView, type CmsViewCondition, type CmsViewSort } from '../../../../../shared/properties/cmsViews';
import type { TableColumn } from '../tableTypes';

export interface ArrangedColumns {
  /** The drawn columns: the title, the pinned fields, then the rest. */
  readonly columns: readonly TableColumn[];
  /** How many of them, from the start, stay put as the table scrolls sideways (the title counts). */
  readonly pinnedCount: number;
}

/** `all` is every column, the title first (tableColumns.ts shownColumns). */
export function arrangeColumns(all: readonly TableColumn[], view: CmsView): ArrangedColumns {
  const [title, ...fields] = all;
  assert(title !== undefined, 'arrangeColumns: a table has its title column');
  const ordered = orderedFields(fields, view.order);
  const hidden = new Set(view.hidden);
  const pinned = new Set(view.pinned);
  const shown = ordered.filter((column) => !hidden.has(column.key));
  const pinnedFields = shown.filter((column) => pinned.has(column.key));
  const rest = shown.filter((column) => !pinned.has(column.key));
  const columns = [title, ...pinnedFields, ...rest];
  assert(columns.length === shown.length + 1, 'arrangeColumns: every shown field is drawn once');
  return { columns, pinnedCount: 1 + pinnedFields.length };
}

/** Fields in the view's order; fields it does not name follow in the schema's order. */
export function orderedFields(fields: readonly TableColumn[], order: readonly string[]): readonly TableColumn[] {
  const byKey = new Map(fields.map((column) => [column.key, column]));
  const named = order.map((key) => byKey.get(key)).filter((column): column is TableColumn => column !== undefined);
  const namedKeys = new Set(named.map((column) => column.key));
  return [...named, ...fields.filter((column) => !namedKeys.has(column.key))];
}

export interface FittedView {
  readonly view: CmsView;
  /** Field keys the view named that the table has no column for. */
  readonly dropped: readonly string[];
}

/** The view with every key the table lacks left out, and the title kept out of the hidden and pinned lists. */
export function fitView(view: CmsView, keys: ReadonlySet<string>, titleKey: string): FittedView {
  const dropped = new Set<string>();
  const known = (key: string) => {
    if (keys.has(key)) {
      return true;
    }
    dropped.add(key);
    return false;
  };
  const fieldOnly = (key: string) => key !== titleKey && known(key);
  const widths: Record<string, number> = {};
  for (const [key, width] of Object.entries(view.widths)) {
    if (known(key)) {
      widths[key] = width;
    }
  }
  const fitted: CmsView = {
    ...view,
    order: view.order.filter(fieldOnly),
    hidden: view.hidden.filter(fieldOnly),
    pinned: view.pinned.filter(fieldOnly),
    widths,
    sorts: view.sorts.filter((sort) => known(sort.field)),
    filter: { ...view.filter, conditions: view.filter.conditions.filter((condition) => known(condition.field)) },
    group: view.group !== undefined && known(view.group.field) ? view.group : undefined,
  };
  assert(fitted.sorts.length <= view.sorts.length, 'fitView: only drops');
  return { view: fitted, dropped: [...dropped].sort() };
}

/**
 * The view with `key` moved to sit before `before` (or last, when `before` is undefined) among the fields, in the
 * pinned or unpinned zone: dropping a field among pinned ones pins it, among the others unpins it, as moving a field
 * across Airtable's freeze line does. `fields` is the arranged field order without the title.
 */
export function movedField(
  view: CmsView,
  fields: readonly string[],
  move: { readonly key: string; readonly before: string | undefined; readonly pinned: boolean },
): CmsView {
  assert(fields.includes(move.key), 'movedField: the moved field is a field');
  assert(move.before !== move.key, 'movedField: a field is not moved before itself');
  const rest = fields.filter((key) => key !== move.key);
  const at = move.before === undefined ? rest.length : rest.indexOf(move.before);
  const order = [...rest.slice(0, at < 0 ? rest.length : at), move.key, ...rest.slice(at < 0 ? rest.length : at)];
  const pinned = move.pinned ? [...view.pinned.filter((key) => key !== move.key), move.key] : view.pinned.filter((key) => key !== move.key);
  assert(order.length === fields.length, 'movedField: every field keeps its place in the order');
  return { ...view, order, pinned: order.filter((key) => pinned.includes(key)) };
}

/** The view with one field shown or hidden. */
export function withHidden(view: CmsView, key: string, how: { readonly hidden: boolean }): CmsView {
  const rest = view.hidden.filter((entry) => entry !== key);
  return { ...view, hidden: how.hidden ? [...rest, key].slice(0, CMS_VIEWS_LIMITS.fieldsMax) : rest };
}

/** The view with one field pinned at the end of the pinned ones, or unpinned. */
export function withPinned(view: CmsView, key: string, how: { readonly pinned: boolean }): CmsView {
  const rest = view.pinned.filter((entry) => entry !== key);
  return { ...view, pinned: how.pinned ? [...rest, key].slice(0, CMS_VIEWS_LIMITS.fieldsMax) : rest };
}

/** The view sorted by one field alone (a header menu's A to Z): Airtable's header sort replaces the sorts. */
export function withOnlySort(view: CmsView, sort: CmsViewSort): CmsView {
  return { ...view, sorts: [sort] };
}

/** The view with a condition on `field` added, its operator the first one the field offers. */
export function withCondition(view: CmsView, condition: CmsViewCondition): CmsView {
  if (view.filter.conditions.length >= CMS_VIEWS_LIMITS.conditionsMax) {
    return view;
  }
  return { ...view, filter: { ...view.filter, conditions: [...view.filter.conditions, condition] } };
}

/** The view with a column's width set, clamped to the bounds the file holds. */
export function withWidth(view: CmsView, key: string, widthPx: number): CmsView {
  const width = Math.round(Math.min(Math.max(widthPx, CMS_VIEWS_LIMITS.widthPxMin), CMS_VIEWS_LIMITS.widthPxMax));
  assert(width >= CMS_VIEWS_LIMITS.widthPxMin, 'withWidth: never narrower than the minimum');
  assert(width <= CMS_VIEWS_LIMITS.widthPxMax, 'withWidth: never wider than the maximum');
  return { ...view, widths: { ...view.widths, [key]: width } };
}

/** A new id, unique among `taken`: short, so the file stays readable. */
export function freshId(prefix: string, taken: readonly string[]): string {
  // Bounded: a 6-character random id collides with a list of at most a few dozen ids almost never, and 16 tries end it.
  for (let attempt = 0; attempt < 16; attempt++) {
    const id = `${prefix}${Math.random().toString(36).slice(2, 8)}`;
    if (!taken.includes(id)) {
      return id;
    }
  }
  const id = `${prefix}${Date.now().toString(36)}${taken.length}`;
  assert(!taken.includes(id), 'freshId: the fallback id is new');
  return id;
}

/** Two views draw the same table: a saved one and the one on screen, for the "unsaved changes" mark. */
export function sameView(left: CmsView, right: CmsView): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Where a field dragged to position `index` among the other fields (0 is first) lands: before which field, and
 * whether it is pinned. Among the pinned fields it pins; past them it unpins; right at the boundary it keeps what it
 * was, so a small drag never pins or unpins by accident.
 */
export function dropTarget(
  fields: readonly string[],
  pinned: ReadonlySet<string>,
  move: { readonly key: string; readonly index: number },
): { readonly key: string; readonly before: string | undefined; readonly pinned: boolean } {
  assert(fields.includes(move.key), 'dropTarget: the moved field is a field');
  const rest = fields.filter((key) => key !== move.key);
  const index = Math.min(Math.max(move.index, 0), rest.length);
  const pinnedRest = rest.filter((key) => pinned.has(key)).length;
  const isPinned = index < pinnedRest ? true : index > pinnedRest ? false : pinned.has(move.key);
  assert(index <= rest.length, 'dropTarget: the place is among the fields');
  return { key: move.key, before: rest[index], pinned: isPinned };
}
