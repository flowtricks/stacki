// Goal: the app has one brand-logo system, a small, safe, explicit set. Every mark the table names is a vendored file
// in the one folder (resources/brandLogos/; the old resources/packageLogos/ is gone) that is one plain SVG (one
// <title>, one <path>, a 24 x 24 viewBox, its brand colour as fill), or the owner-supplied Lenis file (one path in its
// own box), with no script, handler, foreignObject, style or external reference; the path the app draws is the file's
// byte for byte; the files stay under 128 KB together and carry their licence, disclaimer and provenance note. Every
// mark sits on the one dark tile (src/ui/logoTile.ts, drawn by brandLogo.css, no light tile) and is drawn in the colour
// logoFillOf picks, which reads at 3:1 or better; the image address holds only the path and that colour. Each listed
// crawler maps exactly once, to a mark that exists or to a fallback icon the editor draws, and an unknown crawler falls
// back to the robot.
// Method: the pure tables (src/ui/brandLogos/brandLogoTable.ts, brandLogoPaths.ts, src/ui/logoTile.ts,
// src/features/robots/crawlerLogos.ts) bundled as the app bundles them, the vendored files read from disk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadRenderer = require('../../helpers/rendererModule.js');
const { repoPath } = require('../../helpers/sources.js');

const table = loadRenderer('src/ui/brandLogos/brandLogoTable.ts');
const paths = loadRenderer('src/ui/brandLogos/brandLogoPaths.ts');
const crawlers = loadRenderer('src/features/robots/crawlerLogos.ts');
const listed = loadRenderer('shared/properties/seo/robots/robotsCrawlers.ts');
const tile = loadRenderer('src/ui/logoTile.ts');
const LOGOS = repoPath('resources/brandLogos');
const slugs = Object.keys(table.BRAND_LOGOS);

test('the table is bounded, and every mark is a vendored file the app draws byte for byte', () => {
  assert.ok(slugs.length > 0);
  assert.ok(slugs.length <= table.BRAND_LOGOS_MAX, `${slugs.length} marks`);
  const files = fs.readdirSync(LOGOS).filter((name) => name.endsWith('.svg'));
  assert.deepEqual(files.map((name) => name.slice(0, -4)).sort(), [...slugs].sort(), 'one file per mark, no stray files');
  assert.deepEqual(Object.keys(paths.BRAND_LOGO_PATHS).sort(), [...slugs].sort());
  for (const slug of slugs) {
    const file = fs.readFileSync(path.join(LOGOS, `${slug}.svg`), 'utf8');
    assert.ok(file.includes(`<path d="${paths.BRAND_LOGO_PATHS[slug]}"`), `${slug}: the drawn path is the file's`);
  }
  for (const note of ['LICENSE.md', 'DISCLAIMER.md', 'NOTICE.md']) {
    assert.ok(fs.existsSync(path.join(LOGOS, note)), note);
  }
  const bytes = files.reduce((total, name) => total + fs.statSync(path.join(LOGOS, name)).size, 0);
  assert.ok(bytes < 128 * 1024, `${bytes} bytes`);
  assert.equal(fs.existsSync(repoPath('resources/packageLogos')), false, 'one folder: the package set moved here');
});

test('every file is a plain, safe SVG in its brand colour', () => {
  const shape =
    /^<svg fill="#([0-9A-F]{6})" role="img" viewBox="0 0 24 24" xmlns="http:\/\/www\.w3\.org\/2000\/svg"><title>([^<]{1,80})<\/title><path d="([-0-9.,a-zA-Z ]+)"\/><\/svg>\n$/;
  for (const slug of slugs) {
    const text = fs.readFileSync(path.join(LOGOS, `${slug}.svg`), 'utf8');
    for (const banned of ['<script', 'foreignobject', 'href', '<style', 'url(', 'javascript:', '<!']) {
      assert.ok(!text.toLowerCase().includes(banned), `${slug}: no ${banned}`);
    }
    assert.doesNotMatch(text, /\son[a-z]+=/i, `${slug}: no handler`);
    const box = table.BRAND_LOGO_BOXES[slug];
    if (box === undefined) {
      const match = shape.exec(text);
      assert.ok(match, `${slug} is one title and one path`);
      assert.equal(match[1], table.BRAND_LOGOS[slug].hex, `${slug}: the fill is the table's brand colour`);
      assert.equal(match[2], table.BRAND_LOGOS[slug].title, `${slug}: the title is the table's`);
    } else {
      // An owner-supplied file, as supplied: its own box, one path, its brand colour as that path's fill.
      const supplied = new RegExp(
        `^<svg width="${box}" height="${box}" viewBox="0 0 ${box} ${box}" fill="none" xmlns="http://www\\.w3\\.org/2000/svg">\n<path d="[-0-9.,a-zA-Z ]+" fill="#${table.BRAND_LOGOS[slug].hex}"/>\n</svg>\n?$`,
      );
      assert.match(text, supplied, `${slug}: one path in its own box`);
    }
  }
});

test('Lenis is the one owner-supplied mark, in its own 38 box, recorded in the notice', () => {
  assert.deepEqual(Object.keys(table.BRAND_LOGO_BOXES), ['lenis']);
  assert.equal(table.BRAND_LOGO_BOXES.lenis, 38);
  assert.equal(table.BRAND_LOGO_BOX_DEFAULT, 24);
  assert.match(fs.readFileSync(path.join(LOGOS, 'NOTICE.md'), 'utf8'), /supplied by the owner for Lenis/);
});

