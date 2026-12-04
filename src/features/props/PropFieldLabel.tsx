// A prop field's label row: its pill, its menu, the picker it opens, and the
// reset menu (PropField.tsx).

import { createPortal } from 'react-dom';
import { provenanceResets, usePropFieldExtra } from './propFieldExtras';
import FittedTooltip from '../../ui/FittedTooltip';
import { useDelayedTooltip } from '../../ui/delayedTooltip';
import { useTranslate } from '../../lib/i18n/useTranslate';
import React, { useContext, useRef, useState } from 'react';
import { dataPickerPosition } from './dataPickerPosition';
import { ResetMenu } from '../../ui/ResetLabel';
import { valueFromParts } from '../../editor/bindings';
import { BindHandle, FieldDataPicker } from './propBindings';
import { acceptsOfField } from './dataPickerAccepts';
import PropTip from '../../ui/PropTip';
import { CODE_BRACE_BOX_CLASS, CodeBraceButton } from '../../ui/CodeBraceButton';
import { useCodeAccess } from '../../ui/CodeAccess';
import { FieldTypeIcon, fieldIconType } from './FieldTypeIcon';
import { SpreadMark } from './spread/SpreadMark';
import { controlLabel, type PropState } from './propFieldModel';
import { defaultForConnectedValue, fitOfFieldType, type NewPropSeed } from './newPropModel';
import { fieldTooltip } from '../../editor/propDocumentation';
import { withForwardedNote } from './boundValueModel';
import { isMediaName } from '../../editor/fieldNames';
import { arrayItems } from './arrayValue';
import { itemShapeOf } from './listItemShape';
import { ConditionalEditor, useConditionCatalog } from './ConditionalValue';
import { startingConditional, valueLanguageOf } from './conditionalModel';
import { CAPTION_LABEL_FOR } from '../../ui/captionLabel';
import { FieldMarksContext, type FieldMarks } from '../../ui/fieldIssue';
import { FieldIssueMark } from '../../ui/FieldIssueMark';
import type { Translator } from '../../lib/i18n/localeContext';

/**
 * A prop field's required state and issue. A CMS field states its own around the field (FieldMarksContext); a
 * component's prop is required when the component needs it, and has an issue while the instance gives it nothing.
 */
export function usePropFieldMarks(state: Pick<PropState, 'required' | 'missingRequired'>, translate: Translator): FieldMarks {
  const stated = useContext(FieldMarksContext);
  if (stated.required || stated.issue !== undefined) {
    return stated;
  }
  return {
    required: state.required,
    issue: state.missingRequired ? { message: translate('props.field.requiredNeeds') } : undefined,
  };
}

export const noLabelActivation = (event: React.MouseEvent<HTMLLabelElement>) => event.preventDefault();
export function PropFieldPill({ state }: { readonly state: PropState }) {
  const translate = useTranslate();
  const { name, isSet, showExpr, onLabelClick, onLabelContextMenu, required, missingRequired, deprecated } = state;
  // Set is the overridden state: the label takes the accent, as a value the
  // instance gives rather than the component's default.
  const extra = usePropFieldExtra(state.field.name);
  const provenance = extra?.provenance;
  const inherited = provenance?.tone === 'inherited';
  const spreadMark = state.spreadView?.mark;
  // A written value a spread replaces has no effect, so the label does not claim it.
  const set = isSet && state.spreadView?.replaced !== true;
  const marks = usePropFieldMarks(state, translate);
  const classes = [
    'prop-label',
    ...(inherited ? ['inherited'] : set ? ['set'] : []),
    ...(deprecated === undefined ? [] : ['deprecated']),
    ...(marks.issue === undefined ? [] : ['has-issue']),
  ];
  const plainTitle = isSet ? translate('props.field.overridden') : showExpr ? translate('props.field.clickForOptions') : undefined;
  const ownTitle = spreadMark === undefined ? plainTitle : translate(spreadMark.tip, { source: spreadMark.source });
  // A value given from elsewhere has nothing here to reset: the label only says where it is set.
  const resets = provenanceResets(provenance) || extra?.reset !== undefined;

  return (
    <span
      className={classes.join(' ')}
      data-tooltip={provenance?.tip ?? ownTitle}
      onClick={resets ? onLabelClick : undefined}
      onContextMenu={resets ? onLabelContextMenu : undefined}
    >
      <FieldTypeIcon type={fieldIconType(state.field)} name={name} />
      {name}
      {required && (
        <span
          className={`prop-required${missingRequired ? ' missing' : ''}`}
          role="img"
          aria-label={missingRequired ? translate('props.field.requiredNotSet') : translate('props.sections.required')}
          data-tooltip={missingRequired ? translate('props.field.requiredNeeds') : translate('props.sections.required')}
        />
      )}
    </span>
  );
}

