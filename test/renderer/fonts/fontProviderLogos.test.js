// Goal: every font provider, and the "custom provider" row, has a logo or icon in the provider lists; every brand mark
// it names is one the app's vendored brand-logo set holds, or a provider's own mark vendored in
// resources/fontProviderLogos/ and drawn byte for byte from its file, plain and safe; Adobe Fonts wears no Adobe logo
// (its terms forbid it). Method: the pure tables (src/features/fonts/fontProviderLogos.tsx, the shared registry, the
// brand-logo table and paths) bundled as the app bundles them and compared; the vendored files and the drawing's
// source read from disk.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const logos = loadRenderer('src/features/fonts/fontProviderLogos.tsx');
const registry = loadRenderer('shared/properties/fonts/fontProviderRegistry.ts');
const brands = loadRenderer('src/ui/brandLogos/brandLogoTable.ts');
const paths = loadRenderer('src/ui/brandLogos/brandLogoPaths.ts');
const fs = require('node:fs');
const { repoPath } = require('../../helpers/sources.js');

test('every provider has a logo or a Central icon, and every brand mark is vendored', () => {
  const providers = [...registry.FONT_PROVIDERS].sort();
  assert.deepEqual(Object.keys(logos.PROVIDER_LOGOS).sort(), providers);
  for (const provider of providers) {
    const logo = logos.PROVIDER_LOGOS[provider];
    assert.ok(['mark', 'own', 'icon'].includes(logo.kind), provider);
    if (logo.kind === 'own') {
      assert.ok(['googlefonts', 'fontsource', 'fontshare'].includes(logo.mark), provider);
    } else if (logo.kind === 'mark') {
      assert.ok(logo.slug in brands.BRAND_LOGOS, `${provider}: ${logo.slug} is in the brand table`);
      assert.ok(paths.BRAND_LOGO_PATHS[logo.slug].length > 0, `${provider}: ${logo.slug} has a path`);
    } else {
      assert.ok(['font', 'box', 'folder', 'plug'].includes(logo.icon), provider);
    }
  }
  // The non-brand rows wear Central icons, never a mark.
  assert.equal(logos.PROVIDER_LOGOS.npm.kind, 'icon');
  assert.equal(logos.PROVIDER_LOGOS.local.kind, 'icon');
  assert.equal(logos.PROVIDER_LOGOS.other.kind, 'icon');
  assert.deepEqual(logos.PROVIDER_LOGOS.adobe, { kind: 'icon', icon: 'font' });
});

test('the providers own marks are small safe files, drawn byte for byte', () => {
  const folder = repoPath('resources/fontProviderLogos');
  const source = fs.readFileSync(repoPath('src/features/fonts/fontProviderMarks.tsx'), 'utf8');
  const files = fs.readdirSync(folder).filter((name) => name.endsWith('.svg'));
  assert.deepEqual(files.sort(), ['fontshare.svg', 'fontsource.svg', 'googlefonts.svg']);
  assert.ok(fs.existsSync(`${folder}/NOTICE.md`));
  let bytes = 0;
  for (const name of files) {
    const text = fs.readFileSync(`${folder}/${name}`, 'utf8');
    bytes += Buffer.byteLength(text);
    for (const banned of ['<script', 'foreignobject', 'href', '<style', 'url(', 'javascript:', '<!']) {
      assert.ok(!text.toLowerCase().includes(banned), `${name}: no ${banned}`);
    }
    assert.doesNotMatch(text, /\son[a-z]+=/i, `${name}: no handler`);
    for (const [, shape] of text.matchAll(/ d="([^"]+)"/g)) {
      assert.ok(source.includes(`d="${shape}"`), `${name}: ${shape.slice(0, 20)} is drawn as in its file`);
    }
  }
  assert.ok(bytes < 2048, `${bytes} bytes`);
});
