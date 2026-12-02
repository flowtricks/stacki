// The chip choices for what a provider downloads: plain-words hints for the common character sets ("latin" is
// English and most Western European languages), and the file formats a provider is known to serve, so a chip
// that could only fail is never offered. Anything already written stays a choice, so reading a config never
// hides what it says. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { FONT_FILE_FORMATS, type FontFileFormat } from '../../../../shared/properties/fonts/fontAdvanced';
import type { FontProvider } from '../../../../shared/properties/fonts/fontsContract';
import type { MessageKey } from '../../../lib/i18n/localeContext';

const SUBSET_HINTS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['latin', 'fonts.advanced.subsetHint.latin'],
  ['latin-ext', 'fonts.advanced.subsetHint.latinExt'],
  ['cyrillic', 'fonts.advanced.subsetHint.cyrillic'],
  ['cyrillic-ext', 'fonts.advanced.subsetHint.cyrillicExt'],
  ['greek', 'fonts.advanced.subsetHint.greek'],
  ['greek-ext', 'fonts.advanced.subsetHint.greekExt'],
  ['vietnamese', 'fonts.advanced.subsetHint.vietnamese'],
  ['arabic', 'fonts.advanced.subsetHint.arabic'],
  ['hebrew', 'fonts.advanced.subsetHint.hebrew'],
  ['devanagari', 'fonts.advanced.subsetHint.devanagari'],
  ['thai', 'fonts.advanced.subsetHint.thai'],
  ['japanese', 'fonts.advanced.subsetHint.japanese'],
  ['korean', 'fonts.advanced.subsetHint.korean'],
  ['chinese-simplified', 'fonts.advanced.subsetHint.chineseSimplified'],
  ['chinese-traditional', 'fonts.advanced.subsetHint.chineseTraditional'],
]);

/** The hint a character set's chip shows as its tip; undefined for a set Stacki has no words for. */
export function subsetHint(subset: string): MessageKey | undefined {
  return SUBSET_HINTS.get(subset);
}

/**
 * The formats each provider is known to serve. Fontsource publishes WOFF2, WOFF and TTF files; for the others
 * Stacki does not know better than Astro, so every format Astro names is offered.
 */
const PROVIDER_FORMATS: Readonly<Partial<Record<FontProvider, readonly FontFileFormat[]>>> = {
  fontsource: ['woff2', 'woff', 'ttf'],
};

/** The format chips a font shows: what its provider serves, plus any format already written, in Astro's order. */
export function formatChoices(provider: FontProvider, written: readonly FontFileFormat[]): readonly FontFileFormat[] {
  assert(written.length <= FONT_FILE_FORMATS.length, 'Formats are bounded by the parser');
  const served = PROVIDER_FORMATS[provider] ?? FONT_FILE_FORMATS;
  const choices = FONT_FILE_FORMATS.filter((format) => served.includes(format) || written.includes(format));
  assert(choices.length > 0, 'A provider serves at least one format');
  return choices;
}