export function PropFieldMenu({ state }: { readonly state: PropState }) {
  const { menuPosition, setMenuPosition, reset, resetRefusal } = state;

  return (
    menuPosition && (
      <ResetMenu
        position={menuPosition}
        onReset={reset}
        // The way back to the control is the {} button, one click; this menu only resets.
        unbindLabel=""
        resetDisabledReason={resetRefusal}
        onClose={() => setMenuPosition(undefined)}
      />
    )
  );
}
export function PropFieldLabelRow({ state }: { readonly state: PropState }) {
  const translate = useTranslate();
  const hasExtra = usePropFieldExtra(state.field.name)?.action !== undefined;
  const {
    field,

    setCustom,
    insertAt,
    setInsertAt,
    bindable,
    showExpr,
    reason,
    fromCustom,
    normalBlockedText,
  } = state;
  const pill = <PropFieldPill state={state} />;
  const menu = <PropFieldMenu state={state} />;
  const marks = usePropFieldMarks(state, translate);
  // Where code is off (a CMS entry's fields: Astro reads collection data as plain values, never expressions), there is
  // no expression to write, so no `{}` either: one that did nothing was worse than none.
  const codeAllowed = useCodeAccess();
  return (
    <label htmlFor={CAPTION_LABEL_FOR} onClick={noLabelActivation} data-prop-name={field.name}>
      {pill}
      {state.spreadView?.mark !== undefined && <SpreadMark mark={state.spreadView.mark} />}
      {/* The prop's own documentation — the comment above it in the
          component's `interface Props`. */}
      <PropTip text={withTypeTip(withForwardedNote(fieldTooltip(field.doc, state.deprecated, translate), field.forwardedFrom, translate), field, translate)} />
      {state.deprecated !== undefined && (
        <span
          className="prop-deprecated"
          data-tooltip={state.deprecated === '' ? translate('props.field.deprecated') : translate('props.field.deprecatedNote', { note: state.deprecated })}
        >
          {translate('props.field.deprecated')}
        </span>
      )}
      {reason && (
        <span className="prop-inert" data-tooltip={reason}>
          {translate('props.field.ignored')}
        </span>
      )}
      {/* The way between the field's own control and an expression, both ways,
          in the one place a field's name already is. Some values a control
          cannot hold — `href={page.url}` is not a link setting — and until this
          existed the only way in was to pick data, which is a value rather than
          the code somebody had in mind. */}
      <PropFieldActions extra={<PropFieldExtraAction name={field.name} />} hasExtra={hasExtra}>
        {bindable && codeAllowed && (
          <CodeBraceButton
            label={translate('props.field.writeExpression')}
            tip={showExpr ? (normalBlockedText ?? controlLabel(field, translate)) : translate('props.field.writeExpression')}
            pressed={showExpr}
            availability={showExpr && normalBlockedText !== undefined ? 'refused' : 'enabled'}
            onClick={() => (showExpr ? fromCustom() : setCustom(true))}
          />
        )}
      </PropFieldActions>
      {bindable && (
        <BindHandle
          active={!!insertAt}
          onOpen={(host, focus) => {
            if (insertAt) {
              setInsertAt(undefined);
              return;
            }
            const bounds = host?.getBoundingClientRect();
            if (!bounds) {
              return;
            }
            setInsertAt({ ...dataPickerPosition(bounds), focus });
          }}
        />
      )}
      {menu}
      <FieldIssueMark marks={marks} />
    </label>
  );
}
// Structured data and a type no control fills say their declared type in the '?' tip, never under the field.
function withTypeTip(tip: string, field: PropState['field'], translate: ReturnType<typeof useTranslate>): string {
  if (field.typeText === undefined) {
    return tip;
  }
  // Structured data, and a type no control fills (TypedValueControls.tsx ExpectedTypeField), say their type here.
  const unresolved = field.type === 'other' && field.codeKind === undefined && field.valueType === undefined;
  if (field.valueType?.kind !== 'shape' && !unresolved) {
    return tip;
  }
  const line = unresolved ? `${translate('props.typed.expects')} ${field.typeText}` : translate('props.shape.typeTip', { type: field.typeText });
  return tip === '' ? line : `${tip}\n\n${line}`;
}

// The {} button and the host's toggle beside it. With a toggle the two are one unbreakable group, so a long prop name
// wraps before the {} and the toggle never drops to a line of its own; without one the {} stands alone as it always has.
function PropFieldActions({ hasExtra, extra, children }: { readonly hasExtra: boolean; readonly extra: React.ReactNode; readonly children: React.ReactNode }) {
  if (!hasExtra) {
    return children;
  }
  return (
    <span className="prop-field-actions">
      {children}
      {extra}
    </span>
  );
}

