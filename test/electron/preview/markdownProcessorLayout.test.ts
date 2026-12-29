// Goal: the preview outlines the blocks of a Markdown page whichever package manager installed the project. The markers
// are a plugin of Astro 7's own Markdown processor, a dependency of Astro's that pnpm and Bun's isolated linker leave
// out of reach from the project; the preview then ran without it, and no block of a Markdown page could be selected.
// Method: Astro stand-ins laid out as Bun's isolated linker does (test/helpers/isolatedInstall.ts); the app writes its
// real generated config into the project, which is imported and asked which Markdown processor it hands Astro. An
// Astro with no such processor (before 7) still gets a config, without one.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { DevServers } from '#dist/electron/handlers/devServers.js';
import { toRecord } from '#dist/shared/core/record.js';
import { writeIsolatedInstall, type IsolatedPackage } from '../../helpers/isolatedInstall.ts';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';

const PROCESSOR = '@astrojs/markdown-satteri';

async function previewMarkdown(context: TestContext, packages: Readonly<Record<string, IsolatedPackage>>): Promise<Readonly<Record<string, unknown>>> {
  const root = longTemporaryFolder('stacki-markdown-layout-');
  context.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"site","private":true,"type":"module"}');
  writeIsolatedInstall(root, packages, ['astro']);
  const config = new DevServers({ send: () => {} }, () => ({})).writeMarkerConfig(root);
  assert.ok(config !== undefined, 'the preview has its generated config');
  const loaded: unknown = await import(pathToFileURL(config).href);
  const markdown = toRecord(toRecord(toRecord(loaded)?.['default'])?.['markdown']);
  assert.ok(markdown !== undefined, 'the config has Markdown settings');
  return markdown;
}

test('Astro’s own Markdown processor is found through Astro', async (context) => {
  const markdown = await previewMarkdown(context, {
    astro: { needs: [PROCESSOR] },
    [PROCESSOR]: {
      manifest: { exports: { '.': './index.js' } },
      files: { 'index.js': 'export const satteri = (options) => ({ plugins: options.mdastPlugins.length });\n' },
    },
  });
  assert.deepEqual(markdown['processor'], { plugins: 1 });
});

test('an Astro without that processor is previewed without it', async (context) => {
  assert.equal('processor' in (await previewMarkdown(context, { astro: {} })), false);
});
