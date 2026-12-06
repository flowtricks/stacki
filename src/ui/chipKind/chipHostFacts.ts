// What a host knows about the chips of one field, said on the field around them. The window's resolver
// (chipKind.ts) reads a chip's kind from the file it is drawn for; a host that holds the chip's value itself knows
// better. A loop item's Settings (src/app/shell/dynamicFieldStates.ts) knows each prop the component declares and what
// the item's CMS data holds for it, so `props.theme` is text, `props.features` a list of 3, and an absent key is "Not
// set". The host writes those facts, by chip path, on the field's holder (`data-chip-facts`); the window's chip watcher
// (chipKindDecorator.ts) reads them first, and draws a fact's state and note onto the chip it names.
//
// The attribute is written by the app's own code, but it is still read as data: it is parsed and checked before use,
// and a holder whose attribute does not parse says nothing.

import { assert } from '../../../shared/core/assert';
import { CHIP_KINDS, type ChipKind, type ChipValue } from './chipKindTypes';

/** Set on a field around chips: what the host knows about each chip in it, by the chip's path. */
export const CHIP_FACTS_ATTRIBUTE = 'data-chip-facts';
/** Written on a chip whose fact has a state: `missing` (dimmed) or `required` (dimmed, with a warning tint). */
export const CHIP_STATE_ATTRIBUTE = 'data-chip-state';
/** Written on a chip whose fact has a note: the words the chip shows after its path ("Not set"). */
export const CHIP_NOTE_ATTRIBUTE = 'data-chip-note';

export const CHIP_HOST_STATES = ['missing', 'required'] as const;
export type ChipHostState = (typeof CHIP_HOST_STATES)[number];

/** One chip's facts as its host knows them. */
export interface ChipHostFact {
  readonly value: ChipValue;
  /** What the chip holds now, or why it holds nothing: the tooltip adds it after the kind. */
  readonly tip?: string | undefined;
  /** Shown after the chip's path, in the chip, while the value is not set. */
  readonly note?: string | undefined;
  readonly state?: ChipHostState | undefined;
}

/** `facts` as the holder's attribute value. */
export function chipFactsAttribute(facts: ReadonlyMap<string, ChipHostFact>): string {
  const out: Record<string, ChipHostFact> = {};
  for (const [path, fact] of facts) {
    assert(path.length > 0, 'chipFactsAttribute: a fact names a chip path');
    out[path] = fact;
  }
  return JSON.stringify(out);
}

/** The fact the nearest holder around `chip` gives for `path`, or undefined when no holder says anything about it. */
export function hostFactOf(chip: Element, path: string): ChipHostFact | undefined {
  const holder = chip.closest(`[${CHIP_FACTS_ATTRIBUTE}]`);
  if (holder === null) {
    return undefined;
  }
  return parseChipFacts(holder.getAttribute(CHIP_FACTS_ATTRIBUTE) ?? '').get(path);
}

// The last attribute read and what it parsed to: a field's chips all read the same holder, one parse serves them.
let lastParsed: { readonly text: string; readonly facts: ReadonlyMap<string, ChipHostFact> } | undefined;

/** The facts an attribute holds; an empty map for one that does not parse. */
export function parseChipFacts(text: string): ReadonlyMap<string, ChipHostFact> {
  if (lastParsed?.text === text) {
    return lastParsed.facts;
  }
  const facts = new Map<string, ChipHostFact>();
  let raw: unknown;
  try {
    const parsed: unknown = JSON.parse(text);
    raw = parsed;
  } catch (error: unknown) {
    void error;
    raw = undefined;
  }
  if (isPlainRecord(raw)) {
    for (const [path, entry] of Object.entries(raw)) {
      const fact = parseFact(entry);
      if (fact !== undefined && path.length > 0) {
        facts.set(path, fact);
      }
    }
  }
  lastParsed = { text, facts };
  return facts;
}

function parseFact(input: unknown): ChipHostFact | undefined {
  if (!isPlainRecord(input)) {
    return undefined;
  }
  const value = input['value'];
  if (!isPlainRecord(value)) {
    return undefined;
  }
  const kind = CHIP_KINDS.find((candidate) => candidate === value['kind']);
  if (kind === undefined) {
    return undefined;
  }
  const count = value['count'];
  const state = CHIP_HOST_STATES.find((candidate) => candidate === input['state']);
  return {
    value: chipValue(kind, typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined),
    tip: optionalText(input['tip']),
    note: optionalText(input['note']),
    state,
  };
}

function chipValue(kind: ChipKind, count: number | undefined): ChipValue {
  return count === undefined ? { kind } : { kind, count };
}

function optionalText(input: unknown): string | undefined {
  return typeof input === 'string' && input.length > 0 ? input : undefined;
}

function isPlainRecord(input: unknown): input is Readonly<Record<string, unknown>> {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}
