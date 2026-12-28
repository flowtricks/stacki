// The field of a prop whose type is structured data a designer fills in by hand (shared/properties/valueShape.ts), such
// as a layout's `schema: Record<string, unknown> | Record<string, unknown>[] | false`. It is drawn with the panel's own
// pieces, never an editor of its own (owner decision, December 2026):
//
//   - One item is its fields, stacked as an object prop's are (ListField.tsx GroupFields): each a regular PropField
//     that takes words, variable chips and code through its `{}`, a nested object a collapsible group of the same
//     fields. + Add field asks for the new field's name; emptying a field leaves it out.
//   - A list is the list editor (ListField): rows dragged with the Navigator's blue line, + Add item, and a row that
//     opens the Item dialog of the same fields.
//   - Whether it is one item or a list is a quiet action of the field's ⋯ menu (Make it a list, Make it one item),
//     never a switch of shapes; the menu also starts a JSON-LD value from a template and removes the value.
//
// A value that is neither (a variable, a call) never reaches this field: PropField draws it as code, as it draws any
// prop's expression (shapeView.ts decides). Binding is the label's dot and `{}`, as for every prop.

import { useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { mergedValueText } from '../../../shared/engine/frontmatterManager/valueEdit';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import MoreMenu, { type MenuItem } from '../../ui/MoreMenu';
import { PlusIcon } from '../../ui/Icons';
import { reportActionToast } from '../../ui/errorNotices';
import type { ItemField } from './arrayValue';
import ListField, { GroupFields } from './ListField';
import { inferredField, type ItemShapeField } from './listItemShape';
import { printLiteral } from './literalValue';
import { objectGroupText } from './objectGroupValue';
import type { PropControlState } from './propFieldModel';
import { templatesFor, templateValue, type ShapeTemplateId } from './shapeTemplates';
import { blankField, listAsOne, newFieldName, oneAsList, oneText, shapeTakes, shapeViewOf, type ShapeView } from './shapeView';
import './shapeValueField.css';

// A list emptied of every item adds a new one shaped as an item of named fields, not a word.
const EMPTY_LIST_ITEM: readonly ItemShapeField[] = [{ name: 'name', kind: 'text' }];

/** The prop's field: one item's fields or a list's rows, with the ⋯ menu that switches between them. */
export function ShapeValueField({ state }: { readonly state: PropControlState }) {
  const { field, label } = state;
  const valueType = field.valueType;
  assert(valueType?.kind === 'shape', 'ShapeValueField: the field holds structured data');
  const view = shapeViewOf(valueType.shape, state.value);
  assert(view.kind !== 'code', 'ShapeValueField: code is drawn as any expression is (PropField.tsx)');
  return (
    <div className="props-field shape-field">
      {label}
      <ShapeMenu state={state} view={view} />
      {view.kind === 'one' ? (
        <OneItem state={state} fields={view.fields} />
      ) : (
        <ListField
          value={view.text}
          itemShape={view.items.length === 0 ? EMPTY_LIST_ITEM : undefined}
          projectPath={state.assetContext?.projectPath}
          filePath={state.assetContext?.filePath}
          bindContext={state.bindContext}
          dataContext={state.dataContext}
          onChange={(text, immediate) => state.onChange({ type: 'expr', value: mergedValueText(state.valueText, text) }, immediate)}
        />
      )}
    </div>
  );
}

// One item: its fields, then + Add field. A field added here shows, blank, until it is given a value; a field emptied
// of its words is left out of the object, as an object prop's optional field is.
function OneItem({ state, fields }: { readonly state: PropControlState; readonly fields: readonly ItemField[] }) {
  const translate = useTranslate();
  const [added, setAdded] = useState<readonly string[]>([]);
  const [naming, setNaming] = useState(false);
  const quote = fields.find((own) => own.quote !== undefined)?.quote ?? '"';
  const pending = added.filter((name) => !fields.some((own) => own.key === name)).map((name) => blankField(name, quote));
  const shown = [...fields, ...pending];
  const shape = shown.map((own) => inferredField(own));
  const write = (next: readonly ItemField[]): void => {
    const text = objectGroupText(next, fields, shape, new Set(), quote);
    if (text === undefined) {
      // Every field emptied: the item has none, written as an empty object while the field stays this item.
      state.onChange({ type: 'expr', value: oneText([]) }, false);
      return;
    }
    state.onChange({ type: 'expr', value: mergedValueText(state.valueText, text) }, false);
  };
  const add = (typed: string): void => {
    setNaming(false);
    if (typed.trim() === '') {
      return;
    }
    const name = newFieldName(typed, shown);
    if (name === undefined) {
      reportActionToast(translate('props.shape.fieldNameTaken', { name: typed.trim() }), 'error', []);
      return;
    }
    setAdded([...added, name]);
  };
  return (
    <div className="shape-one">
      {shown.length > 0 && (
        <div className="object-group" role="group" aria-label={state.field.name}>
          <GroupFields
            fields={shown}
            shape={shape}
            projectPath={state.assetContext?.projectPath}
            filePath={state.assetContext?.filePath}
            bindContext={state.bindContext}
            dataContext={state.dataContext}
            onChange={write}
          />
        </div>
      )}
      {naming ? (
        <FieldNameInput onDone={add} />
      ) : (
        <button type="button" className="shape-add-field" onClick={() => setNaming(true)}>
          <PlusIcon size={11} />
          <span>{translate('props.shape.addField')}</span>
        </button>
      )}
    </div>
  );
}

// The new field's name, typed in place of + Add field: Enter or leaving it adds the field, Escape lets it go.
function FieldNameInput({ onDone }: { readonly onDone: (typed: string) => void }) {
  const translate = useTranslate();
  const [typed, setTyped] = useState('');
  return (
    <input
      className="shape-field-name"
      // The person just asked to name a field; the box they asked for takes the keys.
      autoFocus
      value={typed}
      placeholder={translate('props.shape.fieldName')}
      aria-label={translate('props.shape.fieldName')}
      spellCheck={false}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => onDone(typed)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onDone(typed);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          onDone('');
        }
      }}
    />
  );
}

