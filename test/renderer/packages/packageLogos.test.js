// Goal: the Packages screen maps package names to the app's one brand-logo set (src/ui/brandLogos/) and keeps no marks,
// files or tile of its own: exact names, scopes and prefixes map as written to marks that exist in that set, and
// anything else falls back to Central's font or box icon; the screen draws through BrandLogo, so the one dark tile and
// colour rule (src/ui/logoTile.ts, checked in test/renderer/ui/brandLogos.test.js) hold here too.
// Method: the pure name table (src/features/packages/packageLogoTable.ts) bundled as the app bundles it, and the
// screen's sources read as text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const loadRenderer = require('../../helpers/rendererModule.js');
const { repoPath } = require('../../helpers/sources.js');

const table = loadRenderer('src/features/packages/packageLogoTable.ts');
const brands = loadRenderer('src/ui/brandLogos/brandLogoTable.ts');
const slugs = Object.keys(brands.BRAND_LOGOS);

test('the screen keeps no marks or tile of its own: it draws through the one BrandLogo', () => {
  assert.equal(fs.existsSync(repoPath('resources/packageLogos')), false, 'no second folder of marks');
  assert.equal(fs.existsSync(repoPath('src/features/packages/packageLogoPaths.ts')), false, 'no second copy of path data');
  assert.equal('PACKAGE_LOGOS' in table, false, 'the brand table lives in src/ui/brandLogos/');
  const component = fs.readFileSync(repoPath('src/features/packages/PackageLogo.tsx'), 'utf8');
  assert.match(component, /<BrandLogo look=/);
  const css = fs.readFileSync(repoPath('src/features/packages/packages.css'), 'utf8');
  assert.doesNotMatch(css, /packages-logo/, 'the tile is brandLogo.css, not a copy');
});

test('Lenis is mapped for its names', () => {
  const of = table.packageLogoOf;
  for (const name of ['lenis', '@studio-freight/lenis', '@studio-freight/react-lenis', '@darkroom.engineering/lenis']) {
    assert.deepEqual(of(name), { kind: 'mark', slug: 'lenis' }, name);
  }
  assert.deepEqual(of('lenis/react'), { kind: 'mark', slug: 'lenis' }, 'a subpath of lenis');
  assert.deepEqual(of('lenis-like'), { kind: 'box' });
});

test('the name table has no duplicate names or prefixes and points only at marks that exist', () => {
  const names = Object.keys(table.LOGO_NAMES);
  assert.equal(new Set(names).size, names.length);
  const prefixes = table.LOGO_PREFIXES.map(([prefix]) => prefix);
  assert.equal(new Set(prefixes).size, prefixes.length);
  for (const slug of [...Object.values(table.LOGO_NAMES), ...table.LOGO_PREFIXES.map(([, each]) => each)]) {
    assert.ok(slugs.includes(slug), slug);
  }
  for (const prefix of prefixes) {
    assert.ok(
      !names.some((name) => name.startsWith(prefix) && table.LOGO_NAMES[name] === table.LOGO_PREFIXES.find(([each]) => each === prefix)[1]),
      `${prefix}: no exact name repeats it`,
    );
  }
});

test('names map exactly, scopes by prefix, fonts to the font icon, and anything else to the box', () => {
  const of = table.packageLogoOf;
  assert.deepEqual(of('astro'), { kind: 'mark', slug: 'astro' });
  assert.deepEqual(of('@astrojs/mdx'), { kind: 'mark', slug: 'astro' });
  assert.deepEqual(of('@astrojs/react'), { kind: 'mark', slug: 'astro' });
  assert.deepEqual(of('@tailwindcss/vite'), { kind: 'mark', slug: 'tailwindcss' });
  assert.deepEqual(of('react-dom'), { kind: 'mark', slug: 'react' });
  assert.deepEqual(of('framer-motion'), { kind: 'mark', slug: 'framer' });
  assert.deepEqual(of('@fontsource/inter'), { kind: 'font' });
  assert.deepEqual(of('@fontsource-variable/inter'), { kind: 'font' });
  assert.deepEqual(of('tiny-lib'), { kind: 'box' });
  assert.deepEqual(of('motion'), { kind: 'box' }, 'no mark: the box');
  assert.deepEqual(of('astro-icon'), { kind: 'box' }, 'a name that only starts like a mapped one is not it');
  assert.deepEqual(of('reactx'), { kind: 'box' });
  assert.deepEqual(of('constructor'), { kind: 'box' }, 'an inherited object key is not a name');
  assert.deepEqual(of('__proto__'), { kind: 'box' });
  assert.throws(() => of(''), /a package has a name/);
});

test('the tools a site and its formatter use map to their marks: Vite+, Vite, Astro, TypeScript, Prettier, Biome, ESLint, Tailwind', () => {
  const of = table.packageLogoOf;
  const expected = {
    'vite-plus': 'vite',
    vite: 'vite',
    '@voidzero-dev/vite-plus-core': 'vite',
    astro: 'astro',
    '@astrojs/check': 'astro',
    '@astrojs/sitemap': 'astro',
    typescript: 'typescript',
    prettier: 'prettier',
    '@biomejs/biome': 'biome',
    '@biomejs/cli-darwin-arm64': 'biome',
    eslint: 'eslint',
    '@eslint/js': 'eslint',
    'typescript-eslint': 'eslint',
    tailwindcss: 'tailwindcss',
    '@tailwindcss/vite': 'tailwindcss',
  };
  for (const [name, slug] of Object.entries(expected)) {
    assert.deepEqual(of(name), { kind: 'mark', slug }, name);
  }
  assert.deepEqual(of('vite-plus-something-else'), { kind: 'box' }, 'only the exact name, never a lookalike');
});
