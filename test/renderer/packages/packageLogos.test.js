// Goal: the package logos are a small, safe, explicit set. Every mark the table names is a vendored file that is one
// plain SVG (one <title>, one <path>, a 24 x 24 viewBox, its brand colour as fill) with no script, handler,
// foreignObject, style or external reference; the table has no duplicates and stays under its bound; the files stay
// under 150 KB together and carry their licence, disclaimer and provenance note; each mark reads at 3:1 or better
// on the one dark tile (src/ui/logoTile.ts); exact names, scopes and prefixes map as written, and anything else falls back to Central's font or
// box icon. Method: the pure table (src/features/packages/packageLogoTable.ts) bundled as the app bundles it, the
// files read from disk, and the URL module read as text, so a mark without an import is caught too.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadRenderer = require('../../helpers/rendererModule.js');
const { repoPath } = require('../../helpers/sources.js');

const table = loadRenderer('src/features/packages/packageLogoTable.ts');
const paths = loadRenderer('src/features/packages/packageLogoPaths.ts');
const LOGOS = repoPath('resources/packageLogos');
const slugs = Object.keys(table.PACKAGE_LOGOS);

test('the table is bounded, and every mark is a vendored file the app draws byte for byte', () => {
  assert.ok(slugs.length > 0);
  assert.ok(slugs.length <= table.PACKAGE_LOGOS_MAX, `${slugs.length} marks`);
  const files = fs.readdirSync(LOGOS).filter((name) => name.endsWith('.svg'));
  assert.deepEqual(files.map((name) => name.slice(0, -4)).sort(), [...slugs].sort(), 'one file per mark, no stray files');
  assert.deepEqual(Object.keys(paths.PACKAGE_LOGO_PATHS).sort(), [...slugs].sort());
  for (const slug of slugs) {
    const file = fs.readFileSync(path.join(LOGOS, `${slug}.svg`), 'utf8');
    assert.ok(file.includes(`<path d="${paths.PACKAGE_LOGO_PATHS[slug]}"`), `${slug}: the drawn path is the file's`);
  }
  for (const note of ['LICENSE.md', 'DISCLAIMER.md', 'NOTICE.md']) {
    assert.ok(fs.existsSync(path.join(LOGOS, note)), note);
  }
  const bytes = files.reduce((total, name) => total + fs.statSync(path.join(LOGOS, name)).size, 0);
  assert.ok(bytes < 150 * 1024, `${bytes} bytes`);
});

test('every file is a plain, safe SVG in its brand colour', () => {
  const shape =
    /^<svg fill="#([0-9A-F]{6})" role="img" viewBox="0 0 24 24" xmlns="http:\/\/www\.w3\.org\/2000\/svg"><title>([^<]{1,80})<\/title><path d="([-0-9.,a-zA-Z ]+)"\/><\/svg>\n$/;
  for (const slug of slugs) {
    const text = fs.readFileSync(path.join(LOGOS, `${slug}.svg`), 'utf8');
    for (const banned of ['<script', 'foreignObject', 'href', 'on', '<style', 'url(', 'javascript:', '<!']) {
      if (banned === 'on') {
        assert.doesNotMatch(text, /\son[a-z]+=/i, `${slug}: no handler`);
      } else {
        assert.ok(!text.toLowerCase().includes(banned.toLowerCase()), `${slug}: no ${banned}`);
      }
    }
    const box = table.LOGO_BOXES[slug];
    if (box === undefined) {
      const match = shape.exec(text);
      assert.ok(match, `${slug} is one title and one path`);
      assert.equal(match[1], table.PACKAGE_LOGOS[slug].hex, `${slug}: the fill is the table's brand colour`);
      assert.equal(match[2], table.PACKAGE_LOGOS[slug].title, `${slug}: the title is the table's`);
    } else {
      // An owner-supplied file, as supplied: its own box, one path, its brand colour as that path's fill.
      const supplied = new RegExp(
        `^<svg width="${box}" height="${box}" viewBox="0 0 ${box} ${box}" fill="none" xmlns="http://www\\.w3\\.org/2000/svg">\n<path d="[-0-9.,a-zA-Z ]+" fill="#${table.PACKAGE_LOGOS[slug].hex}"/>\n</svg>\n?$`,
      );
      assert.match(text, supplied, `${slug}: one path in its own box`);
    }
  }
});

