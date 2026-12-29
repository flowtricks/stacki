// Which brand mark a package's row starts with (owner request, 2026-12-02; docs/packages-screen.md). An explicit
// table: exact package names first, then a few scopes and prefixes. The marks themselves are the app's one set
// (src/ui/brandLogos/, vendored in resources/brandLogos/); this file only maps package names to them. A package with no
// mark gets Central's font icon (`@fontsource/*`) or its box icon, on the same dark tile, so rows align
// (packageLogos.test.js checks the mapping). Pure, so tests and tools read it without a bundler.
// i18n-ignore-file: package names, spelled the same in every language.
import { assert } from '../../../shared/core/assert';
import type { BrandSlug } from '../../ui/brandLogos/brandLogoTable';

/** Exact package names. */
export const LOGO_NAMES: Readonly<Record<string, BrandSlug>> = {
  '@mdx-js/mdx': 'mdx',
  '@mdx-js/react': 'mdx',
  '@stripe/stripe-js': 'stripe',
  '@types/node': 'nodedotjs',
  '@types/react': 'react',
  '@types/react-dom': 'react',
  alpinejs: 'alpinedotjs',
  astro: 'astro',
  autoprefixer: 'autoprefixer',
  bun: 'bun',
  'chart.js': 'chartdotjs',
  esbuild: 'esbuild',
  eslint: 'eslint',
  'framer-motion': 'framer',
  gsap: 'gsap',
  'htmx.org': 'htmx',
  jest: 'jest',
  '@darkroom.engineering/lenis': 'lenis',
  '@studio-freight/lenis': 'lenis',
  '@studio-freight/react-lenis': 'lenis',
  lenis: 'lenis',
  lodash: 'lodash',
  'lodash-es': 'lodash',
  lucide: 'lucide',
  'lucide-react': 'lucide',
  'lucide-static': 'lucide',
  'netlify-cli': 'netlify',
  npm: 'npm',
  pnpm: 'pnpm',
  postcss: 'postcss',
  preact: 'preact',
  prettier: 'prettier',
  'prettier-plugin-astro': 'prettier',
  'prettier-plugin-tailwindcss': 'prettier',
  'typescript-eslint': 'eslint',
  react: 'react',
  'react-dom': 'react',
  sass: 'sass',
  'sass-embedded': 'sass',
  sharp: 'sharp',
  'solid-js': 'solid',
  storybook: 'storybook',
  stripe: 'stripe',
  svelte: 'svelte',
  swiper: 'swiper',
  tailwindcss: 'tailwindcss',
  three: 'threedotjs',
  typescript: 'typescript',
  vercel: 'vercel',
  vite: 'vite',
  // Vite+ draws Vite's mark, as the formatter dropdown does (shared/properties/formatting/formatterRegistry.ts).
  'vite-plus': 'vite',
  vitest: 'vitest',
  vue: 'vuedotjs',
  wrangler: 'cloudflare',
  cf: 'cloudflare',
  yarn: 'yarn',
  zod: 'zod',
};

/** Scopes and prefixes, tried in order after the exact names: the first that starts the name wins. */
export const LOGO_PREFIXES: readonly (readonly [string, BrandSlug])[] = [
  ['@astrojs/', 'astro'],
  ['@biomejs/', 'biome'],
  ['@eslint/', 'eslint'],
  ['@voidzero-dev/', 'vite'],
  ['lenis/', 'lenis'],
  ['@tailwindcss/', 'tailwindcss'],
  ['@sveltejs/', 'svelte'],
  ['@vitejs/', 'vite'],
  ['@vue/', 'vuedotjs'],
  ['@storybook/', 'storybook'],
  ['@sentry/', 'sentry'],
  ['@supabase/', 'supabase'],
  ['@sanity/', 'sanity'],
  ['@react-three/', 'threedotjs'],
  ['@typescript-eslint/', 'eslint'],
  ['eslint-plugin-', 'eslint'],
  ['eslint-config-', 'eslint'],
  ['@fortawesome/', 'fontawesome'],
];

/** Scopes with no brand mark of their own that still say what they are: Central's font icon. */
const FONT_PREFIXES: readonly string[] = ['@fontsource/', '@fontsource-variable/'];

export type PackageLogo = { readonly kind: 'mark'; readonly slug: BrandSlug } | { readonly kind: 'font' } | { readonly kind: 'box' };

export function packageLogoOf(name: string): PackageLogo {
  assert(name.length > 0, 'packageLogoOf: a package has a name');
  const exact = Object.hasOwn(LOGO_NAMES, name) ? LOGO_NAMES[name] : undefined;
  if (exact !== undefined) {
    return { kind: 'mark', slug: exact };
  }
  const prefixed = LOGO_PREFIXES.find(([prefix]) => name.startsWith(prefix));
  if (prefixed !== undefined) {
    return { kind: 'mark', slug: prefixed[1] };
  }
  return FONT_PREFIXES.some((prefix) => name.startsWith(prefix)) ? { kind: 'font' } : { kind: 'box' };
}
