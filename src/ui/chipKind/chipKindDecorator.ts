// Writes each chip's kind onto it, wherever it is drawn. The editors that make
// chips (BindInput, RichContent, ExprInput's widgets, DataChip...) each own their
// DOM, so rather than teach every one of them, one watcher over a region of the
// app finds every `.expr-chip` that appears or is repointed, and sets two
// attributes: the kind (which the icon stylesheet draws, chipIcons.tsx) and the
// kind's spoken name, and, where a host states it (chipHostFacts.ts), the chip's
// state and note. The chip's class, its `data-expr`/`data-full`, its text and
// its children are never touched, so copying, selecting and editing a chip work
// exactly as before.

import { assert } from '../../../shared/core/assert';
import { CHIP_KIND_ATTRIBUTE, CHIP_KIND_LABEL_ATTRIBUTE } from './chipIcons';
import { CHIP_KINDS, type ChipFacts, type ChipKind, type ChipValue } from './chipKind';
import { CHIP_FACTS_ATTRIBUTE, CHIP_NOTE_ATTRIBUTE, CHIP_STATE_ATTRIBUTE, hostFactOf } from './chipHostFacts';

/** How a region resolves its chips: the kind for a chip's text, and a kind's spoken name. */
export interface ChipResolver {
  readonly facts: (text: string, expected: ChipKind | undefined) => ChipFacts;
  readonly name: (kind: ChipKind) => string;
}

/** Told what each chip stands for after it is decorated: how a chip's picture is found (chipPictures.ts). */
export type ChipValueListener = (chip: Element, value: ChipValue) => void;

export const CHIP_SELECTOR = '.expr-chip';
/** Set on a field around chips: the kind of value the field takes, for chips whose own value is not known. */
export const CHIP_EXPECT_ATTRIBUTE = 'data-chip-expect';

// Chips decorated in one pass. A panel shows tens; more than this is a runaway, and the rest wait for the next change.
export const CHIP_DECORATE_MAX = 2000;

/**
 * What a chip stands for: the whole path of a chip reached through `?`
 * (`data-full`), else the expression it writes (`data-expr`, without the
 * braces the Content field keeps around it), else its text.
 */
export function chipTextOf(chip: Element): string {
  const full = chip.getAttribute('data-full');
  if (full !== null && full !== '') {
    return full;
  }
  const written = chip.getAttribute('data-expr');
  if (written !== null && written !== '') {
    const braced = written.startsWith('{') && written.endsWith('}');
    return braced ? written.slice(1, -1) : written;
  }
  return chip.textContent ?? '';
}

function expectedOf(chip: Element): ChipKind | undefined {
  const holder = chip.closest(`[${CHIP_EXPECT_ATTRIBUTE}]`);
  const value = holder?.getAttribute(CHIP_EXPECT_ATTRIBUTE) ?? '';
  return CHIP_KINDS.find((kind) => kind === value);
}

/**
 * What is known about `chip`'s value: what its host says on the field around it (chipHostFacts.ts) first, since the
 * host holds the value itself; else what `resolver` reads, with the kind its field expects as the fallback.
 */
export function chipFactsOf(chip: Element, resolver: ChipResolver): ChipFacts {
  const text = chipTextOf(chip);
  const hosted = hostFactOf(chip, text);
  if (hosted !== undefined) {
    return { value: hosted.value, source: 'host', tip: hosted.tip };
  }
  return resolver.facts(text, expectedOf(chip));
}

// Sets `name` to `value` on `chip`, or removes it for undefined, touching the attribute only when it changes.
function writeAttribute(chip: Element, name: string, value: string | undefined): void {
  if (value === undefined) {
    if (chip.hasAttribute(name)) {
      chip.removeAttribute(name);
    }
  } else if (chip.getAttribute(name) !== value) {
    chip.setAttribute(name, value);
  }
}

/** Writes `chip`'s kind and spoken name, touching each attribute only when it changes. */
export function decorateChip(chip: Element, resolver: ChipResolver, onValue?: ChipValueListener): ChipKind {
  assert(chip.matches(CHIP_SELECTOR), 'decorateChip: a chip');
  const { value } = chipFactsOf(chip, resolver);
  // A host's state and note ride on the chip itself, so the stylesheet dims it and draws the note after its path.
  const hosted = hostFactOf(chip, chipTextOf(chip));
  writeAttribute(chip, CHIP_STATE_ATTRIBUTE, hosted?.state);
  writeAttribute(chip, CHIP_NOTE_ATTRIBUTE, hosted?.note);
  if (chip.getAttribute(CHIP_KIND_ATTRIBUTE) !== value.kind) {
    chip.setAttribute(CHIP_KIND_ATTRIBUTE, value.kind);
  }
  const label = resolver.name(value.kind);
  if (chip.getAttribute(CHIP_KIND_LABEL_ATTRIBUTE) !== label) {
    chip.setAttribute(CHIP_KIND_LABEL_ATTRIBUTE, label);
  }
  assert(chip.getAttribute(CHIP_KIND_ATTRIBUTE) === value.kind, 'decorateChip: the kind is written');
  onValue?.(chip, value);
  return value.kind;
}

/** Decorates `root` itself if it is a chip, and every chip inside it; the count decorated. */
export function decorateWithin(root: Element, resolver: ChipResolver, onValue?: ChipValueListener): number {
  let count = 0;
  if (root.matches(CHIP_SELECTOR)) {
    decorateChip(root, resolver, onValue);
    count++;
  }
  for (const chip of root.querySelectorAll(CHIP_SELECTOR)) {
    if (count < CHIP_DECORATE_MAX) {
      decorateChip(chip, resolver, onValue);
      count++;
    } else {
      break;
    }
  }
  assert(count <= CHIP_DECORATE_MAX + 1, 'decorateWithin: bounded');
  return count;
}

/**
 * Decorates every chip under `root` now, and every chip added or repointed
 * later, until the returned function stops it. The watcher listens only for
 * added nodes and the two attributes that say what a chip stands for; the
 * attributes it writes itself are not among them, so it never wakes itself.
 */
export function watchChips(root: Element, resolver: ChipResolver, onValue?: ChipValueListener): () => void {
  decorateWithin(root, resolver, onValue);
  const view = root.ownerDocument.defaultView;
  assert(view !== null, 'watchChips: the region is in a window');
  const observer = new view.MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target;
        if (target instanceof view.Element) {
          if (target.matches(CHIP_SELECTOR)) {
            decorateChip(target, resolver, onValue);
          } else if (target.hasAttribute(CHIP_FACTS_ATTRIBUTE)) {
            // A host's facts changed (a value was set or cleared) while its chips stayed: each chip is read again.
            decorateWithin(target, resolver, onValue);
          }
        }
      } else {
        for (const node of record.addedNodes) {
          if (node instanceof view.Element) {
            decorateWithin(node, resolver, onValue);
          }
        }
      }
    }
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-expr', 'data-full', CHIP_FACTS_ATTRIBUTE] });
  return () => observer.disconnect();
}
