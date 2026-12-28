// Goal: project:scan lists the project's own endpoints (API routes such as `src/pages/api/contact.ts` and
// `src/pages/robots.txt.ts`) beside its pages, so the Pages panel can show them and open each in the code
// editor, and a folder that holds only endpoints is no longer an empty folder.
//
// Methodology: a temporary project shaped like the report (pages, an `api` folder holding only an endpoint, a
// root `robots.txt.ts`, plus files Astro skips); the real main-process handler runs through the windowless
// harness, and its payload passes the contract parser before anything is checked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';
import { mainHarness } from '../../helpers/mainHarness.ts';
import { parseScanResult } from '#dist/shared/properties/projectScan.js';

const FILES: Readonly<Record<string, string>> = {
  'package.json': '{"dependencies":{"astro":"*"}}',
  'src/pages/index.astro': '<h1>Home</h1>\n',
  'src/pages/contact.astro': '<h1>Contact</h1>\n',
  'src/pages/api/contact.ts': 'export const POST = () => new Response(null, { status: 204 });\n',
  'src/pages/api/_validate.ts': 'export const valid = true;\n',
  'src/pages/robots.txt.ts': 'export const GET = () => new Response("User-agent: *");\n',
};

function project(): string {
  const root = longTemporaryFolder('stacki-scan-endpoints-');
  for (const [relative, text] of Object.entries(FILES)) {
    const file = path.join(root, ...relative.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

test('project:scan lists endpoints apart from pages, each with its file and the address it serves', async (context) => {
  const root = project();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-scan-endpoints-data-'));
  const harness = mainHarness(userData);
  context.after(() => {
    harness.dispose();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  });
  const scan = parseScanResult(await harness.invoke('project:scan', root));
  assert.deepEqual(scan.pages.map((page) => page.name).sort(), ['contact.astro', 'index.astro'], 'an endpoint is never a page');
  const endpoints = [...(scan.endpoints ?? [])].sort((left, right) => left.name.localeCompare(right.name));
  assert.deepEqual(
    endpoints.map(({ name, file, route }) => ({ name, file, route })),
    [
      { name: 'api/contact.ts', file: 'src/pages/api/contact.ts', route: '/api/contact' },
      { name: 'robots.txt.ts', file: 'src/pages/robots.txt.ts', route: '/robots.txt' },
    ],
  );
  for (const endpoint of endpoints) {
    assert.equal(endpoint.path, path.join(root, ...endpoint.file.split('/')), `${endpoint.name}: path is the file on disk`);
  }
  assert.ok(scan.pageFolders.includes('api'), 'the api folder is still listed');
});
