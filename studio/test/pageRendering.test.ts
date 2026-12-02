// Goal: Studio's project scan says how each page is built exactly as Desktop's does, and the HTTP payload parses.
// Method: scan temporary projects (no config; an adapter with a server page, a dynamic page and a page set in code;
// a computed output), read the payload back through parseProject, and check each page's rendering, the
// `staticPaths` field of the dynamic page only, and the project's output and adapter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { scanProject } from '../src/features/project/projectServer';
import { parseProject } from '../src/features/project/projectClient';

async function site(files: Readonly<Record<string, string>>) {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-page-rendering-'));
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), text);
  }
  return root;
}

test('Studio scans each page’s rendering and the project’s adapter', async () => {
  const root = await site({
    'astro.config.mjs': "import node from '@astrojs/node';\nexport default { adapter: node({ mode: 'standalone' }) };\n",
    'src/pages/index.astro': '<h1>Home</h1>\n',
    'src/pages/live.astro': '---\nexport const prerender = false;\n---\n<h1>Live</h1>\n',
    'src/pages/code.astro': '---\nexport const prerender = import.meta.env.PROD;\n---\n<p/>\n',
    'src/pages/blog/[slug].astro': '---\nexport function getStaticPaths() { return []; }\n---\n<p/>\n',
  });
  try {
    const project = parseProject(await scanProject(root));
    assert.deepEqual(project.rendering, { output: 'static', adapter: 'present' });
    const byPath = new Map(project.pageMetadata?.map((page) => [page.path, page]));
    assert.equal(byPath.get('src/pages/index.astro')?.rendering, 'static');
    assert.equal(byPath.get('src/pages/live.astro')?.rendering, 'server');
    assert.equal(byPath.get('src/pages/code.astro')?.rendering, 'unknown');
    assert.equal(byPath.get('src/pages/blog/[slug].astro')?.staticPaths, true);
    assert.equal(byPath.get('src/pages/index.astro')?.staticPaths, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Studio reads Astro’s defaults with no config, and a computed output as unknown', async () => {
  const plain = await site({ 'src/pages/index.astro': '<h1>Home</h1>\n' });
  const computed = await site({ 'astro.config.mjs': 'export default { output: process.env.OUTPUT };\n', 'src/pages/index.astro': '<h1>Home</h1>\n' });
  try {
    const first = parseProject(await scanProject(plain));
    assert.deepEqual(first.rendering, { output: 'static', adapter: 'none' });
    const second = parseProject(await scanProject(computed));
    assert.deepEqual(second.rendering, { output: 'code', adapter: 'none' });
    assert.equal(second.pageMetadata?.[0]?.rendering, 'unknown');
  } finally {
    await rm(plain, { recursive: true, force: true });
    await rm(computed, { recursive: true, force: true });
  }
});
