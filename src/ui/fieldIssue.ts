// What a field's label row says about the field's value: whether it is required, and what is wrong with it now.
// Why a context: a CMS field's label row is drawn by whichever frame fits its kind (a prop field, a rich text frame,
// a group's frame), so the field that knows its rules provides the state once and every frame reads the same one.
// The props panel's own required props pass the same state without a context (PropFieldLabel.tsx).
//
// The state is calm by design: the field keeps its normal fill. The label (and its asterisk) take the danger
// colour, a warning mark sits at the end of the label row with the words as its tooltip, and assistive technology
// reads the same words through `aria-describedby`. Nothing is appended under the field (errors are toasts).
import { createContext } from 'react';
import { assert } from '../../shared/core/assert';

export interface FieldIssue {
  /** What is wrong, in a designer's words: the mark's tooltip and the controls' description. */
  readonly message: string;
}

export interface FieldMarks {
  readonly required: boolean;
  readonly issue: FieldIssue | undefined;
}

export const NO_FIELD_MARKS: FieldMarks = { required: false, issue: undefined };

/** The marks of the field whose label row is being drawn; none outside a field that states them. */
export const FieldMarksContext = createContext<FieldMarks>(NO_FIELD_MARKS);

/**
 * When an empty required field starts to say so. `now` is an item that already exists: a field already empty on open
 * shows its mark, quietly. `touched` is a form not yet saved: a field shows it once the person has left it, or once a
 * save was attempted (the form then switches to `now`). `withheld` is a group that holds nothing yet: an optional
 * group left wholly empty is valid, so its own required fields only matter once something is put in it.
 */
export type RequiredReveal = 'now' | 'touched' | 'withheld';
export const RequiredRevealContext = createContext<RequiredReveal>('now');

// The controls that take `aria-invalid` (ARIA 1.2 lists it for text boxes, combo boxes, list boxes and the like).
const FIELD_CONTROLS =
  'input:not([type="hidden"]), textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="listbox"], [role="spinbutton"]';
// A custom dropdown's trigger is a button, which takes no `aria-invalid` or `aria-required` (and its stylesheet fills a
// trigger marked invalid, the whole-field red this state replaces): it is described, nothing more.
const DESCRIBED_ONLY = 'button.dd-trigger';
// Marks a control whose attributes this module wrote, so a clean-up never removes attributes a control set itself.
const OWNED = 'data-field-issue-aria';
// A label row draws at most a field's worth of controls; a CMS group's nested fields are skipped, not counted.
const FIELD_CONTROLS_MAX = 64;

/**
 * Gives the controls of one field (those inside `field` but not inside a nested field) `aria-required`, and while
 * there is an issue `aria-invalid` and the description. Returns the clean-up that takes back what it wrote.
 * Why the DOM: the controls are drawn by a dozen different components (text, number, dropdown, rich text, image),
 * and one pass from the label row reaches them all without threading three attributes through each one.
 */
export function markFieldControls(field: Element, marks: FieldMarks, descriptionId: string): () => void {
  assert(descriptionId.length > 0, 'markFieldControls: a description id');
  const controls = ownControls(field, `${FIELD_CONTROLS}, ${DESCRIBED_ONLY}`);
  assert(controls.length <= FIELD_CONTROLS_MAX, 'markFieldControls: a field has a bounded number of controls');
  for (const control of controls) {
    control.setAttribute(OWNED, '');
    const stated = control.matches(FIELD_CONTROLS);
    if (marks.required && stated) {
      control.setAttribute('aria-required', 'true');
    }
    if (marks.issue === undefined) {
      continue;
    }
    if (stated) {
      control.setAttribute('aria-invalid', 'true');
    }
    control.setAttribute('aria-describedby', withToken(control.getAttribute('aria-describedby') ?? undefined, descriptionId));
  }
  return () => {
    for (const control of controls) {
      if (!control.hasAttribute(OWNED)) {
        continue;
      }
      control.removeAttribute(OWNED);
      control.removeAttribute('aria-required');
      control.removeAttribute('aria-invalid');
      const rest = withoutToken(control.getAttribute('aria-describedby') ?? undefined, descriptionId);
      if (rest === '') {
        control.removeAttribute('aria-describedby');
      } else {
        control.setAttribute('aria-describedby', rest);
      }
    }
  };
}

/**
 * Brings the first field with an issue under `container` into view and puts the caret in its first control, as a
 * save attempt does. Returns whether there was one.
 */
export function focusFirstFieldIssue(container: Element): boolean {
  const mark = container.querySelector('.field-issue-mark');
  if (mark === null) {
    return false;
  }
  const field = mark.closest('.props-field');
  assert(field !== null, 'focusFirstFieldIssue: a mark sits in a field');
  field.scrollIntoView({ block: 'center', inline: 'nearest' });
  const control = ownControls(field, `${FIELD_CONTROLS}, ${DESCRIBED_ONLY}`).find((candidate) => candidate instanceof HTMLElement);
  if (control instanceof HTMLElement) {
    control.focus({ preventScroll: true });
  }
  return true;
}

function ownControls(field: Element, selector: string): readonly Element[] {
  const all = Array.from(field.querySelectorAll(selector)).slice(0, FIELD_CONTROLS_MAX * 4);
  return all.filter((control) => control.closest('.props-field') === field).slice(0, FIELD_CONTROLS_MAX);
}

function withToken(list: string | undefined, token: string): string {
  const tokens = (list ?? '').split(/\s+/).filter((entry) => entry !== '' && entry !== token);
  return [...tokens, token].join(' ');
}

function withoutToken(list: string | undefined, token: string): string {
  return (list ?? '')
    .split(/\s+/)
    .filter((entry) => entry !== '' && entry !== token)
    .join(' ');
}
