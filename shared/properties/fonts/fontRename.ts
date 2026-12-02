// The two names a font card lets a person change in place: the font's name (its family) and its main CSS variable
// (`--font-fraunces`). One pure rule set, so the card refuses a bad name with a toast before anything is asked of
// the host, and the host refuses the same name again at its boundary (fontChanges.ts) and against the project's
// real CSS (fontVariableRename.ts). A new variable is stricter than one Stacki only reads: lowercase letters,
// digits and single dashes (`--[a-z0-9-]+`), the shape Astro's own examples use, so it can never clash by case.
import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { FONT_LIMITS } from './fontLimits';
import { isCssVariable, isFamilyName } from './fontNames';

/** Why a name typed into a card is refused; each has its own toast (fontsText.ts). */
export const RENAME_REFUSALS = ['empty', 'too-long', 'shape', 'unchanged', 'taken'] as const;
export type RenameRefusal = (typeof RENAME_REFUSALS)[number];

const NEW_VARIABLE = /^--[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A variable Stacki may write as a font's new name: `--` then lowercase words joined by single dashes. */
export function isNewFontVariable(value: string): boolean {
  return value.length <= FONT_LIMITS.nameCharsMax && NEW_VARIABLE.test(value) && isCssVariable(value);
}

/**
 * What a person typed as a variable, made ready: trimmed, with `--` added when they left it out. Nothing else is
 * corrected: a space, a capital or an underscore is refused, never quietly rewritten.
 */
export function variableDraft(typed: string): string {
  const trimmed = typed.trim();
  return trimmed.length === 0 || trimmed.startsWith('--') ? trimmed : `--${trimmed}`;
}

/** Checks a new variable for a font against the variables the project already has (`taken`, excluding `current`). */
export function checkVariableRename(typed: string, current: string, taken: ReadonlySet<string>): Result<string, RenameRefusal> {
  assert(isCssVariable(current), 'A font being renamed has a CSS variable');
  const draft = variableDraft(typed);
  if (draft.length === 0 || draft === '--') {
    return err('empty');
  }
  if (draft.length > FONT_LIMITS.nameCharsMax) {
    return err('too-long');
  }
  if (draft === current) {
    return err('unchanged');
  }
  if (!isNewFontVariable(draft)) {
    return err('shape');
  }
  if (taken.has(draft)) {
    return err('taken');
  }
  assert(draft.startsWith('--'), 'A checked variable is a custom property');
  return ok(draft);
}

/** Checks a new family name against the other configured fonts' names (`others`, compared without case). */
export function checkFamilyRename(typed: string, current: string, others: readonly string[]): Result<string, RenameRefusal> {
  assert(others.length <= FONT_LIMITS.familiesMax, 'Configured fonts are bounded');
  const draft = typed.trim();
  if (draft.length === 0) {
    return err('empty');
  }
  if (draft.length > FONT_LIMITS.nameCharsMax) {
    return err('too-long');
  }
  if (draft === current) {
    return err('unchanged');
  }
  if (!isFamilyName(draft)) {
    return err('shape');
  }
  const lower = draft.toLowerCase();
  if (others.some((name) => name.toLowerCase() === lower)) {
    return err('taken');
  }
  return ok(draft);
}
