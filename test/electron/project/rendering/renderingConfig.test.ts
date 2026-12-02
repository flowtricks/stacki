// Goal: astro.config's output and adapter are read without running it, and an adapter is added only where that can be
// done with certainty, changing nothing else.
// Methodology: config variants (none, defaults, server, hybrid, computed values, spreads, an adapter already set)
// read back; adapter edits checked byte for byte in both quote styles and layouts, and refused for every config the
// edit cannot confirm (spread, adapter present or computed, a taken name, a config built by a function).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADAPTER_PACKAGES } from '#dist/shared/properties/pageRendering.js';
import { addAdapter, readProjectRendering } from '#dist/electron/project/rendering/renderingConfig.js';

const config = (body: string, imports = '') => `import { defineConfig } from 'astro/config';\n${imports}\nexport default defineConfig({\n${body}\n});\n`;

for (const [name, text, expected] of [
  ['no config', undefined, { output: 'static', adapter: 'none' }],
  ['defaults', config("  site: 'https://example.com',"), { output: 'static', adapter: 'none' }],
  ['server', config("  output: 'server',"), { output: 'server', adapter: 'none' }],
  ['hybrid', config("  output: 'hybrid',"), { output: 'static', adapter: 'none' }],
  ['computed output', config('  output: process.env.OUTPUT,'), { output: 'code', adapter: 'none' }],
  ['adapter', config('  adapter: node(),', "import node from '@astrojs/node';"), { output: 'static', adapter: 'present' }],
  ['spread', config('  ...shared,'), { output: 'code', adapter: 'code' }],
  ['not a config object', 'export default makeConfig();\n', { output: 'code', adapter: 'code' }],
  ['syntax error', 'export default defineConfig({', { output: 'code', adapter: 'code' }],
] as const) {
  test(`read: ${name}`, () => {
    assert.deepEqual(readProjectRendering(text), expected);
  });
}

test('add: an adapter is imported and set, and nothing else changes', () => {
  const before = config("  site: 'https://example.com',");
  const after = addAdapter(before, ADAPTER_PACKAGES.netlify);
  assert.equal(
    after,
    "import { defineConfig } from 'astro/config';\nimport netlify from '@astrojs/netlify';\n\nexport default defineConfig({\n  adapter: netlify(),\n  site: 'https://example.com',\n});\n",
  );
  assert.deepEqual(readProjectRendering(after), { output: 'static', adapter: 'present' });
});

test('add: Node runs standalone, and double quotes are kept', () => {
  const before = 'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n';
  const after = addAdapter(before, ADAPTER_PACKAGES.node);
  assert.equal(
    after,
    'import { defineConfig } from "astro/config";\nimport node from "@astrojs/node";\nexport default defineConfig({\n  adapter: node({ mode: \'standalone\' }),\n});\n',
  );
});

test('add: an existing import of the package is reused', () => {
  const before = config("  site: 'https://example.com',", "import myNode from '@astrojs/node';");
  const after = addAdapter(before, ADAPTER_PACKAGES.node);
  assert.ok(after?.includes("adapter: myNode({ mode: 'standalone' }),"));
  assert.equal(after?.match(/@astrojs\/node/g)?.length, 1);
});

test('add: refused wherever it cannot be confirmed', () => {
  const refused = [
    config('  adapter: node(),', "import node from '@astrojs/node';"),
    config('  adapter: pickAdapter(),'),
    config('  ...shared,'),
    config("  site: 'https://example.com',", 'const netlify = 1;'),
    'export default makeConfig();\n',
    'export default defineConfig({',
  ];
  for (const text of refused) {
    assert.equal(addAdapter(text, ADAPTER_PACKAGES.netlify), undefined, text);
  }
});
