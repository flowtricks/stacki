// Goal: a version from before a site moved to Cloudflare adapter 15 can still be previewed, and no version loses its own
// settings file for it.
// Method: a project folder and a checkout folder in the system's temporary folder, with the adapter given by its
// package.json alone.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { lendCloudflareConfig } from '#dist/electron/project/cloudflare/olderVersion.js';

function site(context: TestContext, options: { readonly adapter: string; readonly today?: string; readonly version: Readonly<Record<string, string>> }) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-older-version-'));
  context.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const checkout = path.join(project, '.stacki', 'preview');
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  write(path.join(project, 'node_modules/@astrojs/cloudflare/package.json'), JSON.stringify({ name: '@astrojs/cloudflare', version: options.adapter }));
  if (options.today !== undefined) {
    write(path.join(project, 'cloudflare.config.ts'), options.today);
  }
  // As a checkout is: the version's own package.json, which still names the old adapter, and no packages.
  write(path.join(checkout, 'package.json'), JSON.stringify({ dependencies: { '@astrojs/cloudflare': '^14.4.0' } }));
  for (const [name, text] of Object.entries(options.version)) {
    write(path.join(checkout, name), text);
  }
  lendCloudflareConfig(project, checkout);
  const file = path.join(checkout, 'cloudflare.config.ts');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

const WRANGLER = { 'wrangler.jsonc': '{"name":"site"}' };

test('a version with only a Wrangler file is lent the settings of today', (context) => {
  assert.equal(site(context, { adapter: '15.0.1', today: 'today', version: WRANGLER }), 'today');
});

test('nothing is lent where it is not needed or not there', (context) => {
  assert.equal(site(context, { adapter: '15.0.1', today: 'today', version: { ...WRANGLER, 'cloudflare.config.ts': 'its own' } }), 'its own');
  assert.equal(site(context, { adapter: '14.4.11', today: 'today', version: WRANGLER }), undefined, 'Adapter 14 reads the Wrangler file');
  assert.equal(site(context, { adapter: '15.0.1', today: 'today', version: {} }), undefined, 'Adapter 15 starts without either file');
  assert.equal(site(context, { adapter: '15.0.1', version: WRANGLER }), undefined, 'The site itself has not moved');
});
