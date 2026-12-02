// Pure conversions between a setting's value and what its control shows: typed text and back, and "Load links
// ahead" as its two choices (how much, and when). No React here, so the rules are tested without a screen.
import {
  fieldSpec,
  parseFieldValue,
  type PrefetchStrategy,
  type PrefetchValue,
  type SiteFieldView,
  type SiteValue,
} from '../../../shared/properties/siteSettings/siteSettingsContract';

const LIST_SEPARATOR = /[\s,]+/;

/** The value as the person sees it typed. */
export function shownText(value: SiteValue | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Typed text as a value of the setting, or undefined when it is not one (the caller's toast says why). */
export function typedValue(view: SiteFieldView, text: string): SiteValue | undefined {
  const kind = fieldSpec(view.field).kind;
  const trimmed = text.trim();
  const input: unknown =
    kind === 'port'
      ? /^\d{1,5}$/.test(trimmed)
        ? Number(trimmed)
        : trimmed
      : kind === 'locales' || kind === 'domains'
        ? trimmed.split(LIST_SEPARATOR).filter(Boolean)
        : trimmed;
  try {
    return parseFieldValue(view.field, input);
  } catch {
    return undefined;
  }
}

export type PrefetchMode = 'off' | 'marked' | 'all';
export const PREFETCH_MODES: readonly PrefetchMode[] = ['off', 'marked', 'all'];

export function prefetchParts(value: PrefetchValue | undefined): { readonly mode: PrefetchMode; readonly strategy: PrefetchStrategy | undefined } {
  if (value === undefined || value === false) {
    return { mode: 'off', strategy: undefined };
  }
  if (value === true) {
    return { mode: 'marked', strategy: undefined };
  }
  return { mode: value.prefetchAll === true ? 'all' : 'marked', strategy: value.defaultStrategy };
}

export function prefetchOf(mode: PrefetchMode, strategy: PrefetchStrategy | undefined): PrefetchValue {
  if (mode === 'off') {
    return false;
  }
  if (mode === 'marked' && strategy === undefined) {
    return true;
  }
  return { ...(mode === 'all' ? { prefetchAll: true } : {}), ...(strategy === undefined ? {} : { defaultStrategy: strategy }) };
}

export function isPrefetch(value: SiteValue): value is PrefetchValue {
  return typeof value === 'boolean' || (typeof value === 'object' && !Array.isArray(value));
}

/** How a typed setting's input sits in its row: small at the line's end, or wide (beside or under the label). */
export function inputWidthOf(view: SiteFieldView): 'small' | 'wide' {
  const kind = fieldSpec(view.field).kind;
  return kind === 'port' || kind === 'basePath' || kind === 'locale' ? 'small' : 'wide';
}
