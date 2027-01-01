// The keys that move the selection among its siblings: ⌘[ one place earlier and ⌘] one place later
// (Ctrl+[ and Ctrl+] elsewhere). They are Figma's Send backward and Bring forward: on a page, what is
// written later is drawn in front, so "forward" is later in the page and one row down in the Navigator.
//
// Matched on the physical key, as the wrap chords are: many layouts type "[" only with AltGr, and the two
// keys beside each other are what the hand knows. ⌘⇧[ and ⌘⌥[ are other chords (a code editor folds with
// them) and are left alone.
//
// The key handler (src/app/model/appKeys.ts), the canvas replay (src/app/state/appNodeEdits.ts) and the
// defaults canvas's guard (useDefaultsKeyboard.ts) read this table. The canvas frame writes the two codes out
// (electron/preload/frameDesign.ts imports nothing); test/electron/preload/frameDesign.test.js holds them to it.
import { assert } from '../../shared/core/assert';
import type { KeyPress } from '../../shared/properties/keyPress';

export const SIBLING_STEPS = ['earlier', 'later'] as const;
export type SiblingStep = (typeof SIBLING_STEPS)[number];

/** The physical key and the US character of each step's chord. */
export const SIBLING_STEP_KEYS = {
  earlier: { code: 'BracketLeft', key: '[' },
  later: { code: 'BracketRight', key: ']' },
} as const satisfies Record<SiblingStep, { readonly code: string; readonly key: string }>;

/** The step a key press asks for, or undefined for any other press. */
export function siblingStepOfPress(press: KeyPress): SiblingStep | undefined {
  if (press.altKey || press.shiftKey) {
    return undefined;
  }
  if (press.metaKey || press.ctrlKey) {
    return SIBLING_STEPS.find((step) => SIBLING_STEP_KEYS[step].code === press.code);
  }
  return undefined;
}

/** The step a canvas frame forwarded, or undefined: project code posts to the same window. */
export function parseSiblingStep(input: unknown): SiblingStep | undefined {
  return SIBLING_STEPS.find((step) => step === input);
}

/** The press the app replays for a step the canvas forwarded, as the platform sends it, so the one key handler decides. */
export function siblingStepPress(step: SiblingStep, platform: NodeJS.Platform): KeyPress {
  const mac = platform === 'darwin';
  const press = { ...SIBLING_STEP_KEYS[step], metaKey: mac, ctrlKey: !mac, altKey: false, shiftKey: false };
  assert(siblingStepOfPress(press) === step, 'siblingStepPress: the replayed press reads back as its own step');
  return press;
}
