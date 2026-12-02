// The brand marks any screen may draw beside a product's name (owner request, 2026-12-02: the robots.txt editor's
// crawler rows; the Packages screen's marks belong here too, see resources/brandLogos/NOTICE.md). Brand marks are an
// owner-approved exception to "Central icons only": a company is named by its own mark, which Central does not have.
// The marks are simple-icons 16.37.0 (CC0), recorded in resources/brandLogos/. Each sits on a light or a dark tile,
// chosen from its brand colour so it reads at 3:1 or better in either theme (brandLogos.test.js checks every pair).
// Pure: the path data is in brandLogoPaths.ts, so tests and tools read this without a bundler.
// i18n-ignore-file: brand names, spelled the same in every language.

export const BRAND_LOGOS = {
  anthropic: { title: 'Anthropic', hex: '191919', tile: 'light' },
  apple: { title: 'Apple', hex: '000000', tile: 'light' },
  bytedance: { title: 'ByteDance', hex: '3C8CFF', tile: 'dark' },
  claude: { title: 'Claude', hex: 'D97757', tile: 'dark' },
  duckduckgo: { title: 'DuckDuckGo', hex: 'DE5833', tile: 'dark' },
  google: { title: 'Google', hex: '4285F4', tile: 'dark' },
  googlegemini: { title: 'Google Gemini', hex: '8E75B2', tile: 'dark' },
  meta: { title: 'Meta', hex: '0467DF', tile: 'light' },
  perplexity: { title: 'Perplexity', hex: '1FB8CD', tile: 'dark' },
} as const satisfies Record<string, { readonly title: string; readonly hex: string; readonly tile: 'light' | 'dark' }>;

export type BrandSlug = keyof typeof BRAND_LOGOS;

/** The bound on vendored marks: each is data in the app, so the set stays small (brandLogos.test.js). */
export const BRAND_LOGOS_MAX = 64;

export function isBrandSlug(value: string): value is BrandSlug {
  return Object.hasOwn(BRAND_LOGOS, value);
}
