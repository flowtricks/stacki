import { cloneElement, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject, ReactElement, ReactNode, RefObject } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { flushSync } from 'react-dom';
import { type ProjectVariable } from './model/webflow';
import { SLOT_MARK, slotOfMarked, type ValueSlot } from '../../../shared/properties/valueSlot';
import { selectionOffsets, setCaretOffset } from './model/cssCode';
import CustomValue, { doesNotFit } from './CustomValueEditor';
import { insertBindingAt, type ValueSelection } from './model/insertBinding';
import { completeTypedVariable, fieldOffsetOf, replaceVariableAt, typedVariableAt, type TypedVariable } from './model/typedVariable';
import type { PickerNavigation, PreviewEndTiming } from './VariablePicker';
import { PlusIcon } from './VariableIcons';
import { useExitRestore } from './pickerExit';
import { varTypeAllowed, useSharedVars } from './sharedVars';
import { VariablePicker } from './VariablePicker';
import VariableHint from './VariableHint';
import { useDeclaredValue } from './model/computedStyle';
import { customValueSeed, customValueWrites, type CustomValueSeed } from './model/customValueSeed';
import { type Chip, CHIP_MARK, fieldText, type PressedChip, pressedChip, serializeTokens, TokenField } from './TokenField';
import { VARIABLE_REFERENCE_PATTERN } from './tokenFieldClipboard';
import './embedEditor.css';
import {
  childValue,
  childPlaceholder,
  bindingName,
  nativeVariableNames,
  setInputValue,
  type FieldRefValue,
  type ChildFieldProps,
  updateChildRef,
  useFieldPreview,
} from './connectFieldHelpers';

export { buildTokenHtml, serializeTokens } from './TokenField';

export { VariablePicker } from './VariablePicker';

export { useSharedVars } from './sharedVars';

type VariableConnectProps = {
  onPick: (binding: string) => void;
  /** Called with the value as it is typed, before it is committed. */
  onDraft?: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  /** Layout modifier for the wrapper (e.g. 'is-fill' to grow inside a flex row). */
  className?: string;
  /** The CSS property being edited — filters the list to variable types that fit it
   *  (color props → Color only; font-family → FontFamily; else no color/font). */
  prop?: string;
  /** Edit the value as code: syntax colouring, and arrow keys that step the
   *  number under the caret. Implies the rich field even for a value with no
   *  variable in it — there is nothing to colour in a plain <input>. */
  code?: boolean;
  /** Floor for the rich field's arrow-stepping — passed through to the editor. */
  stepMin?: number;
  /** This field is already the room a long value needs — a multi-line editor
   *  given its own space in the panel. A long value opens the big editor from
   *  an ordinary field because a slot showing a third of what you are changing
   *  is the worst place to change it from; opening one over a field that is
   *  already that size just puts a box in front of the box. */
  expanded?: boolean;
  /**
   * Open the chooser for this chip as soon as the field mounts: the large value editor opened by
   * pressing a chip its field clipped is this field, and the same press asks for the chooser.
   */
  initialChip?: PressedChip;
  /**
   * The control whose press opened this field (the clipped chip a large editor opened from). The
   * chooser never covers it: a list over it took the next press of a quick double press as a pick.
   */
  trigger?: DOMRect;
  /**
   * The CSS property whose whole value this field holds, when it does: the chooser's preview is then
   * shown on the canvas as that property (never written). A field that is one part of a value (a
   * shadow's offset, one transform) leaves it out, and the preview shows in the field alone.
   */
  canvasProperty?: string;
  children: ReactNode;
};

/**
 * The custom-value editor's text field, connected to the variable picker.
 * What comes back is the finished value, not a bare binding: the field has
 * already decided whether the variable replaces what was there or goes in at
 * the caret (see insertBinding.ts). Running withBinding over it again was a
 * second opinion on a question already answered — and when the first answer
 * was "replace", it turned a picked variable into a wiped value.
 */
export function connectCustomField(
  field: ReactElement,
  prop: string | undefined,
  openChip: PressedChip | undefined,
  trigger: DOMRect | undefined,
  onDraft: (value: string) => void,
): ReactNode {
  // The property travels with the value: without it the chooser in the big box
  // offered every variable, colours in a gap and sizes in a background.
  return (
    <VariableConnect
      className="is-multiline"
      code
      onDraft={onDraft}
      onPick={onDraft}
      {...(prop === undefined ? {} : { prop })}
      {...(openChip === undefined ? {} : { initialChip: openChip })}
      {...(trigger === undefined ? {} : { trigger })}
    >
      {field}
    </VariableConnect>
  );
}

