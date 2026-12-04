// The languages a site may list, for the language pickers of "Site and URLs" (ConfigLocales.tsx): a designer picks
// "French · Français" instead of having to know `fr`. Only the codes are listed here; every name comes from the
// platform (`Intl.DisplayNames`), in English and in the language itself, so there is no bundled table of names to
// keep Studio's download small or to go stale. A code not listed is still accepted when it is a well-formed BCP 47
// language tag that Astro's language rule takes ("Custom code…").
import { assert } from '../../../shared/core/assert';
import { localeValue } from '../../../shared/properties/siteSettings/siteSettingsContract';

/**
 * The listed codes: the languages websites are most often written in, and the regional and script variants a site
 * commonly tells apart (`pt-BR` and `pt-PT`, `zh-Hans` and `zh-Hant`). Kept in code order.
 */
export const LOCALE_CODES: readonly string[] = [
  'af',
  'am',
  'ar',
  'az',
  'be',
  'bg',
  'bn',
  'bs',
  'ca',
  'cs',
  'cy',
  'da',
  'de',
  'de-AT',
  'de-CH',
  'el',
  'en',
  'en-AU',
  'en-CA',
  'en-GB',
  'en-IE',
  'en-IN',
  'en-NZ',
  'en-US',
  'eo',
  'es',
  'es-419',
  'es-AR',
  'es-ES',
  'es-MX',
  'et',
  'eu',
  'fa',
  'fi',
  'fil',
  'fr',
  'fr-BE',
  'fr-CA',
  'fr-CH',
  'ga',
  'gl',
  'gu',
  'he',
  'hi',
  'hr',
  'hu',
  'hy',
  'id',
  'is',
  'it',
  'ja',
  'ka',
  'kk',
  'km',
  'kn',
  'ko',
  'ky',
  'lo',
  'lt',
  'lv',
  'mk',
  'ml',
  'mn',
  'mr',
  'ms',
  'mt',
  'my',
  'nb',
  'ne',
  'nl',
  'nl-BE',
  'nn',
  'no',
  'pa',
  'pl',
  'ps',
  'pt',
  'pt-BR',
  'pt-PT',
  'ro',
  'ru',
  'si',
  'sk',
  'sl',
  'sq',
  'sr',
  'sr-Latn',
  'sv',
  'sw',
  'ta',
  'te',
  'th',
  'tl',
  'tr',
  'uk',
  'ur',
  'uz',
  'vi',
  'zh',
  'zh-CN',
  'zh-HK',
  'zh-Hans',
  'zh-Hant',
  'zh-TW',
  'zu',
];

/** The most languages a site lists here; Astro takes more, but no designer picks them one by one. */
export const SITE_LOCALES_MAX = 100;

export interface LocaleNames {
  readonly code: string;
  /** The language's name in English, the interface's working language for codes. */
  readonly english: string;
  /** Its name in itself ("Français"); the English name again where the platform has no native name. */
  readonly native: string;
}

const englishNames = new Intl.DisplayNames(['en'], { type: 'language' });

function nativeName(code: string, fallback: string): string {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? fallback;
  } catch {
    return fallback;
  }
}

/** A code's names; a code the platform does not know is named by itself. */
export function localeNames(code: string): LocaleNames {
  assert(code.length > 0, 'A language code is never empty');
  let english: string;
  try {
    english = englishNames.of(code) ?? code;
  } catch {
    english = code;
  }
  return { code, english, native: nativeName(code, english) };
}

/** The picker's row words: "French · Français", or just "French" where both names are the same. */
export function localeLabel(names: LocaleNames): string {
  return names.native.toLowerCase() === names.english.toLowerCase() ? names.english : `${names.english} · ${names.native}`;
}

/** What a search matches beyond the row's words: the code, so `pt-br` finds "Portuguese (Brazil)". */
export function localeKeywords(names: LocaleNames): string {
  return `${names.code} ${names.code.toLowerCase()} ${names.english} ${names.native}`;
}

/**
 * A typed code as the site would write it, or undefined when it is not one: a well-formed BCP 47 language tag
 * (`Intl.getCanonicalLocales` accepts it) that Astro's language rule takes too (siteSettingsContract `localeValue`).
 */
export function customLocale(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    const [canonical] = Intl.getCanonicalLocales(trimmed);
    if (canonical === undefined) {
      return undefined;
    }
    return localeValue(trimmed);
  } catch {
    return undefined;
  }
}

/** Codes in the order a list keeps them: alphabetical by code, as the order of Astro's `locales` has no meaning. */
export function sortedLocales(codes: readonly string[]): readonly string[] {
  const sorted = [...new Set(codes)].sort((first, second) => first.localeCompare(second, 'en'));
  assert(sorted.length <= codes.length, 'Sorting never adds a language');
  return sorted;
}
