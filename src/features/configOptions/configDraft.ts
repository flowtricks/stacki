// The edits made inside one section's dialog before Done. Owner decision (2026-12-02): a dialog batches its edits
// into ONE "Review changes" and one undo step, instead of a review per control, so a draft holds each option's new
// value (undefined: back to Astro's default) until Done proposes them together. An edit that puts an option back to
// what the config already says leaves the draft, so the draft is exactly what Done would write. Pure: the screen
// keeps the draft in state and draws the rows through `draftedView`.
import { assert } from '../../../shared/core/assert';
import { isEditable } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigChange, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import type { ConfigRowModel } from './configModel';

/** Option id to its drafted value; an entry whose value is undefined takes the option out of the config. */
export type ConfigDraft = ReadonlyMap<string, ConfigLiteral | undefined>;

export const EMPTY_DRAFT: ConfigDraft = new Map();

// Values are plain data (strings, numbers, booleans, lists and objects of them), so their JSON is their identity.
function sameValue(left: ConfigLiteral | undefined, right: ConfigLiteral | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** What the config says now, as a draft value: its value when written plainly, undefined when Astro decides. */
function writtenValue(view: OptionView): ConfigLiteral | undefined {
  return view.state === 'value' ? view.value : undefined;
}

/** The draft after some edits; an edit back to what the config says drops the option from the draft. */
export function draftWith(draft: ConfigDraft, rows: ReadonlyMap<string, ConfigRowModel>, changes: readonly ConfigChange[]): ConfigDraft {
  const next = new Map(draft);
  for (const change of changes) {
    const row = rows.get(change.id);
    assert(row !== undefined, `draftWith: ${change.id} is an option of the catalog`);
    assert(isEditable(row.option), `draftWith: ${change.id} is an option the screen edits`);
    if (row.view.state === 'unset' || row.view.state === 'value') {
      if (sameValue(writtenValue(row.view), change.value)) {
        next.delete(change.id);
      } else {
        next.set(change.id, change.value);
      }
    } else {
      // A row set in code shows no control, so nothing can propose a change to it.
      assert(false, `draftWith: ${change.id} is set in code and never edited`);
    }
  }
  assert(next.size <= rows.size, 'draftWith: at most one entry per option');
  return next;
}

/** The view a row draws while its option is drafted: the drafted value, or Astro's default. */
export function draftedView(view: OptionView, draft: ConfigDraft): OptionView {
  if (!draft.has(view.id)) {
    return view;
  }
  const value = draft.get(view.id);
  if (value === undefined) {
    return { id: view.id, state: 'unset' };
  }
  // The code a drafted row would show under `{}` is what the review will write; until then it shows the old line.
  return { id: view.id, state: 'value', value, code: view.state === 'unset' ? '' : view.code };
}

/** The draft as the changes Done proposes, in the order they were first made. */
export function draftChanges(draft: ConfigDraft): readonly ConfigChange[] {
  const changes = [...draft.entries()].map(([id, value]) => ({ id, value }));
  assert(changes.length === draft.size, 'draftChanges: one change per drafted option');
  return changes;
}

/** Whether Done may send the draft in one request (the host's own bound, checked again where it is parsed). */
export function draftFits(draft: ConfigDraft): boolean {
  return draft.size <= CONFIG_OPTIONS_LIMITS.changesMax;
}

/** "Reset section": every option of the rows the config sets plainly and the screen may write, back to Astro's default. */
export function sectionResets(rows: readonly ConfigRowModel[]): readonly ConfigChange[] {
  const resets = rows
    .filter((row) => row.supported && isEditable(row.option) && row.view.state === 'value')
    .map((row) => ({ id: row.option.id, value: undefined }));
  assert(resets.length <= rows.length, 'sectionResets: at most one reset per row');
  return resets;
}
