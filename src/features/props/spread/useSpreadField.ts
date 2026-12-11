// A prop field's value where its tag has spreads: what the control draws, and
// what its edits may write (spreadDisplay.ts). The field's own attribute is the
// only thing written; a spread and the object it spreads are never touched.

import { useEffect, useState } from 'react';
import type { Attr } from '../../../../shared/page/pageNode';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import type { SpreadFieldReading } from '../../../editor/spread/spreadFields';
import { reportActionToast } from '../../../ui/errorNotices';
import type { FieldDefinition } from '../propRules';
import type { ValueChange } from '../bindingTypes';
import { spreadText, spreadView, spreadWrite, type SpreadView } from './spreadDisplay';

export interface SpreadFieldInput {
  readonly spread: SpreadFieldReading | undefined;
  readonly field: FieldDefinition;
  readonly written: Attr | undefined;
  readonly nodeKey: string | undefined;
  readonly onChange: ValueChange;
  readonly translate: Translator;
}

export interface SpreadFieldState {
  readonly view: SpreadView | undefined;
  /** The value the control draws. */
  readonly shown: Attr | undefined;
  readonly onChange: ValueChange;
  /** What an empty control says in place of a default, where a spread supplies the prop: the value being typed over,
   * or nothing, since the chip in the field already names the spread (SpreadMark.tsx). */
  readonly placeholder: string | undefined;
  /** No choice is marked: the spread passes a value that cannot be known. */
  readonly unknown: boolean;
  /** A choice equal to the default is still written: removing the attribute would bring the spread back. */
  readonly keepsDefault: boolean;
  /** The field was left: it stops showing as emptied. */
  readonly leave: () => void;
}

export function useSpreadField(input: SpreadFieldInput): SpreadFieldState {
  const { spread, field, written, nodeKey, onChange, translate } = input;
  const view = spread === undefined ? undefined : spreadView(spread, field, written);
  // Clearing a field removes the tag's value, and the spread's comes back. While
  // the person is still in the field it stays empty, so they can type the next
  // value instead of finding the spread's one in the way.
  const [emptied, setEmptied] = useState(false);
  useEffect(() => setEmptied(false), [nodeKey, field.name]);
  if (spread === undefined || view === undefined || (view.mark === undefined && !spread.underneath)) {
    return { view, shown: written, onChange, placeholder: undefined, unknown: false, keepsDefault: false, leave: () => undefined };
  }
  const write: ValueChange = (given, immediate) => {
    // Over a spread, a box emptied of its words takes the tag's value away rather than writing "" over the spread's.
    const cleared = spread.underneath && given?.type === 'string' && given.value === '';
    const next = cleared ? undefined : given;
    const decision = spreadWrite(view, { written, next, immediate: immediate === true });
    setEmptied(next === undefined && immediate !== true && spread.underneath);
    switch (decision) {
      case 'write':
        onChange(next, immediate);
        return;
      case 'ignore':
        return;
      case 'refuse':
        reportActionToast(translate('props.spread.cannotRemove', { source: view.mark?.source ?? '' }), 'info', []);
        return;
      default: {
        const exhaustive: never = decision;
        return exhaustive;
      }
    }
  };
  const supplied = emptied ? spreadText(view) : undefined;
  const blank = view.unknown || emptied ? '' : undefined;
  return {
    view,
    shown: emptied ? undefined : view.shown,
    onChange: write,
    placeholder: supplied ?? blank,
    unknown: view.unknown && !emptied,
    keepsDefault: spread.underneath,
    leave: () => setEmptied(false),
  };
}
