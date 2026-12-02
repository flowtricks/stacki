// A short built-in glossary of packages a designer meets in an Astro site (plan, decision 12): a plain, translated
// description and the group the package belongs to, so the list reads "Runs your website" or "Helps build it"
// rather than raw names. Anything not here shows its own published text, untranslated and labelled as such. No
// AI and no online description service. The integrations Stacki can switch on in astro.config are listed with the
// name their docs import them by and the packages `astro add` brings with them.
export const GLOSSARY_IDS = [
  'astro',
  'alpinejs',
  'astroCheck',
  'cloudflare',
  'db',
  'eslint',
  'markdoc',
  'mdx',
  'netlify',
  'node',
  'partytown',
  'preact',
  'prettier',
  'prettierAstro',
  'react',
  'rss',
  'sharp',
  'sitemap',
  'solid',
  'svelte',
  'tailwind',
  'tailwindVite',
  'typesNode',
  'typescript',
  'vercel',
  'vue',
] as const;
export type GlossaryId = (typeof GLOSSARY_IDS)[number];

/** "Runs your website" (`site`), "Helps build it" (`build`) or "Not recognized" (`unknown`). */
export type PackageGroup = 'site' | 'build' | 'unknown';

export interface GlossaryEntry {
  readonly id: GlossaryId;
  readonly group: PackageGroup;
}

const ENTRIES: Readonly<Record<string, GlossaryEntry>> = {
  astro: { id: 'astro', group: 'site' },
  alpinejs: { id: 'alpinejs', group: 'site' },
  '@astrojs/alpinejs': { id: 'alpinejs', group: 'site' },
  '@astrojs/check': { id: 'astroCheck', group: 'build' },
  '@astrojs/cloudflare': { id: 'cloudflare', group: 'site' },
  '@astrojs/db': { id: 'db', group: 'site' },
  eslint: { id: 'eslint', group: 'build' },
  '@astrojs/markdoc': { id: 'markdoc', group: 'site' },
  '@astrojs/mdx': { id: 'mdx', group: 'site' },
  '@astrojs/netlify': { id: 'netlify', group: 'site' },
  '@astrojs/node': { id: 'node', group: 'site' },
  '@astrojs/partytown': { id: 'partytown', group: 'site' },
  preact: { id: 'preact', group: 'site' },
  '@astrojs/preact': { id: 'preact', group: 'site' },
  prettier: { id: 'prettier', group: 'build' },
  'prettier-plugin-astro': { id: 'prettierAstro', group: 'build' },
  react: { id: 'react', group: 'site' },
  'react-dom': { id: 'react', group: 'site' },
  '@astrojs/react': { id: 'react', group: 'site' },
  '@astrojs/rss': { id: 'rss', group: 'site' },
  sharp: { id: 'sharp', group: 'site' },
  '@astrojs/sitemap': { id: 'sitemap', group: 'site' },
  'solid-js': { id: 'solid', group: 'site' },
  '@astrojs/solid-js': { id: 'solid', group: 'site' },
  svelte: { id: 'svelte', group: 'site' },
  '@astrojs/svelte': { id: 'svelte', group: 'site' },
  tailwindcss: { id: 'tailwind', group: 'site' },
  '@tailwindcss/vite': { id: 'tailwindVite', group: 'site' },
  '@types/node': { id: 'typesNode', group: 'build' },
  typescript: { id: 'typescript', group: 'build' },
  '@astrojs/vercel': { id: 'vercel', group: 'site' },
  vue: { id: 'vue', group: 'site' },
  '@astrojs/vue': { id: 'vue', group: 'site' },
};

export function glossaryOf(name: string): GlossaryEntry | undefined {
  return Object.hasOwn(ENTRIES, name) ? ENTRIES[name] : undefined;
}

/** An Astro integration Stacki can switch on: imported by `importName` and called with no options. */
export interface KnownIntegration {
  readonly name: string;
  readonly importName: string;
  /** Packages it needs beside it, as `astro add` installs them (React's own packages for @astrojs/react). */
  readonly extras: readonly string[];
  /** Whether astro.config must state the site's address first (the sitemap needs it). */
  readonly needsSite: boolean;
}

const INTEGRATIONS: readonly KnownIntegration[] = [
  { name: '@astrojs/alpinejs', importName: 'alpinejs', extras: ['alpinejs'], needsSite: false },
  { name: '@astrojs/markdoc', importName: 'markdoc', extras: [], needsSite: false },
  { name: '@astrojs/mdx', importName: 'mdx', extras: [], needsSite: false },
  { name: '@astrojs/partytown', importName: 'partytown', extras: [], needsSite: false },
  { name: '@astrojs/preact', importName: 'preact', extras: ['preact'], needsSite: false },
  { name: '@astrojs/react', importName: 'react', extras: ['react', 'react-dom'], needsSite: false },
  { name: '@astrojs/sitemap', importName: 'sitemap', extras: [], needsSite: true },
  { name: '@astrojs/solid-js', importName: 'solidJs', extras: ['solid-js'], needsSite: false },
  { name: '@astrojs/svelte', importName: 'svelte', extras: ['svelte'], needsSite: false },
  { name: '@astrojs/vue', importName: 'vue', extras: ['vue'], needsSite: false },
];

export function knownIntegration(name: string): KnownIntegration | undefined {
  return INTEGRATIONS.find((integration) => integration.name === name);
}

/** The integrations "Add a package" offers first, before anything is typed. */
export function knownIntegrations(): readonly KnownIntegration[] {
  return INTEGRATIONS;
}