export default function VariableConnect(props: VariableConnectProps) {
  const translate = useTranslate();
  const { onPick, disabled, ariaLabel = translate('style.variablePicker.connectToVariable'), prop } = props;
  const connect = useVariableConnect(props);
  const { open, setOpen, big, setBig, value, applied, showToken, field, wrapRef } = connect;
  const { editorRef, dotRef, chipText, liveValue, selectionRef, readCaret, hintValue } = connect;
  const { chipTarget, setChipTarget, suggest, setSuggest, navigationRef } = connect;
  const anchor = (showToken ? editorRef.current : dotRef.current) ?? undefined;
  // The caret moved without typing (arrows, Home, End, a press): the chooser opens when it lands in a
  // reference being typed and closes when it leaves one. Up and Down are the chooser's own keys.
  const refreshSuggest = (change: { readonly key: string | undefined }): void => {
    if (disabled) {
      return;
    }
    if (change.key !== undefined && !CARET_KEYS.includes(change.key)) {
      return;
    }
    const next = typedAtSelection(liveValue(), selectionRef.current);
    setSuggest((current) => (sameTyped(current, next) ? current : next));
  };
  const { openedRef, bigChipRef, bigSeedRef, epochRef, setPreviewText } = connect;
  const canvas = useFieldPreview(props.canvasProperty);
  // The press that closed the large editor, by its event time. The editor closes on the press's
  // capture (CustomValueEditor's outside press), React renders that before the field's own handlers
  // run, and the field then saw a press on a clipped chip with no editor open and opened it again:
  // a press on the chip that opened the editor was a close and a reopen, never a toggle (soak
  // SP-10). The press is named by its time, not a timer's flag, so a quick next press is its own.
  const pressAtRef = useRef<number | undefined>(undefined);
  const closedAtRef = useRef<number | undefined>(undefined);
  // A layout effect, so it listens from the commit that opened the editor: a press in the frame
  // before an ordinary effect ran (a quick double press under a slow CPU) went unnamed.
  useLayoutEffect(() => {
    if (big === undefined) {
      return undefined;
    }
    // Capture on the window runs before the editor's own listener on the document.
    const note = (event: Event): void => {
      pressAtRef.current = event.timeStamp;
    };
    window.addEventListener('mousedown', note, true);
    return () => window.removeEventListener('mousedown', note, true);
  }, [big]);
  const closeBig = (): void => {
    closedAtRef.current = pressAtRef.current;
    pressAtRef.current = undefined;
    setBig(undefined);
  };
  // The value as it would be with `chosen` picked, worked out from the value
  // the chooser opened on: previews change the field, and a pick after three
  // of them must still be one change from where it started.
  const withChosen = (chosen: string): string => {
    const base = openedRef.current?.value ?? liveValue();
    if (chipTarget !== undefined) {
      return replaceVariableAt(base, chipTarget.index, chosen);
    }
    return insertBindingAt(base, chosen, selectionRef.current);
  };
  // Shown, never written, and never handed to the field: the field this wraps writes what reaches its
  // change handler (a live write as you type), so a preview that went through it was a save per hovered
  // row (soak SP-09), and every field had to be taught to tell the two apart. The preview is this
  // wrapper's own: its token editor shows it in place of the field's value, and the canvas shows it on
  // the selected element when the field holds a property's whole value (canvasProperty). Putting the
  // original back is dropping it: the field never changed.
  const draftTo = (next: string, kind: 'preview' | 'restore'): void => {
    if (kind === 'preview') {
      setPreviewText(next);
      canvas.show(next);
    } else {
      setPreviewText(undefined);
      canvas.takeBack();
    }
  };
  const openChooser = (): void => {
    openedRef.current = { value: liveValue(), previewed: false };
    setOpen(true);
  };
  const closeChooser = (): void => {
    // Closed without a pick: whatever was previewed goes back, then the session ends.
    restore({ when: 'batched' });
    openedRef.current = undefined;
    setChipTarget(undefined);
    setSuggest(undefined);
    setOpen(false);
  };
  // A pick from a pressed chip swaps that chip; a pick from typing completes
  // what was typed; any other pick replaces the selection or goes in at the caret.
  const pick = (chosen: string): void => {
    const current = liveValue();
    if (suggest !== undefined) {
      const completed = completeTypedVariable(current, suggest, chosen);
      setSuggest(undefined);
      onPick(completed.value);
      placeCaretAfterPick(editorRef, field.inputRef, completed);
      return;
    }
    const next = withChosen(chosen);
    // A pick ends the session: a preview still in flight must not land after it. The canvas keeps the
    // preview for the write to settle; the field shows the pick once its value arrives.
    epochRef.current += 1;
    openedRef.current = undefined;
    canvas.handOver();
    // The field keeps showing the pick until its own value arrives (the effect on the field's value
    // below), so no frame paints the value the pick replaced.
    setPreviewText(next);
    onPick(next);
    setChipTarget(undefined);
    setOpen(false);
  };
  // Where the pick would land in the field's expression: the filter judges each variable's
  // computed value there (valueSlot.ts), not against the property alone.
  const pickSlot = (): ValueSlot | undefined => {
    const base = openedRef.current?.value ?? liveValue();
    if (suggest !== undefined) {
      return slotOfMarked(completeTypedVariable(liveValue(), suggest, SLOT_MARK).value);
    }
    if (chipTarget !== undefined) {
      return slotOfMarked(replaceVariableAt(base, chipTarget.index, SLOT_MARK));
    }
    return slotOfMarked(insertBindingAt(base, SLOT_MARK, selectionRef.current));
  };
  // A preview carries the epoch it was asked in. Restoring bumps the epoch, so a preview that was
  // scheduled (a hover waiting for its frame) or sent before the restore is dropped when it arrives
  // and can never be applied after it.
  const preview = (chosen: string, epoch: number): void => {
    const opened = openedRef.current;
    if (opened === undefined || epoch !== epochRef.current) {
      return;
    }
    openedRef.current = { ...opened, previewed: true };
    // Flushed: a preview arrives from an animation frame or a key, outside React's batching, and the
    // field and the canvas should show it in the same frame.
    flushSync(() => draftTo(withChosen(chosen), 'preview'));
  };
  // THE restore: the value goes back to the one the chooser opened on, which was captured once, at
  // opening, and is the only source of truth for it. Idempotent, and it wins over any preview still in
  // flight (the epoch). `now` flushes the field before the caller's own event goes on, so the blur a
  // press causes commits the original; `batched` is for places already inside a render or an effect.
  // The preview is only ever a draft (draftTo), never a write, history entry or save.
  const restore = ({ when }: { readonly when: 'now' | 'batched' }): void => {
    epochRef.current += 1;
    const opened = openedRef.current;
    if (opened === undefined || !opened.previewed) {
      return;
    }
    openedRef.current = { ...opened, previewed: false };
    if (when === 'now') {
      flushSync(() => draftTo(opened.value, 'restore'));
    } else {
      draftTo(opened.value, 'restore');
    }
  };
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  // Unmounting with a preview still showing (the selection changed, the project switched) puts the original back too.
  useEffect(() => () => restoreRef.current({ when: 'batched' }), []);
  // Every other way out (a press anywhere, the canvas, Escape, Tab, focus, scroll, selection): ahead of the close.
  useExitRestore({ active: open || suggest !== undefined, restore: () => restoreRef.current({ when: 'now' }) });
  // The press that opened the large editor on a clipped chip also opens the chooser, once, here.
  const openOnMountRef = useRef({ chip: props.initialChip, open: openChooser, disabled });
  openOnMountRef.current = { chip: props.initialChip, open: openChooser, disabled };
  useEffect(() => {
    const { chip, open: openNow, disabled: off } = openOnMountRef.current;
    if (chip !== undefined && off !== true) {
      setChipTarget(chip);
      openNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  const extraClassName = props.className ? ` ${props.className}` : '';
  const tokenClassName = showToken ? ' is-token' : '';
  return (
    <span
      ref={wrapRef}
      className={`embed-editor_varconnect${extraClassName}${tokenClassName}`}
      {...connectWrapperHandlers({ showToken, field, readCaret, onCaretMoved: refreshSuggest })}
      {...composeKeyDownCapture(
        bigEditorTriggers({
          disabled,
          big,
          expanded: props.expanded,
          open,
          wrapRef,
          liveValue,
          closedByThisPress: (press) => closedAtRef.current !== undefined && closedAtRef.current === press.timeStamp,
          onOpen: (rect, chip) => {
            bigChipRef.current = chip;
            // Taken once, at opening: the editor opens on what the field shows, its own text or else
            // the value it inherits (model/customValueSeed.ts).
            bigSeedRef.current = customValueSeed({ own: liveValue(), declared: connect.declared });
            setBig(rect);
          },
        }),
        (event) => suggestKeyDown(event, { suggest, navigationRef, onDismiss: () => setSuggest(undefined) }),
      )}
      onInput={(event) => {
        readCaret();
        // Only the field's own typing: the chooser's search and a big editor
        // opened from here are React children too, and their input bubbles here.
        if (disabled || !(event.target instanceof Node) || !wrapRef.current?.contains(event.target)) {
          return;
        }
        setSuggest(typedAtSelection(liveValue(), selectionRef.current));
      }}
    >
      {field.prepared}
      {showToken ? (
        <ConnectTokenField
          connect={props}
          ariaLabel={ariaLabel}
          value={value}
          chips={applied.chips}
          chipOf={(reference) => referenceChip(reference, applied.vars)}
          chipText={chipText}
          hintValue={hintValue}
          field={field}
          editorRef={editorRef}
          setActive={connect.setActive}
          guard={{
            restoredValue: () => {
              const opened = openedRef.current;
              if (opened === undefined || !opened.previewed) {
                return undefined;
              }
              restore({ when: 'batched' });
              return opened.value;
            },
          }}
          onChip={(chip) => {
            // The chip is a toggle: pressing the one whose chooser is open closes it and leaves it
            // closed. The chip sits inside the chooser's anchor, so the dismiss logic does not also
            // treat the press as an outside press (popupDismiss.ts), which would reopen it.
            if (open && chipTarget?.index === chip.index) {
              closeChooser();
              return;
            }
            setSuggest(undefined);
            setChipTarget(chip);
            if (!open) {
              openChooser();
            }
          }}
        />
      ) : undefined}
      {/* A field that is one variable is changed through its chip, so it drops the
          dot. A code field is an expression a variable sits in (`calc(var(--a) * 2)`),
          and a pick goes in at the caret, so it keeps the dot to add another. */}
      {!applied.isVar || props.code === true ? (
        <ConnectDot
          dotRef={dotRef}
          disabled={disabled}
          ariaLabel={ariaLabel}
          open={open}
          onPress={readCaret}
          onToggle={() => {
            if (open) {
              closeChooser();
              return;
            }
            setChipTarget(undefined);
            setSuggest(undefined);
            openChooser();
          }}
        />
      ) : undefined}
      <ConnectPopups
        trigger={props.trigger}
        picker={pickerOf({ open, anchor, suggest, chipTarget, applied, navigationRef })}
        applied={applied}
        prop={prop}
        big={big}
        label={prop || ariaLabel}
        wrapRef={wrapRef}
        value={value}
        seed={bigSeedRef.current}
        // A plain value is replaced; an expression has the variable put in where
        // the caret was, or over what was selected, so picking one inside a
        // calc() no longer throws the calc away. See insertBinding.ts.
        onPick={pick}
        slot={open || suggest !== undefined ? pickSlot() : undefined}
        onPreview={preview}
        previewEpoch={() => epochRef.current}
        onPreviewEnd={(timing) => restore(timing)}
        onClosePicker={closeChooser}
        openChip={bigChipRef.current}
        onCloseBig={closeBig}
        // Escape closes the editor and puts the caret back in the field it came from.
        onCancelBig={() => {
          setBig(undefined);
          editorRef.current?.focus();
        }}
        onSave={onPick}
      />
    </span>
  );
}

// The field's state: the picker and the big editor, the variable its value
// holds, the input it wraps, and where the caret was last seen.
function useVariableConnect({ prop, code, canvasProperty, children }: VariableConnectProps) {
  const [open, setOpen] = useState(false);
  // The variable the chooser previews (hovered or arrowed), shown in place of the field's own value.
  const [previewText, setPreviewText] = useState<string | undefined>(undefined);
  // True while the token editor's contentEditable holds focus — keeps it mounted even if
  // the user edits the value down to a non-variable mid-type (so focus/caret aren't lost).
  const [active, setActive] = useState(false);
  const dotRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const ownValue = childValue(children);
  // The value the field shows while its selector sets none, asked only for a field holding a whole
  // property's value: the large editor opens on it (customValueSeed.ts).
  const declared = useDeclaredValue(canvasProperty !== undefined && ownValue === '' ? canvasProperty : '');
  const value = previewText ?? ownValue;
  // The field's own value moved (a pick's save landed, the selection changed): it is what to show.
  useEffect(() => setPreviewText(undefined), [ownValue]);
  const placeholder = childPlaceholder(children);
  // A variable hint uses the same catalog and chips, but stays outside the
  // editable value so reading or focusing it cannot create a local declaration.
  const hintValue = value === '' && /var\(/i.test(placeholder) ? placeholder : '';
  const applied = useAppliedVariable({ value: value || hintValue, open, focused: active, prop });
  // Render the token editor while a variable is applied, or while it still has focus.
  const showToken = applied.isVar || active || !!code;
  const field = useWrappedField(children);
  const chipText = applied.binding ?? applied.varText;
  const liveValue = (): string => fieldLiveValue(editorRef, field.inputRef, chipText, value);
  const { selectionRef, readCaret } = useCaretTracker(editorRef, field.inputRef);
  // The chip a press opened the chooser for, and the reference being typed.
  const [chipTarget, setChipTarget] = useState<PressedChip | undefined>(undefined);
  const [suggest, setSuggest] = useState<TypedVariable | undefined>(undefined);
  const navigationRef = useRef<PickerNavigation | undefined>(undefined);
  // The value the chooser opened on, and whether the arrows have previewed another.
  const openedRef = useRef<{ readonly value: string; readonly previewed: boolean } | undefined>(undefined);
  // Bumped by every restore and pick: a preview asked before it is stale.
  const epochRef = useRef(0);
  const [big, setBig] = useState<DOMRect | undefined>(undefined);
  // The chip whose press opened the large editor, if the press was on one.
  const bigChipRef = useRef<PressedChip | undefined>(undefined);
  // What the large editor opened on, and where that came from: its close writes only a change.
  const bigSeedRef = useRef<CustomValueSeed>({ text: '', source: 'none' });
  const wrapRef = useRef<HTMLSpanElement>(null);
  return {
    open,
    setOpen,
    setActive,
    dotRef,
    editorRef,
    value,
    applied,
    showToken,
    field,
    chipText,
    hintValue: applied.isVar ? hintValue : '',
    liveValue,
    selectionRef,
    readCaret,
    chipTarget,
    setChipTarget,
    suggest,
    setSuggest,
    navigationRef,
    openedRef,
    epochRef,
    setPreviewText,
    bigChipRef,
    bigSeedRef,
    declared,
    big,
    setBig,
    wrapRef,
  };
}

// What a field's commit asks the chooser first: with a preview showing, the original value (and the
// preview put away), so a blur never commits what was only being looked at.
interface PreviewGuard {
  readonly restoredValue: () => string | undefined;
}

// The rich token editor over the wrapped input, wired to stand in for it.
function ConnectTokenField({
  connect,
  ariaLabel,
  value,
  chips,
  chipOf,
  chipText,
  hintValue,
  field,
  editorRef,
  setActive,
  guard,
  onChip,
}: {
  connect: VariableConnectProps;
  chipOf: (reference: string) => Chip;
  guard: PreviewGuard;
  ariaLabel: string;
  value: string;
  chips: Chip[];
  chipText: string;
  hintValue: string;
  field: WrappedField;
  editorRef: RefObject<HTMLDivElement>;
  setActive: (active: boolean) => void;
  onChip: (chip: PressedChip) => void;
}) {
  const { disabled, code, stepMin } = connect;
  return (
    <>
      <TokenField
        value={value}
        chips={hintValue ? [] : chips}
        chipBare={chipText}
        chipVar={chipText}
        chipOf={chipOf}
        // The big editor wraps a text area, which holds line breaks; a panel's one-line input cannot.
        lineBreaks={isValidElement(connect.children) && connect.children.type === 'textarea' ? 'keep' : 'join'}
        onDraft={connect.onDraft ?? ((next) => pushDraft(field, next))}
        className={`${field.childClass} embed-editor_varconnect-editor`}
        ariaLabel={ariaLabel}
        placeholder={hintValue ? '' : childPlaceholder(connect.children)}
        {...(disabled === undefined ? {} : { disabled })}
        editorRef={editorRef}
        {...tokenFieldHandlers({ field, guard, setActive, disabled, onChip })}
        {...(code === undefined ? {} : { code })}
        {...(stepMin === undefined ? {} : { stepMin })}
      />
      {hintValue ? (
        <VariableHint
          value={hintValue}
          chips={chips}
          className={field.childClass}
          disabled={disabled ?? false}
          onPick={() => onChip({ index: 0, binding: chips[0]?.text ?? '' })}
        />
      ) : undefined}
    </>
  );
}

// The two popups a field opens: the variable picker, and the big value editor.
function ConnectPopups({
  picker,
  applied,
  prop,
  big,
  label,
  wrapRef,
  value,
  seed,
  onPick,
  slot,
  onPreview,
  previewEpoch,
  onPreviewEnd,
  onClosePicker,
  onCloseBig,
  onCancelBig,
  openChip,
  onSave,
  trigger,
}: {
  trigger: DOMRect | undefined;
  picker: PickerOpening | undefined;
  applied: ReturnType<typeof useAppliedVariable>;
  prop: string | undefined;
  big: DOMRect | undefined;
  label: string;
  wrapRef: RefObject<HTMLSpanElement>;
  value: string;
  seed: CustomValueSeed;
  onPick: (binding: string) => void;
  slot: ValueSlot | undefined;
  onPreview: (binding: string, epoch: number) => void;
  previewEpoch: () => number;
  onPreviewEnd: (timing: PreviewEndTiming) => void;
  onClosePicker: () => void;
  onCloseBig: () => void;
  onCancelBig: () => void;
  openChip: PressedChip | undefined;
  onSave: (value: string) => void;
}) {
  return (
    <>
      {picker ? (
        <VariablePicker
          anchor={picker.anchor}
          within={wrapRef.current ?? undefined}
          {...(trigger === undefined ? {} : { trigger })}
          vars={applied.vars}
          loading={applied.loading}
          {...(prop === undefined ? {} : { prop })}
          {...(picker.selectedBinding === undefined ? {} : { selectedBinding: picker.selectedBinding })}
          {...(picker.typing === undefined ? {} : { typing: picker.typing })}
          {...(slot === undefined ? {} : { slot })}
          onPreview={onPreview}
          previewEpoch={previewEpoch}
          onPreviewEnd={onPreviewEnd}
          onPick={onPick}
          onClose={onClosePicker}
        />
      ) : undefined}
      {big ? (
        <CustomValue
          connectField={connectCustomField}
          value={seed.text}
          label={label}
          prop={prop}
          anchor={big}
          anchorEl={wrapRef.current ?? undefined}
          onCancel={onCancelBig}
          {...(openChip === undefined ? {} : { openChip })}
          onSave={(next: string) => {
            onCloseBig();
            // The same path a picked variable takes — one way in and out of a
            // field, whether the value came from the picker or was typed. An inherited value
            // the editor opened on and closed on unchanged is not one (customValueSeed.ts).
            if (customValueWrites(seed, value, next)) {
              onSave(next);
            }
          }}
        />
      ) : undefined}
    </>
  );
}

// The variable the field's value holds, if any, and the chips it draws.
//
// A variable is applied when the value contains a var(…) — pure, or inside an expression
// like calc(var(…) + 10px) — or when a bare value equals a project variable's NAME (a
// native binding reads back as its "group/leaf" name). Load the shared list only when
// the value could carry a variable (so numbers, lengths, colors don't trigger it).
function useAppliedVariable({ value, open, focused, prop }: { value: string; open: boolean; focused: boolean; prop: string | undefined }) {
  const raw = value.replace(/!\s*important\s*$/i, '').trim();
  const embedVar = raw.match(/var\(\s*--[A-Za-z0-9_-]+[^)]*\)/i)?.[0];
  // Native size variables may read back as `group/name (resolved value)`. Match using
  // the name portion while keeping the complete raw text as the replaceable token.
  const nativeNames = nativeVariableNames(raw);
  const nameLike = !embedVar && nativeNames.some((name) => name !== '' && /[A-Za-z]/.test(name) && !name.includes('(') && !/^[#.\d]/.test(name));
  // A field in use loads them too: a reference pasted into it is drawn with its catalog name.
  const { vars, loading } = useSharedVars({ active: open || focused || !!embedVar || nameLike });
  const current = resolveVariable({ vars, embedVar, nameLike, nativeNames, prop });
  const isVar = !!embedVar || !!current;
  const binding = current?.binding ?? embedVar;
  // The exact substring of the value that IS the variable — the token editor splits
  // around it. For a native binding the whole (bare) value is the variable.
  const varText = embedVar ?? (current ? raw : '');
  const chips = valueChips({ raw, varText, vars, current, embedVar });
  return { vars, loading, isVar, binding, varText, chips };
}

// Resolve the applied variable — by its var() binding, or by NAME / "group/leaf" path.
function resolveVariable({
  vars,
  embedVar,
  nameLike,
  nativeNames,
  prop,
}: {
  vars: ProjectVariable[];
  embedVar: string | undefined;
  nameLike: boolean;
  nativeNames: string[];
  prop: string | undefined;
}): ProjectVariable | undefined {
  if (embedVar) {
    return vars.find((variable) => variable.binding === embedVar);
  }
  if (!nameLike) {
    return undefined;
  }
  const fullPath = (variable: ProjectVariable) => (variable.group ? `${variable.group}/${variable.name}` : variable.name);
  return vars.find((variable) => {
    if (!varTypeAllowed(prop, variable.type)) {
      return false;
    }
    const catalogNames = [...nativeVariableNames(variable.name), ...nativeVariableNames(fullPath(variable))];
    return nativeNames.some((name) => catalogNames.includes(name));
  });
}

// The chip one `var(--…)` reference is drawn as: the catalog's name, type and value when the
// project declares it, and its own name drawn as a size otherwise. Pasted references are drawn
// with it too, so a paste looks the way the value will once it is read back.
export function referenceChip(reference: string, vars: readonly ProjectVariable[]): Chip {
  const known = vars.find((variable) => variable.binding === reference);
  return {
    text: reference,
    name: known?.name ?? bindingName(reference),
    type: known?.type ?? 'Size', // i18n-ignore: a variable type id.
    ...(known === undefined ? {} : { value: known.value }),
  };
}

// Every variable in the value, as chips. An expression built out of tokens — a
// clamp() of four of them — is the normal case in a variables sheet, and showing
// only the first as a chip left the rest looking like text that happens to say
// `var(`.
function valueChips({
  raw,
  varText,
  vars,
  current,
  embedVar,
}: {
  raw: string;
  varText: string;
  vars: ProjectVariable[];
  current: ProjectVariable | undefined;
  embedVar: string | undefined;
}): Chip[] {
  if (!varText) {
    return [];
  }
  const chips = [...raw.matchAll(VARIABLE_REFERENCE_PATTERN)].map((match) => referenceChip(match[0], vars));
  if (chips.length) {
    return chips;
  }
  const chipName = current?.name ?? (embedVar ? bindingName(embedVar) : raw);
  return [{ text: varText, name: chipName, type: current?.type ?? 'Size' }]; // i18n-ignore: a variable type id.
}

// The wrapped child: an <input> in a panel field, a <textarea> in the big editor.
//
// Hand the token editor a ref to the real <input> so it can push serialized edits back
// through the field's own onChange/commit; merge with any ref the child already carries.
function useWrappedField(children: ReactNode) {
  const inputRef = useRef<FieldRefValue>(null);
  const child = isValidElement<ChildFieldProps>(children) ? children : undefined;
  const attachRef = (element: FieldRefValue) => {
    inputRef.current = element;
    if (child) {
      updateChildRef(child, element);
    }
  };
  const prepared = child ? cloneElement(child, { ref: attachRef }) : children;
  const childClass = child?.props.className ?? 'u-input';
  // The wrapped input's own focus/blur handlers (draft guard + commit). We call them
  // directly from the token editor rather than dispatching synthetic focus events —
  // React's focusin/focusout delegation isn't a reliable target, and missing the blur
  // would leave the edit uncommitted. On commit we first push the finished value into the
  // input via the native setter (flushSync so the parent's draft state is up to date),
  // then invoke its onBlur so commit() reads the final value.
  const childHandlers = child?.props;
  // …but onBlur's commit() closes over the input's `draft`. Our flushSync push re-renders
  // the input with a NEW closure (draft = the serialized value); the handler we captured
  // this render still sees the PRE-edit draft and would commit that (e.g. the bare
  // variable name, dropping the calc() we just typed). Read the LATEST handler via a ref,
  // updated after the flushSync re-render, so commit() reads the pushed value.
  const childHandlersRef = useRef(childHandlers);
  childHandlersRef.current = childHandlers;
  const fakeEvent = () => ({
    preventDefault() {},
    stopPropagation() {},
    target: inputRef.current,
    currentTarget: inputRef.current,
  });
  return { inputRef, prepared, childClass, childHandlers, childHandlersRef, fakeEvent };
}

type WrappedField = ReturnType<typeof useWrappedField>;

// What the field says RIGHT NOW, rather than what the parent last heard.
//
// No caller passes `onDraft`, so text typed into the rich token editor never
// reaches the parent's state — the child's `value` prop still holds whatever
// was there before the edit began. Reading that was how picking a variable
// wiped an expression: the field showed `calc(2rem + )`, the prop still said
// `70rem`, and a plain value is one a variable is supposed to replace.
//
// (Pressing the dot used to blur the field, which committed the draft and
// hid this by accident. Keeping focus so the caret survives took that
// accident away, which is what made the wipe show up every time.)
function fieldLiveValue(editorRef: RefObject<HTMLDivElement>, inputRef: MutableRefObject<FieldRefValue>, chipText: string, value: string): string {
  const editor = editorRef.current;
  if (editor) {
    return serializeTokens(editor, chipText, chipText);
  }
  return inputRef.current?.value ?? value;
}

// Every edit, into the field this stands in for. Without it the rich editor is a
// different field with the same look: the input behind it keeps the value from
// before the edit, and whatever live preview that input drives while you type never
// runs. A caller that wants the drafts itself (the big value editor) passes its own.
function pushDraft(field: WrappedField, next: string): void {
  const input = field.inputRef.current;
  if (!input) {
    return;
  }
  setInputValue(input, next);
  field.childHandlersRef.current?.onChange?.(field.fakeEvent());
}

// The token editor's focus and commit, handed over to the input it stands for,
// and a chip press that opens the picker.
function tokenFieldHandlers({
  field,
  guard,
  setActive,
  disabled,
  onChip,
}: {
  field: WrappedField;
  guard: PreviewGuard;
  setActive: (active: boolean) => void;
  disabled: boolean | undefined;
  onChip: (chip: PressedChip) => void;
}) {
  return {
    onFocusField: () => {
      setActive(true);
      field.childHandlers?.onFocus?.(field.fakeEvent());
    },
    onCommit: (shown: string) => {
      // A blur while a preview shows commits the value the chooser opened on, never the preview.
      const final = guard.restoredValue() ?? shown;
      const input = field.inputRef.current;
      // Only text that differs from the field's goes through its change. A change is an edit to
      // the field (LiveTextInput's blur commits after one), so pushing the text it already held
      // made every blur a write: a chip pressed twice to toggle its picker passes focus through
      // the field, and that blur wrote the shown value into the rule (soak SP-10).
      if (input) {
        if (input.value !== final) {
          // Drive the controlled field directly. This guarantees its draft becomes
          // the serialized expression before the latest blur closure commits it;
          // a synthetic DOM input event could remain batched and commit the original
          // bare variable instead.
          flushSync(() => {
            setInputValue(input, final);
            field.childHandlersRef.current?.onChange?.(field.fakeEvent());
          });
        }
      }
      field.childHandlersRef.current?.onBlur?.(field.fakeEvent());
      setActive(false);
    },
    onChipClick: (chip: PressedChip) => {
      if (!disabled) {
        onChip(chip);
      }
    },
  };
}

// The wrapper's own listeners. Every way a caret can end up somewhere: typing,
// clicking into the field, dragging a selection, arrowing about — including the
// focus the big value editor puts there itself when it opens, since nothing has
// been typed or clicked at that point, so without it the first thing you do in it
// has no recorded position.
//
// The token editor covers the input it stands for, so the pointer never reaches
// it — a field that lights something up while hovered (gap's bands on the canvas)
// stayed dark unless it also had focus. Hand enter and leave over the same way
// focus and blur are handed over, and only while the editor is the thing on top;
// otherwise the input hears them itself.
function connectWrapperHandlers({
  showToken,
  field,
  readCaret,
  onCaretMoved,
}: {
  showToken: boolean;
  field: WrappedField;
  readCaret: () => void;
  /** Called after the caret moved by key or press (not by typing): the chooser follows it. */
  onCaretMoved: (change: { readonly key: string | undefined }) => void;
}) {
  return {
    onMouseEnter: showToken ? (event: React.MouseEvent) => field.childHandlersRef.current?.onMouseEnter?.(event) : undefined,
    onMouseLeave: showToken ? (event: React.MouseEvent) => field.childHandlersRef.current?.onMouseLeave?.(event) : undefined,
    onKeyUp: (event: React.KeyboardEvent) => {
      readCaret();
      onCaretMoved({ key: event.key });
    },
    onMouseUp: () => {
      readCaret();
      onCaretMoved({ key: undefined });
    },
    onSelect: readCaret,
    onFocus: readCaret,
  };
}

// The whole value, in a box big enough to read it.
//
// The variables sheet has had this for a while and the style panel had
// nothing: a `calc()` of three variables in a 90px field is edited through a
// slot showing a third of itself. Both now open it the same two ways — a
// press on a field whose value does not fit, and `=` in any field at all —
// and it is the same box, so it behaves identically wherever it appears.
//
// Here rather than on each field because this wraps nearly every input in
// the panel, and `onPick` is already the path a value takes to be written.
function bigEditorTriggers({
  disabled,
  big,
  expanded,
  open,
  wrapRef,
  liveValue,
  closedByThisPress,
  onOpen,
}: {
  disabled: boolean | undefined;
  big: DOMRect | undefined;
  expanded: boolean | undefined;
  open: boolean;
  wrapRef: RefObject<HTMLSpanElement>;
  liveValue: () => string;
  /** Whether the large editor closed on this very press: then the press was the toggle that closed it. */
  closedByThisPress: (press: Event) => boolean;
  onOpen: (rect: DOMRect, chip: PressedChip | undefined) => void;
}) {
  const openBig = (chip?: PressedChip) => {
    const wrap = wrapRef.current;
    if (wrap) {
      onOpen(wrap.getBoundingClientRect(), chip);
    }
  };
  // The chip under a press or a key, in this field's token editor.
  const chipAt = (target: EventTarget): PressedChip | undefined => {
    const field = wrapRef.current?.querySelector<HTMLElement>('.embed-editor_varconnect-editor');
    return field === null || field === undefined ? undefined : pressedChip(field, target);
  };
  return {
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      // `=` is not something a CSS value starts with, and it is what the
      // variables sheet already uses — one key, the same everywhere.
      if (event.key === '=' && !disabled && !big && !expanded) {
        event.preventDefault();
        event.stopPropagation();
        openBig();
        return;
      }
      // Enter or Space on a chip acts as a press on it.
      if ((event.key === 'Enter' || event.key === ' ') && !disabled && !big && !expanded && !open) {
        const chip = chipAt(event.target);
        if (chip !== undefined && wrapRef.current !== null && doesNotFit(wrapRef.current, liveValue())) {
          event.preventDefault();
          event.stopPropagation();
          openBig(chip);
        }
      }
    },
    onMouseDownCapture: (event: React.MouseEvent) => {
      // …or while the picker is up. It portals to <body>, but a portal is still a
      // React CHILD, so its presses capture through here: on a value long enough to
      // open the big editor, choosing a variable was taken as a press on the field —
      // the pick never landed and the big editor opened over it instead.
      const target = event.target;
      // The press on the field that closed its large editor (the chip it opened from, pressed again)
      // is that close and nothing more: it must not open the editor, or the chip's chooser, again.
      // Checked first: whether the field has rendered the close yet depends on the browser's order.
      if (closedByThisPress(event.nativeEvent)) {
        if (target instanceof Element && target.closest('.var-custom, .embed-editor_varpicker') === null) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (disabled || big || expanded || open) {
        return;
      }
      // The dot and the swatch are their own controls; a press on those means
      // what it has always meant.
      if (
        target instanceof Element &&
        target.closest('.embed-editor_varconnect-dot, .embed-editor_varconnect-hint, ' + '.u-color-swatch, .embed-editor_varpicker, .var-custom')
      ) {
        return;
      }
      // Only when the value has outgrown the field. Putting the caret in a
      // slot showing a third of what is being changed is the worst place in
      // the app to edit from, and it is exactly where a long value lands you.
      if (!wrapRef.current || !doesNotFit(wrapRef.current, liveValue())) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // The same measurement decided both: a clipped chip opens the editor AND its chooser.
      openBig(chipAt(event.target));
    },
  };
}

// The dot is how a value with no variable in it reaches the picker. It used to be
// the token field's alternative, which was the same thing while the token field
// only ever appeared for a value that HAD one — but a field editing code shows for
// every value, and without this a plain number had no way to connect. A chip is
// its own way in, so it stays the one case with no dot. The code editors draw
// the same dot over a whole value (components/CodeVariables.tsx).
export function ConnectDot({
  dotRef,
  disabled,
  ariaLabel,
  open,
  onPress,
  onToggle,
}: {
  dotRef: React.RefObject<HTMLButtonElement>;
  disabled: boolean | undefined;
  ariaLabel: string;
  open: boolean;
  onPress: () => void;
  onToggle: () => void;
}) {
  return (
    <button
      ref={dotRef}
      type="button"
      className="embed-editor_varconnect-dot"
      disabled={disabled}
      data-tooltip={ariaLabel}
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      aria-expanded={open}
      onMouseDown={(event) => {
        // Don't let the press move focus off the field. The picker takes
        // focus for its search box a moment later either way, but the
        // caret stays put — and stays visible — rather than the field
        // going dark the instant the dot is touched.
        event.preventDefault();
        onPress();
      }}
      onClick={onToggle}
    >
      <PlusIcon />
    </button>
  );
}

// Where the caret was when the picker was opened, recorded as it moves rather
// than grabbed when the dot is pressed.
//
// Reading it on the press alone was too late to be reliable: the picker's
// search field takes focus the moment it opens, and a field that has lost
// focus has no selection to ask about. Keeping the last known position means
// the answer is already in hand before anything moves.
//
// The token editor's own offset counts a chip as ONE character, while the
// value it serializes to spells that chip out as `var(--x)`. An offset from
// one measured against the other lands in the wrong place, so the marks
// before the caret are expanded to the length they serialize to.
function useCaretTracker(editorRef: RefObject<HTMLDivElement>, inputRef: MutableRefObject<FieldRefValue>) {
  const selectionRef = useRef<ValueSelection | undefined>(undefined);
  const readCaret = () => {
    const editor = editorRef.current;
    if (!editor) {
      const input = inputRef.current;
      const start = input?.selectionStart;
      const end = input?.selectionEnd;
      selectionRef.current = typeof start === 'number' && typeof end === 'number' ? { start: Math.min(start, end), end: Math.max(start, end) } : undefined;
      return;
    }
    const selection = selectionOffsets(editor);
    // Nothing selected IN THE FIELD at this moment — the wrapper hears focus and
    // select events from everything inside it, and the field itself goes quiet the
    // instant the picker takes focus. Keep the last position we knew rather than
    // forgetting it: recording the caret as it moves is only worth anything if the
    // answer survives until the pick, and a forgotten one puts the variable at the
    // end of the value.
    if (selection === undefined) {
      return;
    }
    selectionRef.current = { start: serializedOffset(editor, selection.start), end: serializedOffset(editor, selection.end) };
  };
  return { selectionRef, readCaret };
}

// The caret offset `at` (chips counted as one character) as an offset into the
// serialized value. Each chip serializes to its OWN binding — a value can hold
// several, and they need not be the same variable — so the lengths are read off
// the chips themselves rather than assumed equal.
const CARET_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Backspace', 'Delete'];

function sameTyped(left: TypedVariable | undefined, right: TypedVariable | undefined): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return left.start === right.start && left.end === right.end && left.query === right.query;
}

const ZERO_WIDTH_SPACE = '\u200B';

function serializedOffset(editor: HTMLElement, at: number): number {
  const bindings = Array.from(editor.querySelectorAll<HTMLElement>('[data-chip]')).map((node) => node.dataset['binding'] ?? '');
  let length = 0;
  let chip = 0;
  for (const ch of fieldText(editor).slice(0, at)) {
    if (ch === CHIP_MARK) {
      length += (bindings[chip++] ?? '').length;
    } else if (ch !== ZERO_WIDTH_SPACE) {
      // The zero-width spaces that hold a caret beside a chip are text in the field but
      // nothing in the value (serializeTokens strips them), so they add no offset. Counted,
      // they pushed the caret one past the reference being typed and the chooser never opened.
      length += 1;
    }
  }
  return length;
}

// How the chooser opens: from where, with which variable marked, and, while a
// reference is being typed, the name typed so far and the keys it answers.
interface PickerOpening {
  readonly anchor: HTMLElement;
  readonly selectedBinding: string | undefined;
  readonly typing: { readonly query: string; readonly navigationRef: MutableRefObject<PickerNavigation | undefined> } | undefined;
}

// Typing outranks the dot: a reference being typed shows the chooser even with
// the dot's own chooser closed. A pressed chip marks its own variable; the dot
// marks the field's variable when the field is one.
function pickerOf({
  open,
  anchor,
  suggest,
  chipTarget,
  applied,
  navigationRef,
}: {
  open: boolean;
  anchor: HTMLElement | undefined;
  suggest: TypedVariable | undefined;
  chipTarget: PressedChip | undefined;
  applied: ReturnType<typeof useAppliedVariable>;
  navigationRef: MutableRefObject<PickerNavigation | undefined>;
}): PickerOpening | undefined {
  if (anchor === undefined) {
    return undefined;
  }
  if (suggest !== undefined) {
    return { anchor, selectedBinding: undefined, typing: { query: suggest.query, navigationRef } };
  }
  if (!open) {
    return undefined;
  }
  if (chipTarget !== undefined) {
    return { anchor, selectedBinding: chipTarget.binding || undefined, typing: undefined };
  }
  return { anchor, selectedBinding: applied.isVar ? applied.binding : undefined, typing: undefined };
}

// The reference being typed at a collapsed caret; a selection is not typing.
function typedAtSelection(value: string, selection: ValueSelection | undefined): TypedVariable | undefined {
  if (selection === undefined) {
    return undefined;
  }
  if (selection.start !== selection.end) {
    return undefined;
  }
  if (selection.end > value.length) {
    return undefined;
  }
  return typedVariableAt(value, selection.end);
}

// While the chooser follows typing, the field's arrow keys move through it,
// Enter and Tab take the marked variable, and Escape puts it away. Caught on the
// way down so the field never sees them: Enter would commit, and an arrow in a
// code field steps the number under the caret.
function suggestKeyDown(
  event: React.KeyboardEvent,
  {
    suggest,
    navigationRef,
    onDismiss,
  }: { suggest: TypedVariable | undefined; navigationRef: MutableRefObject<PickerNavigation | undefined>; onDismiss: () => void },
): void {
  if (suggest === undefined) {
    return;
  }
  const navigation = navigationRef.current;
  if (navigation === undefined) {
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    event.stopPropagation();
    navigation.move(event.key === 'ArrowDown' ? 1 : -1);
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    if (navigation.pick()) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      onDismiss();
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
  }
}

// Two capture-phase key listeners on one element, the first given the first word.
function composeKeyDownCapture<T extends { onKeyDownCapture: (event: React.KeyboardEvent) => void }>(
  handlers: T,
  first: (event: React.KeyboardEvent) => void,
): T {
  return {
    ...handlers,
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      first(event);
      if (!event.isPropagationStopped()) {
        handlers.onKeyDownCapture(event);
      }
    },
  };
}

// After a typed reference is completed, the caret goes just past the variable,
// ready for whatever comes next in the expression. The field rebuilds from the
// new value first, so this waits a frame.
function placeCaretAfterPick(
  editorRef: RefObject<HTMLDivElement>,
  inputRef: MutableRefObject<FieldRefValue>,
  completed: { readonly value: string; readonly caret: number },
): void {
  requestAnimationFrame(() => {
    const editor = editorRef.current;
    if (editor !== null && editor.isConnected) {
      editor.focus();
      setCaretOffset(editor, fieldOffsetOf(completed.value, completed.caret));
      return;
    }
    const input = inputRef.current;
    if (input !== null && 'setSelectionRange' in input && input.isConnected) {
      input.focus();
      input.setSelectionRange(completed.caret, completed.caret);
    }
  });
}
