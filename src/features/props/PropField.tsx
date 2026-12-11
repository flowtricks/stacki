import { arrayItems, objectFields } from './arrayValue';
import { looksLikeAssetPath } from '../../ui/AssetThumb';
import { type PropFieldProps, usePropField, type PropState, type PropControlState } from './propFieldModel';
import { codeRowKind, isLinkProp, objectSeed } from './propKinds';
import {
  BindingControl,
  StyleControl,
  AttributeControl,
  ClassControl,
  SlotControl,
  EnumControl,
  BooleanControl,
  NumberControl,
  LinkControl,
  MediaControl,
  ImportedAssetControl,
  ObjectControl,
  ObjectGroupControl,
  ListControl,
  ExpressionControl,
  CodeControl,
  ColorControl,
  TextControl,
  EntryControl,
  DateValueControl,
  ExpectedTypeControl,
  ShapeControl,
} from './PropControls';
import { PropFieldPill, PropFieldMenu, PropFieldLabelRow, PropFieldPicker } from './PropFieldLabel';
import { ConditionalField } from './ConditionalValue';
import { conditionalOfAttr, valueLanguageOf } from './conditionalModel';
import { usePropFieldExtra } from './propFieldExtras';
import { objectGroupOriginal } from './ObjectGroupField';
import { objectGroupShape } from './objectGroupValue';
import { entryOfExpression } from '../../editor/entryQuery';
import { dateOfExpression } from './typedValues';
import { shapeViewOf } from './shapeView';
import { SpreadChip } from './spread/SpreadMark';
import './propFieldExtras.css';

export { type AssetContext, type PropFieldProps, assetImportOf } from './propFieldModel';

