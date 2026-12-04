// What a person sees for an option beyond what Astro's schema says: plain words, the words it may be searched
// by, and the narrower shape the screen offers when Astro accepts more (`security.csp` as on or off; a
// detailed policy stays code). A curated type must be one the schema accepts: the catalog test holds every entry
// to the installed Astro's schema. An option Site settings also shows names its field there (`siteField`), and
// then takes that screen's words, value rules and planner, so the two screens agree on every shared option.
import type { MessageKey } from '../i18n/messageRef';
import type { SiteFieldId } from '../siteSettings/siteSettingsContract';
import type { ConfigGroupId } from './configGroups';
import type { ConfigLiteral, OptionType } from './optionTypes';
import type { TextFormat } from './textFormats';

/**
 * Why the option is never written by the screen's draft, whatever its value. `ownRow`: it has a row of its own that
 * reviews and writes each change itself (the hosting mode, the adapter and the add-ons, which may install or remove a
 * package). The others are only shown, with where they are changed.
 */
export const READ_ONLY_REASONS = ['ownRow', 'packages', 'redirects', 'project', 'secrets'] as const;
export type ReadOnlyReason = (typeof READ_ONLY_REASONS)[number];

export interface CuratedOption {
  readonly path: string;
  readonly group: ConfigGroupId;
  readonly label: MessageKey;
  readonly help: MessageKey;
  /** English words the search also finds it by; the label and the key are always searched. */
  readonly synonyms?: readonly string[];
  /** A narrower shape than the schema's (never wider). */
  readonly type?: OptionType;
  /** The format each text value is checked against; `plain` when absent. */
  readonly format?: TextFormat;
  /** The format of a key/value option's keys; `plain` when absent. */
  readonly keyFormat?: TextFormat;
  /** The Site settings field this option is, whose rules and words it shares. */
  readonly siteField?: SiteFieldId;
  /** Values offered while typing (browser targets). */
  readonly suggestions?: readonly string[];
  readonly readOnly?: ReadOnlyReason;
  /** Words for some choices, by `String(choice)`; other choices show as written. */
  readonly choiceLabels?: Readonly<Record<string, MessageKey>>;
  /**
   * A muted second line under some choices, by `String(choice)`, saying what a choice does where its label alone is
   * not enough ("Each page gets its own folder" under "/about/"). With any, the menu also marks Astro's default.
   */
  readonly choiceDescriptions?: Readonly<Record<string, MessageKey>>;
  /** Astro's default when its schema writes none (Markdown's GitHub style is on unless turned off). */
  readonly fallback?: ConfigLiteral;
  /** Words for a default that is not one value (`vite.build.cssTarget` follows `vite.build.target`). */
  readonly fallbackWords?: MessageKey;
  /**
   * What an empty field shows when Astro has no default to show: a value in the option's own form (`en`,
   * `https://example.com`). Written as code, never translated.
   */
  readonly example?: string;
}

/** On and off, for a choice that holds `true` and `false` among other values. */
export const BOOLEAN_CHOICE_LABELS: Readonly<Record<string, MessageKey>> = {
  true: 'config.choice.on',
  false: 'config.choice.off',
};
