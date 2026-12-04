// What a card or a problem asks the Fonts screen to open: the add window (to add, replace or add files to a
// font), or Review changes for a ready request. The screen owns the one window open at a time.
import type { FontsState } from '../../../shared/properties/fonts/fontsContract';
import type { ChangeOf } from './ChangeDialog';
import type { OnlineProvider } from '../../../shared/properties/fonts/fontsContract';

export type AddMode =
  | { readonly kind: 'add' }
  /** Another font under the same CSS variable: tags and roles stay connected. */
  | { readonly kind: 'replace'; readonly cssVariable: string; readonly family: string }
  /** More files for an uploaded font. */
  | { readonly kind: 'faces'; readonly cssVariable: string; readonly family: string };

export interface AddFontStart {
  readonly mode: AddMode;
  /** A variable a page already asks for (a "Set it up" fix). */
  readonly cssVariable: string | undefined;
  /** `exists`: a page already has the `<Font>` tag (a FontFamilyNotFound fix), so no tag is added again. */
  readonly tag: 'add' | 'exists';
  /** A family name to search for first (a "may only work on some computers" fix). */
  readonly search: string | undefined;
  /** Font files already in the project to set up as this font (a loose file's "Set up"), project-relative. */
  readonly files: readonly string[];
  /** The online provider to start on (the card's provider list); Google Fonts when not given. */
  readonly provider?: OnlineProvider;
}

export type FontAction =
  | { readonly kind: 'add'; readonly start: AddFontStart }
  | {
      readonly kind: 'review';
      readonly title: string;
      readonly changeOf: ChangeOf;
      readonly deleteSwitch: boolean;
      /** The description the review opened from; later descriptions do not re-run it. */
      readonly state: FontsState;
    };

export const ADD_NEW: AddFontStart = { mode: { kind: 'add' }, cssVariable: undefined, tag: 'add', search: undefined, files: [] };
