// A prop whose type is an object of plain fields, edited as those fields in a
// labelled group: `scene: { src: ImageMetadata; alt?: string }` is an image
// picker (Asset | URL, with its thumbnail) and a text box, not a "Set in code"
// box showing the type. Each field is the control its kind takes, drawn by the
// list item editor's own field (ListField.tsx GroupFields), so a field binds
// to data and goes to code with `{}` as any prop does. A field the panel
// cannot draw (an object inside the object, nested past the bound) is a
// collapsed row that says it is set in code, and its value is kept.
//
// The value is written back as one object literal (objectGroupValue.ts): the
// file's keys keep their order, keys the type does not name are kept, and a
// field nobody gave is left out rather than written empty.

import type { Attr } from '../../../shared/page/pageNode';
import { assert } from '../../../shared/core/assert';
import { GroupFields } from './ListField';
import type { ItemField } from './arrayValue';
import { conformedItem, type ItemShapeField } from './listItemShape';
import { objectGroupFieldsOf, objectGroupText, requiredMembers } from './objectGroupValue';
import type { PropControlState } from './propFieldModel';
import './objectGroupField.css';

export interface ObjectGroupFieldProps {
  readonly state: PropControlState;
  readonly shape: readonly ItemShapeField[];
  /** The value's fields, as the file wrote them (objectGroupFieldsOf). */
  readonly original: readonly ItemField[];
}

export default function ObjectGroupField({ state, shape, original }: ObjectGroupFieldProps) {
  assert(shape.length > 0, 'ObjectGroupField: the type names a field');
  const { field, onChange, label } = state;
  const quote = original.find((own) => own.quote !== undefined)?.quote ?? '"';
  const required = requiredMembers(field.shape);
  // The form shows every declared field; a blank is only on screen until it is given.
  const fields = conformedItem({ fields: original }, shape, quote).fields ?? [];
  const write = (next: readonly ItemField[]): void => {
    const text = objectGroupText(next, original, shape, required, quote);
    const value: Attr | undefined = text === undefined ? undefined : { type: 'expr', value: text };
    onChange(value, false);
  };
  return (
    <div className="props-field">
      {label}
      <div className="object-group" role="group" aria-label={field.name}>
        <GroupFields
          fields={fields}
          shape={shape}
          projectPath={state.assetContext?.projectPath}
          filePath={state.assetContext?.filePath}
          bindContext={state.bindContext}
          dataContext={state.dataContext}
          required={required}
          onChange={write}
        />
      </div>
    </div>
  );
}

/** Whether an object prop is drawn as its fields: its type names them and its value, if any, is one object literal. */
export function objectGroupOriginal(valueText: string | undefined, shape: readonly ItemShapeField[] | undefined): readonly ItemField[] | undefined {
  if (shape === undefined || shape.length === 0) {
    return undefined;
  }
  return objectGroupFieldsOf(valueText);
}
