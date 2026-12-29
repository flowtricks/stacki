// Goal: the adapter installed in a site decides how it is set up and published, whatever its package.json allows.
// Method: temporary sites with only the files the question is about.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { adapterVersion, cloudflareWay, unmovedWranglerFile, untestedAdapter, wayOfAdapter } from '#dist/electron/project/cloudflare/siteVersion.js';

function site(context: TestContext, files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cloudflare-way-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

const ranges = (range: string) => ({ 'package.json': JSON.stringify({ dependencies: { '@astrojs/cloudflare': range } }) });
const installed = (version: string) => ({ 'node_modules/@astrojs/cloudflare/package.json': JSON.stringify({ name: '@astrojs/cloudflare', version }) });

test('15 and newer go the new way; older and none keep Wrangler', () => {
  for (const [version, way] of [
    ['12.6.0', 'wrangler'],
    ['14.4.11', 'wrangler'],
    ['15.0.0', 'cf'],
    ['16.2.0', 'cf'],
    [undefined, 'wrangler'],
    ['not a version', 'wrangler'],
  ] as const) {
    assert.equal(wayOfAdapter(version), way, String(version));
  }
});

test('the installed copy wins over package.json, which answers only before an install', (context) => {
  assert.equal(cloudflareWay(site(context, { ...ranges('>=14'), ...installed('15.0.1') })), 'cf');
  assert.equal(cloudflareWay(site(context, { ...ranges('^15.0.0'), ...installed('14.4.11') })), 'wrangler');
  assert.equal(adapterVersion(site(context, ranges('^15.1'))), '15.1.0');
  assert.equal(adapterVersion(site(context, ranges('catalog:astro7'))), undefined);
  assert.equal(adapterVersion(site(context, { 'package.json': '{broken' })), undefined);
});

test('only a site on 15 with a Wrangler file and nothing else has settings to move', (context) => {
  const file = { 'wrangler.toml': 'name = "site"\n' };
  assert.equal(unmovedWranglerFile(site(context, { ...installed('15.0.1'), ...file })), 'wrangler.toml');
  assert.equal(unmovedWranglerFile(site(context, { ...installed('15.0.1'), ...file, 'cloudflare.config.ts': '' })), undefined);
  assert.equal(unmovedWranglerFile(site(context, { ...installed('14.4.11'), ...file })), undefined);
  assert.equal(unmovedWranglerFile(site(context, installed('15.0.1'))), undefined);
});

test('a major newer than the tested ones is named with its version', (context) => {
  assert.equal(untestedAdapter(site(context, installed('15.0.1'))), undefined);
  assert.deepEqual(untestedAdapter(site(context, installed('99.1.0'))), { name: '@astrojs/cloudflare', version: '99.1.0' });
});
