// A spread reading (src/editor/spread) as a prop field shows it: the value to
// draw, what the field's spread chip says, and which of the control's writes
// reach the file. The spread is never written: a field writes only its own
// attribute.

import type { Attr } from '../../../../shared/page/pageNode';
import { LIMITS } from '../../../../shared/core/limits';
import type { MessageKey } from '../../../../shared/properties/i18n/messageRef';
import type { SpreadFieldReading, SpreadValue } from '../../../editor/spread/spreadFields';
import { valueCode } from '../../../editor/spread/spreadValue';
import type { FieldDefinition } from '../propRules';
import { arrayItems, objectFields } from '../arrayValue';

export interface SpreadMarkText {
  /** `filled`: the value comes from the spread. `maybe`: it may. `overrides`: the tag's own value beats it (a tooltip only). */
  readonly tone: 'filled' | 'maybe' | 'overrides';
  readonly source: string;
  readonly tip: MessageKey;
}

export interface SpreadView {
  /** The value the control draws; undefined draws it empty. */
  readonly shown: Attr | undefined;
  /** The value cannot be known: the control marks no choice and shows no default as chosen. */
  readonly unknown: boolean;
  /** The value shown is the spread's, not the tag's. */
  readonly fromSpread: boolean;
  /** The prop reaches the component without a written attribute, so it is not reported missing. */
  readonly supplies: boolean;
  /** A written attribute that the spread replaces has no effect. */
  readonly replaced: boolean;
  readonly mark: SpreadMarkText | undefined;
}

/**
 * The mark a field carries inside it: where the spread passes, or may pass, the value the field stands for. A field
 * showing the tag's own value carries none; its label's tooltip says how the spread relates to it.
 */
export function spreadInField(view: SpreadView | undefined): SpreadMarkText | undefined {
  if (view === undefined) {
    return undefined;
  }
  return view.unknown || (view.fromSpread && view.supplies) ? view.mark : undefined;
}

type Shown = { readonly kind: 'attr'; readonly attr: Attr | undefined } | { readonly kind: 'unknown' };

const UNKNOWN_SHOWN: Shown = { kind: 'unknown' };

export function spreadView(reading: SpreadFieldReading, field: FieldDefinition, written: Attr | undefined): SpreadView {
  const state = reading.field;
  const own = { shown: written, unknown: false, fromSpread: false, supplies: false, replaced: false, mark: undefined };
  switch (state.kind) {
    case 'none':
      return own;
    case 'overrides':
      return { ...own, mark: { tone: 'overrides', source: state.source, tip: 'props.spread.overrides' } };
    case 'adds':
      return { ...own, mark: { tone: 'maybe', source: state.source, tip: 'props.spread.addsClasses' } };
    case 'maybe':
      return state.showsWritten
        ? { ...own, supplies: true, mark: { tone: 'maybe', source: state.source, tip: 'props.spread.mayReplace' } }
        : { ...own, shown: undefined, unknown: true, supplies: true, mark: { tone: 'maybe', source: state.source, tip: 'props.spread.may' } };
    case 'filled': {
      const shown = shownValue(state.value, field);
      const nothing = isNothing(state.value);
      return {
        shown: shown.kind === 'attr' ? shown.attr : undefined,
        unknown: shown.kind === 'unknown',
        fromSpread: true,
        supplies: !nothing,
        replaced: state.replacesWritten,
        mark: { tone: 'filled', source: state.source, tip: filledTip({ value: state.value, shown, replaces: state.replacesWritten }) },
      };
    }
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

function filledTip(filled: { readonly value: SpreadValue; readonly shown: Shown; readonly replaces: boolean }): MessageKey {
  const { value, shown, replaces } = filled;
  if (replaces) {
    return 'props.spread.replaced';
  }
  if (shown.kind === 'unknown') {
    return 'props.spread.unknown';
  }
  if (isNothing(value)) {
    return 'props.spread.nothing';
  }
  return value.kind !== 'unknown' && value.varies ? 'props.spread.example' : 'props.spread.from';
}

function isNothing(value: SpreadValue): boolean {
  return value.kind === 'primitive' && value.value === undefined;
}

// The attribute that would pass the same value, when this field's control can draw it truthfully.
function shownValue(value: SpreadValue, field: FieldDefinition): Shown {
  switch (value.kind) {
    case 'unknown':
      return UNKNOWN_SHOWN;
    case 'primitive':
      return shownPrimitive(value, field);
    case 'asset':
      return field.type === 'boolean' || field.type === 'number' || field.type === 'enum'
        ? UNKNOWN_SHOWN
        : { kind: 'attr', attr: { type: 'expr', value: value.name } };
    case 'array':
    case 'object': {
      const code = valueCode(value);
      const drawn = code !== undefined && drawsCode(field, code);
      return drawn ? { kind: 'attr', attr: { type: 'expr', value: code } } : UNKNOWN_SHOWN;
    }
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

function shownPrimitive(literal: Extract<SpreadValue, { readonly kind: 'primitive' }>, field: FieldDefinition): Shown {
  const value = literal.value;
  if (value === undefined) {
    return { kind: 'attr', attr: undefined };
  }
  // A switch draws only true and false: anything else would be drawn as a choice nobody made.
  if (field.type === 'boolean' && typeof value !== 'boolean') {
    return UNKNOWN_SHOWN;
  }
  if (typeof value === 'string') {
    return value.length > LIMITS.attrCharsMax ? UNKNOWN_SHOWN : { kind: 'attr', attr: { type: 'string', value } };
  }
  return { kind: 'attr', attr: { type: 'expr', value: String(value) } };
}

function drawsCode(field: FieldDefinition, code: string): boolean {
  if (field.type === 'attrs') {
    return objectFields(code) !== undefined;
  }
  if (field.type !== 'code') {
    return false;
  }
  return field.codeKind === 'object' ? objectFields(code) !== undefined : arrayItems(code, 0, 'bindable') !== undefined;
}

export type SpreadWrite =
  /** Written as any edit is. */
  | 'write'
  /** The control said what is already so: nothing to write. */
  | 'ignore'
  /** The control asked for a value taken away that only the spread supplies. */
  | 'refuse';

export function spreadWrite(
  view: SpreadView,
  edit: { readonly written: Attr | undefined; readonly next: Attr | undefined; readonly immediate: boolean },
): SpreadWrite {
  const { written, next } = edit;
  if (next === undefined) {
    if (written !== undefined) {
      return 'write';
    }
    if (!view.fromSpread && !view.unknown) {
      return 'write';
    }
    // Typing that empties a field is on its way somewhere; a Remove press is not.
    return edit.immediate && (view.supplies || view.unknown) ? 'refuse' : 'ignore';
  }
  // Opening or leaving a field can hand its value back; that must not pin the spread's value to the tag.
  const echoed = view.fromSpread && view.shown !== undefined && sameAttr(view.shown, next);
  return echoed ? 'ignore' : 'write';
}

function sameAttr(left: Attr, right: Attr): boolean {
  if (left.type === 'bare' || right.type === 'bare') {
    return left.type === right.type;
  }
  return left.type === right.type && left.value === right.value;
}

/** The words a spread value reads as in an empty field, when it is words or a number. */
export function spreadText(view: SpreadView): string | undefined {
  const shown = view.shown;
  return view.fromSpread && shown !== undefined && shown.type !== 'bare' ? shown.value : undefined;
}