test('the one tile rule: every mark sits on the one dark tile and reads at 3:1, a too-dark brand colour turns light', () => {
  const css = fs.readFileSync(repoPath('src/ui/brandLogos/brandLogo.css'), 'utf8');
  assert.match(css, new RegExp(`\\.brand-logo \\{[^}]*background: #${tile.LOGO_TILE_HEX.toLowerCase()};`), "brandLogo.css draws the rule's tile");
  assert.doesNotMatch(css, /data-tile/, 'no light tile, no per-mark tile');
  assert.ok(tile.luminanceOf(tile.LOGO_TILE_HEX) < tile.luminanceOf('2C2C2E'), "the tile is no lighter than the app's raised surface");
  const iconGrey = /color: #([0-9a-f]{6});/.exec(css);
  assert.ok(iconGrey, 'a fallback icon has a fixed colour, the same in both themes');
  assert.ok(tile.contrastOf(iconGrey[1], tile.LOGO_TILE_HEX) >= tile.LOGO_CONTRAST_MIN, 'a fallback icon reads on the tile');
  const turned = [];
  for (const slug of slugs) {
    const { hex } = table.BRAND_LOGOS[slug];
    const fill = tile.logoFillOf(hex);
    const ratio = tile.contrastOf(fill, tile.LOGO_TILE_HEX);
    assert.ok(ratio >= tile.LOGO_CONTRAST_MIN, `${slug}: ${ratio.toFixed(2)}`);
    if (fill !== hex.toUpperCase()) {
      turned.push(slug);
    }
  }
  for (const black of ['vercel', 'threedotjs', 'bun', 'apple', 'anthropic']) {
    assert.equal(tile.logoFillOf(table.BRAND_LOGOS[black].hex), tile.LOGO_LIGHT_NEUTRAL_HEX, `${black}: a black mark is drawn light, never on a white tile`);
  }
  const eslint = tile.logoFillOf(table.BRAND_LOGOS.eslint.hex);
  assert.ok(turned.includes('eslint'), 'a dark purple is lightened');
  assert.notEqual(eslint, tile.LOGO_LIGHT_NEUTRAL_HEX, `ESLint stays purple: ${eslint}`);
  assert.equal(tile.logoFillOf('3178C6'), '3178C6', 'TypeScript keeps its blue on the dark tile');
  assert.throws(() => tile.luminanceOf('fff'), /six hex digits/);
});

test('the image address holds only the path, its box and the colour the tile rule picks, made once', () => {
  const { brandLogoUrl } = loadRenderer('src/ui/brandLogos/BrandLogo.tsx');
  for (const slug of slugs) {
    const url = brandLogoUrl(slug);
    const box = table.BRAND_LOGO_BOXES[slug] ?? 24;
    assert.ok(url.startsWith('data:image/svg+xml,'), slug);
    assert.equal(
      decodeURIComponent(url.slice('data:image/svg+xml,'.length)),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" fill="#${tile.logoFillOf(table.BRAND_LOGOS[slug].hex)}"><path d="${paths.BRAND_LOGO_PATHS[slug]}"/></svg>`,
    );
    assert.equal(brandLogoUrl(slug), url);
  }
});

test('every listed crawler maps once, to a mark that exists or a fallback icon', () => {
  const agents = listed.CRAWLERS.map((crawler) => crawler.agent);
  assert.equal(new Set(agents.map((agent) => agent.toLowerCase())).size, agents.length, 'no crawler is listed twice');
  assert.deepEqual(Object.keys(crawlers.CRAWLER_LOOKS).sort(), [...agents].sort(), 'one look per listed crawler, no strays');
  for (const agent of agents) {
    const look = crawlers.crawlerLook(agent);
    if (look.kind === 'mark') {
      assert.ok(table.isBrandSlug(look.slug), `${agent}: ${look.slug} is vendored`);
    } else {
      assert.ok(crawlers.CRAWLER_FALLBACK_ICONS.includes(look.icon), `${agent}: ${look.icon} is a fallback the editor draws`);
    }
    assert.deepEqual(crawlers.crawlerLook(agent.toUpperCase()), look, `${agent}: matched without regard to case`);
  }
  // The marks simple-icons 16.37.0 does not have fall back, as NOTICE.md lists.
  assert.deepEqual(crawlers.crawlerLook('Bingbot'), { kind: 'icon', icon: 'search' });
  assert.deepEqual(crawlers.crawlerLook('GPTBot'), { kind: 'icon', icon: 'robot' });
  assert.deepEqual(crawlers.crawlerLook('CCBot'), { kind: 'icon', icon: 'globe' });
  assert.deepEqual(crawlers.crawlerLook('SomeNewBot'), { kind: 'icon', icon: 'robot' });
  assert.deepEqual(crawlers.crawlerLook('constructor'), { kind: 'icon', icon: 'robot' }, 'an inherited key is not a crawler');
  assert.throws(() => crawlers.crawlerLook(''), /crawlerLook: a crawler has a name/);
  assert.equal(table.isBrandSlug('toString'), false, 'an inherited key is not a mark');
});