export default function PropField(props: PropFieldProps) {
  const extra = usePropFieldExtra(props.field.name);
  const field = <PropFieldBody {...props} />;
  // A host that knows what the field's chips hold says so around them (src/ui/chipKind/chipHostFacts.ts); the box
  // draws nothing of its own (display: contents), so the field lays out as it always does.
  return extra?.chipFacts === undefined ? (
    field
  ) : (
    <div className="prop-field-chip-facts" data-chip-facts={extra.chipFacts}>
      {field}
    </div>
  );
}
function PropFieldBody(props: PropFieldProps) {
  const state = usePropField(props);
  const extra = usePropFieldExtra(props.field.name);
  if (state.reason && !state.isSet) {
    return undefined;
  }
  if (props.spread?.underneath === true) {
    return (
      <div
        className="prop-spread-field"
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
            state.leaveSpreadField();
          }
        }}
      >
        <PropFieldControls state={state} />
      </div>
    );
  }
  if (extra?.lockedReason === undefined) {
    // A host's value that is not set (a loop item's CMS data leaves the key out) is the empty field, dimmed with its
    // label until it takes focus. A required one is not dimmed, so its warning reads at full strength.
    if (extra?.unset === true && !state.missingRequired) {
      return (
        <div className="prop-field-unset">
          <PropFieldControls state={state} />
        </div>
      );
    }
    return <PropFieldControls state={state} />;
  }
  // Greyed out and closed to pointer and keys, all but the host's own control beside the {} button.
  return (
    <div
      className="prop-field-locked"
      aria-disabled="true"
      onKeyDownCapture={(event) => {
        const target = event.target instanceof Element ? event.target : undefined;
        if (event.key !== 'Tab' && target?.closest('.prop-field-extra') === null) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <PropFieldControls state={state} />
    </div>
  );
}
function PropFieldControls({ state }: { readonly state: PropState }) {
  const pill = <PropFieldPill state={state} />;
  const menu = <PropFieldMenu state={state} />;
  const label = (
    <>
      <PropFieldLabelRow state={state} />
      <PropFieldPicker state={state} />
      {/* Last, so it stands directly before the control and reads as the start of the field (spreadMark.css). */}
      <SpreadChip view={state.spreadView} field={state.field} />
    </>
  );
  const view = { ...state, pill, menu, label };
  // What a required field is missing is said by its marker's tooltip (PropFieldPill), not by a line under it.
  return propFieldControl(view);
}
function propFieldControl(view: PropControlState) {
  const { field, value, slotOptions, assetContext, linkContext, name, type, isSet, valueText, assetBinding, showExpr, isExpr, isMediaAttr } = view;
  // Values only code can give never get a field that writes a string: an
  // action is always the read-only row, `any` and the like while unset.
  const codeRow = codeRowKind(field, value);
  if (codeRow === 'action') {
    return <CodeControl state={view} />;
  }
  // A conditional the Value conditions editor can draw is drawn by it, until
  // "Write an expression" asks for the code; any other code stays code.
  const conditional = view.custom ? undefined : conditionalOfAttr(value);
  if (conditional !== undefined) {
    return (
      <div className="props-field">
        {view.label}
        <ConditionalField
          model={conditional}
          value={value}
          bindContext={view.bindContext}
          language={valueLanguageOf(type === 'style' ? 'style' : name)}
          onApply={(next) => view.onChange(next, true)}
        />
      </div>
    );
  }
  // A collection entry, a Date: their own control while the value is one it reads (or none yet).
  const typed = typedControl(view);
  if (typed !== undefined) {
    return typed;
  }
  if (showExpr) {
    return <BindingControl state={view} />;
  }
  if (codeRow === 'code') {
    return <CodeControl state={view} />;
  }
  // An object is edited as its fields when they are simple, and is otherwise
  // set in code; the list editor would write an array into it.
  if (type === 'code' && field.codeKind === 'object') {
    // A type that names the fields draws them, whatever kinds they are (ObjectGroupField.tsx).
    const shape = objectGroupShape(field);
    const original = objectGroupOriginal(valueText, shape);
    if (shape !== undefined && original !== undefined) {
      return <ObjectGroupControl state={view} />;
    }
    return objectSeed(field, valueText) === undefined ? <CodeControl state={view} /> : <ObjectControl state={view} />;
  }
  if (type === 'style' && (!isSet || value?.type === 'string')) {
    return <StyleControl state={view} />;
  }
  if (type === 'attrs') {
    const control = AttributeControl({ state: view });
    if (control !== undefined) {
      return control;
    }
  }
  if (/class(es)?$/i.test(name) && name !== 'slot' && (type === 'string' || type === 'other') && value?.type !== 'expr') {
    return <ClassControl state={view} />;
  }
  if (name === 'slot' && slotOptions?.length) {
    return <SlotControl state={view} />;
  }
  if (type === 'enum' && field.options?.length) {
    return <EnumControl state={view} />;
  }
  if (type === 'boolean') {
    return <BooleanControl state={view} />;
  }
  if (type === 'number') {
    return <NumberControl state={view} />;
  }
  // A color typed as one (`@format color`) or named for one with a color
  // default: a swatch beside the text, never a bare text box.
  if (view.isColor && !isExpr) {
    return <ColorControl state={view} />;
  }
  if (isLinkProp(field) && !isExpr && linkContext) {
    return <LinkControl state={view} />;
  }
  if (!isExpr && assetContext?.projectPath && (isMediaAttr || looksLikeAssetPath(valueText))) {
    return <MediaControl state={view} />;
  }
  if (isExpr && assetBinding && assetContext?.projectPath && assetContext?.filePath) {
    return <ImportedAssetControl state={view} />;
  }
  if (type === 'code' && !showExpr && valueText && objectFields(valueText)) {
    return <ObjectControl state={view} />;
  }
  if (type === 'code' && !showExpr && (value === undefined || arrayItems(valueText, 0, 'bindable'))) {
    return <ListControl state={view} />;
  }
  // A type no control fills is code, and says what it expects (`Expects: Doctor`); a word already written stays text.
  if (type === 'other' && field.typeText !== undefined && field.codeKind === undefined && value?.type !== 'string') {
    return <ExpectedTypeControl state={view} />;
  }
  if (isExpr) {
    return <ExpressionControl state={view} />;
  }
  return <TextControl state={view} />;
}

// The control of a value its type names and code writes (TypedValueControls.tsx), when the value is
// unset or one that control reads back; anything else written there is code, as before.
function typedControl(view: PropControlState) {
  const valueType = view.field.valueType;
  if (valueType === undefined || view.custom) {
    return undefined;
  }
  const value = view.value;
  // Structured data is one item's fields or a list's rows while its value reads as one; other code (a variable, a
  // call) is drawn below as any prop's expression is (shapeView.ts).
  if (valueType.kind === 'shape') {
    return shapeViewOf(valueType.shape, view.value).kind === 'code' ? undefined : <ShapeControl state={view} />;
  }
  if (value !== undefined && value.type !== 'expr') {
    return undefined;
  }
  switch (valueType.kind) {
    case 'entry': {
      const frontmatter = view.dataContext?.frontmatter ?? view.bindContext?.frontmatter;
      const reads = value === undefined || entryOfExpression(value.value, frontmatter)?.collection === valueType.collection;
      return reads ? <EntryControl state={view} /> : undefined;
    }
    case 'date':
      return value === undefined || dateOfExpression(value.value) !== undefined ? <DateValueControl state={view} /> : undefined;
    case 'image':
      // An imported picture is the media field's (isMediaAttr), which writes the import.
      return undefined;
    default: {
      const exhaustive: never = valueType;
      return exhaustive;
    }
  }
}