// The host's toggle for this prop (propFieldExtras.ts), beside the {} button and drawn as it is: the same element,
// classes and place in the label, so its box, centre and hover are the {}'s in every state. Its tooltip is the app's.
function PropFieldExtraAction({ name }: { readonly name: string }) {
  const action = usePropFieldExtra(name)?.action;
  const tip = useDelayedTooltip();
  if (action === undefined) {
    return undefined;
  }
  return (
    <>
      <button
        type="button"
        className={`${CODE_BRACE_BOX_CLASS} prop-field-extra${action.pressed ? ' on' : ''}`}
        aria-pressed={action.pressed}
        aria-disabled={action.refused}
        aria-label={action.label}
        onMouseEnter={tip.show}
        onMouseLeave={tip.hide}
        onBlur={tip.hide}
        onClick={(event) => {
          event.preventDefault();
          tip.hide();
          action.onPress();
        }}
      >
        {action.icon}
      </button>
      {tip.value !== undefined &&
        createPortal(
          <FittedTooltip anchor={tip.value} role="tooltip">
            {action.label}
          </FittedTooltip>,
          document.body,
        )}
    </>
  );
}

export function PropFieldPicker({ state }: { readonly state: PropState }) {
  // A new property or a condition starts from what the tag writes, never from a value a spread passes.
  const { field, written: value, bindContext, onChange, type, setCustom, insertAt, setInsertAt, bindApiRef } = state;
  // The Value conditions editor, opened from the picker's "Create conditional"
  // and placed under the label row this sits beside.
  const [conditional, setConditional] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const catalog = useConditionCatalog(bindContext);
  const seed = seedOf(field, value, importsText(state.dataContext));
  // Words only: a branch gives text or a prop, which a number or a switch field cannot hold as typed.
  const wordy = seed?.fit === 'text' || seed?.fit === 'content';
  const start = bindContext?.newProp !== undefined && wordy ? startingConditional(value, catalog) : undefined;

  return (
    <>
      {/* Only while the editor is open, so the field's layout is untouched otherwise. */}
      {conditional && <span ref={anchorRef} className="conditional-anchor" />}
      {conditional && start !== undefined && (
        <ConditionalEditor
          anchorRef={anchorRef}
          start={start}
          model={undefined}
          value={value}
          bindContext={bindContext}
          language={valueLanguageOf(type === 'style' ? 'style' : field.name)}
          shapes="rich"
          onApply={(next) => onChange(next, true)}
          onClose={() => setConditional(false)}
        />
      )}
      {insertAt && (
        <FieldDataPicker
          pos={insertAt}
          bindContext={bindContext}
          seed={seed}
          classList={state.classList}
          // A list prop takes a list, a text prop text: rows of any other kind are dimmed.
          accepts={acceptsOfField(field)}
          // A prop made for this field is the whole of its value, as a builder binds one.
          onBindNew={(path) => {
            setInsertAt(undefined);
            setCustom(true);
            const numeric = !!(type === 'number' || type === 'boolean' || (type === 'enum' && field.numeric));
            onChange(valueFromParts([{ expr: path }], { numeric }), true);
          }}
          onPick={(path) => {
            setInsertAt(undefined);
            // Into the value field's caret while it is being typed — so a chip
            // lands beside the words around it (fieldFocus.ts).
            if (insertAt.focus.kind === 'focused' && bindApiRef.current?.insert) {
              bindApiRef.current.insert(path);
              return;
            }
            // The dot pressed outside the field connects the whole of it, as the
            // Content field's does: the chip is the value, and choosing one is
            // what turns a control into a value.
            setCustom(true);
            const numeric = !!(type === 'number' || type === 'boolean' || (type === 'enum' && field.numeric));
            onChange(valueFromParts([{ expr: path }], { numeric }), true);
          }}
          onConditional={
            start === undefined
              ? undefined
              : () => {
                  setInsertAt(undefined);
                  setConditional(true);
                }
          }
          onClose={() => setInsertAt(undefined)}
        />
      )}
    </>
  );
}

// What a new prop for this field starts from: its kind, its name and its value.
// A media field (an <img> src, an image prop) offers an Image prop, and says
// whether it takes an imported image's URL (typed string) or the image itself.
// A list field of a child component offers a List prop with its items' fields,
// starting from the items it holds.
// The file's code the imports are read from, as the asset display reads it (assetImportOf).
function importsText(context: PropState['dataContext']): string {
  const imports = context?.imports;
  return typeof imports === 'string' ? imports : (context?.frontmatter ?? '');
}

function seedOf(field: PropState['field'], value: PropState['value'], frontmatter: string): NewPropSeed | undefined {
  const list = field.shapeIsList === true;
  const fit = fitOfFieldType(field.type, { numeric: field.numeric, media: isMediaName(field.name), list });
  if (fit === undefined) {
    return undefined;
  }
  const reference = field.type === 'string' ? 'url' : 'module';
  if (fit === 'list') {
    const items = value?.type === 'expr' && arrayItems(value.value) !== undefined ? value.value : '';
    return { fit, label: field.name, value: items, reference, itemFields: itemShapeOf(field.shape) };
  }
  return { fit, label: field.name, value: defaultForConnectedValue(value, fit, frontmatter), reference };
}
