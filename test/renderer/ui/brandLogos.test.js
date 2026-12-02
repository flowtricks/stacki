// Goal: the brand marks are a small, safe, explicit set, and every crawler the robots.txt editor lists has a mark or a
// Central fallback. Every mark the table names is a vendored file that is one plain SVG (one <title>, one <path>, a
// 24 x 24 viewBox, its brand colour as fill) with no script, handler, foreignObject, style or external reference; the
// path the app draws is the file's byte for byte; the files stay under 16 KB together and carry their licence,
// disclaimer and provenance note; each mark reads at 3:1 or better on its tile; the image address holds only the path
// and the colour. Each listed crawler maps exactly once, to a mark that exists or to a fallback icon the editor draws,
// and an unknown crawler falls back to the robot.
// Method: the pure tables (src/ui/brandLogos/brandLogoTable.ts, brandLogoPaths.ts, src/features/robots/crawlerLogos.ts)
// bundled as the app bundles them, the vendored files read from disk.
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
    assert.ok(file.includes(`<path d="${paths.BRAND_LOGO_PATHS[slug]}"/>`), `${slug}: the drawn path is the file's`);
  }
  for (const note of ['LICENSE.md', 'DISCLAIMER.md', 'NOTICE.md']) {
    assert.ok(fs.existsSync(path.join(LOGOS, note)), note);
  }
  const bytes = files.reduce((total, name) => total + fs.statSync(path.join(LOGOS, name)).size, 0);
  assert.ok(bytes < 16 * 1024, `${bytes} bytes`);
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
    const match = shape.exec(text);
    assert.ok(match, `${slug} is one title and one path`);
    assert.equal(match[1], table.BRAND_LOGOS[slug].hex, `${slug}: the fill is the table's brand colour`);
    assert.equal(match[2], table.BRAND_LOGOS[slug].title, `${slug}: the title is the table's`);
  }
});

const luminance = (hex) => {
  const [red, green, blue] = [0, 2, 4]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (one, two) => (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);

test('each mark reads at 3:1 or better on its tile (brandLogo.css: light #f4f4f5, dark #1f1f23)', () => {
  const tiles = { light: luminance('F4F4F5'), dark: luminance('1F1F23') };
  const css = fs.readFileSync(repoPath('src/ui/brandLogos/brandLogo.css'), 'utf8');
  assert.match(css, /\[data-tile='light'\] \{\n {2}background: #f4f4f5;/);
  assert.match(css, /\[data-tile='dark'\] \{\n {2}background: #1f1f23;/);
  for (const slug of slugs) {
    const { hex, tile } = table.BRAND_LOGOS[slug];
    const ratio = contrast(luminance(hex), tiles[tile]);
    assert.ok(ratio >= 3, `${slug} on its ${tile} tile: ${ratio.toFixed(2)}`);
  }
});

test('the image address holds only the path and the brand colour, made once', () => {
  const { brandLogoUrl } = loadRenderer('src/ui/brandLogos/BrandLogo.tsx');
  for (const slug of slugs) {
    const url = brandLogoUrl(slug);
    assert.ok(url.startsWith('data:image/svg+xml,'), slug);
    assert.equal(
      decodeURIComponent(url.slice('data:image/svg+xml,'.length)),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${table.BRAND_LOGOS[slug].hex}"><path d="${paths.BRAND_LOGO_PATHS[slug]}"/></svg>`,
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
