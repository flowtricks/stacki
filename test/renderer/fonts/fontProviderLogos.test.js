// Goal: every font provider, and the "custom provider" row, has a logo or icon in the provider lists, and every brand
// mark it names is one the app's vendored brand-logo set holds; the rows the registry lists are the rows the logo
// table covers. Method: the pure tables (src/features/fonts/providerLogos.tsx, the shared registry, the brand-logo
// table and paths) bundled as the app bundles them and compared.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const logos = loadRenderer('src/features/fonts/providerLogos.tsx');
const registry = loadRenderer('shared/properties/fonts/fontProviderRegistry.ts');
const brands = loadRenderer('src/ui/brandLogos/brandLogoTable.ts');
const paths = loadRenderer('src/ui/brandLogos/brandLogoPaths.ts');

test('every provider has a logo or a Central icon, and every brand mark is vendored', () => {
  const providers = [...registry.FONT_PROVIDERS].sort();
  assert.deepEqual(Object.keys(logos.PROVIDER_LOGOS).sort(), providers);
  for (const provider of providers) {
    const logo = logos.PROVIDER_LOGOS[provider];
    assert.ok(logo.kind === 'mark' || logo.kind === 'icon', provider);
    if (logo.kind === 'mark') {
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
});