test('Lenis is the owner-supplied mark, mapped for its names, on the dark tile like the others', () => {
  const of = table.packageLogoOf;
  for (const name of ['lenis', '@studio-freight/lenis', '@studio-freight/react-lenis', '@darkroom.engineering/lenis']) {
    assert.deepEqual(of(name), { kind: 'mark', slug: 'lenis' }, name);
  }
  assert.deepEqual(of('lenis/react'), { kind: 'mark', slug: 'lenis' }, 'a subpath of lenis');
  assert.deepEqual(of('lenis-like'), { kind: 'box' });
  assert.equal(table.LOGO_BOXES.lenis, 38);
  assert.match(fs.readFileSync(path.join(LOGOS, 'NOTICE.md'), 'utf8'), /supplied by the owner for Lenis/);
});

const tile = loadRenderer('src/ui/logoTile.ts');

test('the one tile rule: every mark sits on the one dark tile and reads at 3:1, a too-dark brand colour turns light', () => {
  const css = fs.readFileSync(repoPath('src/features/packages/packages.css'), 'utf8');
  assert.match(css, new RegExp(`background: #${tile.LOGO_TILE_HEX.toLowerCase()};`), "packages.css draws the rule's tile");
  assert.ok(!/data-tile/.test(css), 'no light tile exists any more');
  assert.ok(tile.luminanceOf(tile.LOGO_TILE_HEX) < tile.luminanceOf('2C2C2E'), "the tile is no lighter than the app's raised surface");
  const turned = [];
  for (const slug of slugs) {
    const { hex } = table.PACKAGE_LOGOS[slug];
    const fill = tile.logoFillOf(hex);
    const ratio = tile.contrastOf(fill, tile.LOGO_TILE_HEX);
    assert.ok(ratio >= 3, `${slug}: ${ratio.toFixed(2)}`);
    if (fill !== hex.toUpperCase()) {
      turned.push(slug);
    }
  }
  for (const black of ['vercel', 'threedotjs', 'bun']) {
    assert.equal(tile.logoFillOf(table.PACKAGE_LOGOS[black].hex), tile.LOGO_LIGHT_NEUTRAL_HEX, `${black}: a black mark is drawn light, never on a white tile`);
  }
  const eslint = tile.logoFillOf(table.PACKAGE_LOGOS.eslint.hex);
  assert.ok(turned.includes('eslint') && eslint !== tile.LOGO_LIGHT_NEUTRAL_HEX, `a dark purple is lightened, still purple: ${eslint}`);
  assert.equal(tile.logoFillOf('3178C6'), '3178C6', 'TypeScript keeps its blue on the dark tile');
  assert.throws(() => tile.luminanceOf('fff'), /six hex digits/);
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

test('the image address holds only the path and the brand colour', () => {
  const { logoUrl } = loadRenderer('src/features/packages/PackageLogo.tsx');
  for (const slug of slugs) {
    const url = logoUrl(slug);
    assert.ok(url.startsWith('data:image/svg+xml,'), slug);
    const svg = decodeURIComponent(url.slice('data:image/svg+xml,'.length));
    assert.equal(
      svg,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${table.LOGO_BOXES[slug] ?? 24} ${table.LOGO_BOXES[slug] ?? 24}" fill="#${tile.logoFillOf(table.PACKAGE_LOGOS[slug].hex)}"><path d="${paths.PACKAGE_LOGO_PATHS[slug]}"/></svg>`,
    );
    assert.equal(logoUrl(slug), url, 'made once and kept');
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
