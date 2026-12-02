// Which brand mark a package's row starts with (owner request, 2026-12-02; docs/packages-screen.md). An explicit
// table: exact package names first, then a few scopes and prefixes. The marks are simple-icons 16.37.0 (CC0),
// vendored in resources/packageLogos/ (NOTICE.md says how). A package with no mark gets Central's font icon (`@fontsource/*`) or
// its box icon, in the same tile, so rows align. Each mark sits on a light or a dark tile, chosen from its brand
// colour so it reads at 3:1 or better on any panel (packageLogos.test.js checks every pair). Pure: the files'
// addresses are in packageLogoUrls.ts, so tests and tools read this without a bundler.
// i18n-ignore-file: brand names and package names, spelled the same in every language.
import { assert } from '../../../shared/core/assert';

export const PACKAGE_LOGOS = {
  alpinedotjs: { title: 'Alpine.js', hex: '8BC0D0', tile: 'dark' },
  astro: { title: 'Astro', hex: 'BC52EE', tile: 'dark' },
  autoprefixer: { title: 'Autoprefixer', hex: 'DD3735', tile: 'light' },
  biome: { title: 'Biome', hex: '60A5FA', tile: 'dark' },
  bun: { title: 'Bun', hex: '000000', tile: 'light' },
  chartdotjs: { title: 'Chart.js', hex: 'FF6384', tile: 'dark' },
  cloudflare: { title: 'Cloudflare', hex: 'F38020', tile: 'dark' },
  esbuild: { title: 'esbuild', hex: 'FFCF00', tile: 'dark' },
  eslint: { title: 'ESLint', hex: '4B32C3', tile: 'light' },
  fontawesome: { title: 'Font Awesome', hex: '538DD7', tile: 'dark' },
  framer: { title: 'Framer', hex: '0055FF', tile: 'light' },
  gsap: { title: 'GSAP', hex: '0AE448', tile: 'dark' },
  htmx: { title: 'htmx', hex: '3366CC', tile: 'light' },
  jest: { title: 'Jest', hex: 'C21325', tile: 'light' },
  lodash: { title: 'Lodash', hex: '3492FF', tile: 'dark' },
  lucide: { title: 'Lucide', hex: 'F56565', tile: 'dark' },
  mdx: { title: 'MDX', hex: '1B1F24', tile: 'light' },
  netlify: { title: 'Netlify', hex: '00C7B7', tile: 'dark' },
  nodedotjs: { title: 'Node.js', hex: '5FA04E', tile: 'dark' },
  npm: { title: 'npm', hex: 'CB3837', tile: 'light' },
  pnpm: { title: 'pnpm', hex: 'F69220', tile: 'dark' },
  postcss: { title: 'PostCSS', hex: 'DD3A0A', tile: 'light' },
  preact: { title: 'Preact', hex: '673AB8', tile: 'light' },
  prettier: { title: 'Prettier', hex: 'F7B93E', tile: 'dark' },
  react: { title: 'React', hex: '61DAFB', tile: 'dark' },
  sanity: { title: 'Sanity', hex: '0D0E12', tile: 'light' },
  sass: { title: 'Sass', hex: 'CC6699', tile: 'dark' },
  sentry: { title: 'Sentry', hex: '362D59', tile: 'light' },
  sharp: { title: 'sharp', hex: '99CC00', tile: 'dark' },
  solid: { title: 'Solid', hex: '2C4F7C', tile: 'light' },
  storybook: { title: 'Storybook', hex: 'FF4785', tile: 'dark' },
  stripe: { title: 'Stripe', hex: '635BFF', tile: 'light' },
  supabase: { title: 'Supabase', hex: '3FCF8E', tile: 'dark' },
  svelte: { title: 'Svelte', hex: 'FF3E00', tile: 'dark' },
  swiper: { title: 'Swiper', hex: '6332F6', tile: 'light' },
  tailwindcss: { title: 'Tailwind CSS', hex: '06B6D4', tile: 'dark' },
  threedotjs: { title: 'Three.js', hex: '000000', tile: 'light' },
  typescript: { title: 'TypeScript', hex: '3178C6', tile: 'light' },
  vercel: { title: 'Vercel', hex: '000000', tile: 'light' },
  vite: { title: 'Vite', hex: '9135FF', tile: 'light' },
  vitest: { title: 'Vitest', hex: '00FF74', tile: 'dark' },
  vuedotjs: { title: 'Vue.js', hex: '4FC08D', tile: 'dark' },
  yarn: { title: 'Yarn', hex: '2C8EBB', tile: 'dark' },
  zod: { title: 'Zod', hex: '408AFF', tile: 'dark' },
} as const satisfies Record<string, { readonly title: string; readonly hex: string; readonly tile: 'light' | 'dark' }>;

export type LogoSlug = keyof typeof PACKAGE_LOGOS;

/** The bound on vendored marks: each is a file in the app, so the list stays small (packageLogos.test.js). */
export const PACKAGE_LOGOS_MAX = 48;

/** Exact package names. */
export const LOGO_NAMES: Readonly<Record<string, LogoSlug>> = {
  '@biomejs/biome': 'biome',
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
  vitest: 'vitest',
  vue: 'vuedotjs',
  wrangler: 'cloudflare',
  yarn: 'yarn',
  zod: 'zod',
};

/** Scopes and prefixes, tried in order after the exact names: the first that starts the name wins. */
export const LOGO_PREFIXES: readonly (readonly [string, LogoSlug])[] = [
  ['@astrojs/', 'astro'],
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

export type PackageLogo = { readonly kind: 'mark'; readonly slug: LogoSlug } | { readonly kind: 'font' } | { readonly kind: 'box' };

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