// The field's ⋯: one item or a list, a JSON-LD template while it is empty, and Remove once it is set.
function ShapeMenu({ state, view }: { readonly state: PropControlState; readonly view: Exclude<ShapeView, { kind: 'code' }> }) {
  const translate = useTranslate();
  const valueType = state.field.valueType;
  assert(valueType?.kind === 'shape', 'ShapeMenu: the field holds structured data');
  const takes = shapeTakes(valueType.shape);
  const name = state.field.name;
  const write = (text: string): void => state.onChange({ type: 'expr', value: text }, true);
  const empty = view.kind === 'one' && !view.set;
  const items: (MenuItem | false)[] = [];
  if (view.kind === 'one' && takes.list) {
    items.push({ label: translate('props.shape.makeList'), onSelect: () => write(oneAsList(view.fields)) });
  }
  if (view.kind === 'list' && takes.one) {
    const one = listAsOne(view.items);
    items.push({ label: translate('props.shape.makeOne'), disabled: one === undefined, onSelect: () => (one === undefined ? undefined : write(one)) });
  }
  if (empty && takes.one) {
    for (const id of templatesFor(state.field.doc)) {
      items.push({
        label: translate('props.shape.startFrom', { name: translate(TEMPLATE_WORDS[id]) }),
        onSelect: () => write(printLiteral(templateValue(id))),
      });
    }
  }
  if (state.value !== undefined) {
    items.push({ label: translate('props.shape.remove', { name }), danger: true, onSelect: () => state.onChange(undefined, true) });
  }
  return (
    <span className="shape-more">
      <MoreMenu items={items} title={translate('props.shape.more', { name })} width={200} />
    </span>
  );
}

const TEMPLATE_WORDS: Readonly<Record<ShapeTemplateId, MessageKey>> = {
  organization: 'props.shape.template.organization',
  localBusiness: 'props.shape.template.localBusiness',
  faqPage: 'props.shape.template.faqPage',
};
