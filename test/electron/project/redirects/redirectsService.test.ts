// Goal: the Redirects service keeps the list where it fits the project (a `_redirects` file when the site
// publishes to Cloudflare or the file is already there, otherwise astro.config), lists its rules with the ones
// other hosting files hold, finds what is wrong with them, and writes one edit as one step that reads back, undoes
// and redoes, creating and removing `_redirects` only as the step owns it. Rules it does not understand are kept
// byte for byte and never edited; a config edit needs Code permission and a `_redirects` edit does not; a stale
// list, a taken address and a missing rule are refused with nothing written. Method: temporary projects, the same
// service Desktop calls, the whole folder compared before and after.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { RedirectsService } from '#dist/electron/project/redirects/redirectsService.js';
import type { RedirectEdit, RedirectsState } from '#dist/shared/properties/redirects/redirectsContract.js';
import { parseRedirectsChanged, parseRedirectsResult, parseRedirectsState } from '#dist/shared/properties/redirects/redirectsReplies.js';

const ALL = { siteSettings: true, code: true };

const CONFIG = [
  "import { defineConfig } from 'astro/config';",
  '',
  'export default defineConfig({',
  "  site: 'https://example.com',",
  '  redirects: {',
  "    '/old': '/about',",
  '  },',
  '});',
  '',
].join('\n');

function project(files: Readonly<Record<string, string>> = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-redirects-')));
  const all: Record<string, string> = {
    'package.json': '{ "dependencies": { "astro": "^7" } }\n',
    'node_modules/astro/package.json': '{ "name": "astro", "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/pages/index.astro': '<h1>Home</h1>\n',
    'src/pages/about.astro': '<h1>About</h1>\n',
    'src/pages/contact.astro': '<h1>Contact</h1>\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function snapshot(root: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      out[path.relative(root, file)] = fs.readFileSync(file, 'utf8');
    }
  }
  return out;
}

function read(service: RedirectsService, root: string): RedirectsState {
  const result = parseRedirectsResult(JSON.parse(JSON.stringify(service.read(root, ALL))), parseRedirectsState);
  assert.ok(result.ok);
  return result.value;
}

function edit(service: RedirectsService, root: string, change: RedirectEdit, caller = ALL): ReturnType<RedirectsService['change']> {
  return service.change(root, { revision: read(service, root).revision, edit: change }, caller);
}

test('without a host that reads _redirects, the list is astro.config’s, and it says they are forwarding pages', (context) => {
  const root = project({
    'vercel.json': '{ "redirects": [{ "source": "/v", "destination": "/about", "permanent": true }] }\n',
    'netlify.toml': '[[redirects]]\nfrom = "/n"\nto = "/contact"\n',
    'public/.htaccess': 'Redirect 301 /h /about\n',
  });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.deepEqual(state.target, { kind: 'config', file: 'astro.config.mjs', adapter: 'none' });
  assert.equal(state.forwarding, true);
  assert.deepEqual(state.rules, [{ id: 0, from: '/old', to: '/about', status: undefined, lock: undefined }]);
  assert.deepEqual(
    state.others.map((other) => [other.source, other.file, other.rules.map((rule) => `${rule.from}>${rule.to}`)]),
    [
      ['vercel', 'vercel.json', ['/v>/about']],
      ['netlify', 'netlify.toml', ['/n>/contact']],
      ['htaccess', 'public/.htaccess', ['/h>/about']],
    ],
  );
  assert.deepEqual(state.pages, ['/', '/about/', '/contact/']);
});

test('config edits: add, change (keeping how each entry was written), remove, undo and redo', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const before = snapshot(root);
  const added = edit(service, root, { kind: 'add', rule: { from: '/temp', to: '/contact', status: 302 } });
  assert.ok(added.ok);
  const config = (): string => fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
  assert.equal(config(), CONFIG.replace('  redirects: {\n', "  redirects: {\n    '/temp': { status: 302, destination: '/contact' },\n"));
  const old = read(service, root).rules.find((rule) => rule.from === '/old');
  const changed = edit(service, root, { kind: 'update', id: old?.id ?? -1, rule: { from: '/older', to: '/contact', status: 301 } });
  assert.ok(changed.ok);
  assert.equal(config().includes("'/older': '/contact',"), true, 'a plain 301 stays a plain string');
  assert.equal(config().includes("'/old'"), false);
  const temporary = read(service, root).rules.find((rule) => rule.from === '/temp');
  const removed = edit(service, root, { kind: 'remove', id: temporary?.id ?? -1 });
  assert.ok(removed.ok);
  assert.deepEqual(
    read(service, root).rules.map((rule) => rule.from),
    ['/older'],
  );
  for (const step of [removed, changed, added]) {
    assert.ok(step.ok);
    assert.ok(service.revert(root, { token: step.value.undo ?? '', direction: 'undo' }, ALL).ok);
  }
  assert.deepEqual(snapshot(root), before, 'three undos put every byte back');
  assert.ok(service.revert(root, { token: added.value.undo ?? '', direction: 'redo' }, ALL).ok);
  assert.ok(config().includes("'/temp': { status: 302, destination: '/contact' }"));
});

test('a site on Cloudflare keeps the list in public/_redirects, made by the first rule and taken away by its undo', (context) => {
  const root = project({ 'wrangler.toml': 'name = "site"\n' });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.deepEqual(state.target, { kind: 'file', file: 'public/_redirects', host: 'cloudflare' });
  assert.equal(state.forwarding, false);
  assert.deepEqual(
    state.others.map((other) => other.source),
    ['astro-config'],
    'the config’s own redirects are shown beside the list',
  );
  const before = snapshot(root);
  const added = parseRedirectsResult(
    JSON.parse(JSON.stringify(edit(service, root, { kind: 'add', rule: { from: '/a', to: '/about', status: 301 } }))),
    parseRedirectsChanged,
  );
  assert.ok(added.ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), '/a  /about  301\n');
  assert.ok(service.revert(root, { token: added.value.undo ?? '', direction: 'undo' }, ALL).ok);
  assert.deepEqual(snapshot(root), before, 'undo removes the file it made');
  assert.ok(service.revert(root, { token: added.value.undo ?? '', direction: 'redo' }, ALL).ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), '/a  /about  301\n');
});

test('an existing _redirects keeps every rule it does not understand, byte for byte', (context) => {
  const file = '# Hand written\n/keep   /about   301\n/blog/*  /posts/:splat  302\n/fr/*  /fr/index.html  200  Country=fr\n/x /y 301!\n';
  const root = project({ 'public/_redirects': file });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.deepEqual(state.target, { kind: 'file', file: 'public/_redirects', host: 'existing' });
  assert.deepEqual(
    state.rules.map((rule) => [rule.id, rule.lock ?? 'editable']),
    [
      [1, 'editable'],
      [2, 'editable'],
      [3, 'conditions'],
      [4, 'force'],
    ],
  );
  const before = snapshot(root);
  assert.deepEqual(edit(service, root, { kind: 'remove', id: 3 }), { ok: false, error: { code: 'not-editable' } });
  assert.deepEqual(edit(service, root, { kind: 'update', id: 0, rule: { from: '/a', to: '/b', status: 301 } }), { ok: false, error: { code: 'not-found' } });
  assert.deepEqual(edit(service, root, { kind: 'add', rule: { from: '/keep/', to: '/b', status: 301 } }), { ok: false, error: { code: 'exists' } });
  assert.deepEqual(snapshot(root), before);
  assert.ok(edit(service, root, { kind: 'update', id: 1, rule: { from: '/keep', to: '/contact', status: 302 } }).ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), file.replace('/keep   /about   301', '/keep   /contact   302'));
});

test('permissions: _redirects needs Site settings only; astro.config and the {} view need Code too', (context) => {
  const config = project();
  const hosted = project({ 'wrangler.json': '{}\n' });
  context.after(() => [config, hosted].forEach((root) => fs.rmSync(root, { recursive: true, force: true })));
  const service = new RedirectsService({ port: plainTextPort });
  const designer = { siteSettings: true, code: false };
  const rule: RedirectEdit = { kind: 'add', rule: { from: '/a', to: '/about', status: 301 } };
  assert.deepEqual(edit(service, config, rule, designer), { ok: false, error: { code: 'needs-code' } });
  assert.ok(edit(service, hosted, rule, designer).ok);
  assert.deepEqual(service.read(config, { siteSettings: false, code: true }), { ok: false, error: { code: 'needs-permission' } });
  assert.deepEqual(service.readSource(hosted, designer), { ok: false, error: { code: 'needs-permission' } });
});

test('a stale list is refused, and problems point at the rule they are about', (context) => {
  const root = project({
    'astro.config.mjs':
      "export default {\n  trailingSlash: 'never',\n  redirects: { '/a': '/b', '/b': '/a', '/about': '/contact', '/Team/': '/nowhere' },\n};\n",
  });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.deepEqual(
    state.problems.map((problem) => `${state.rules[problem.index]?.from} ${problem.code}`),
    ['/a loop', '/b loop', '/about page-hidden', '/Team/ no-page', '/Team/ slash', '/Team/ case'],
  );
  fs.appendFileSync(path.join(root, 'astro.config.mjs'), '// later\n');
  assert.deepEqual(service.change(root, { revision: state.revision, edit: { kind: 'remove', id: 0 } }, ALL), { ok: false, error: { code: 'changed' } });
});

test('a config whose redirects are code only looks, and its {} view still opens', (context) => {
  const root = project({ 'astro.config.mjs': 'export default { redirects: makeRedirects() };\n' });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.deepEqual(state.target, { kind: 'none', file: 'astro.config.mjs', block: 'config-code' });
  assert.deepEqual(edit(service, root, { kind: 'add', rule: { from: '/a', to: '/b', status: 301 } }), { ok: false, error: { code: 'blocked' } });
  const source = service.readSource(root, ALL);
  assert.ok(source.ok);
  assert.equal(source.value.writable, false);
});

test('a pasted list is one step: every rule or none, in either file, and one undo takes them all back', (context) => {
  const root = project({ 'public/_redirects': '/keep /about 301\n' });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const before = snapshot(root);
  const rules = [
    { from: '/one', to: '/about', status: 301 },
    { from: '/two', to: '/contact', status: 302 },
  ] as const;
  const added = edit(service, root, { kind: 'add-many', rules });
  assert.ok(added.ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), '/keep /about 301\n/one /about 301\n/two /contact 302\n');
  assert.ok(service.revert(root, { token: added.value.undo ?? '', direction: 'undo' }, ALL).ok);
  assert.deepEqual(snapshot(root), before, 'one undo for the whole paste');
  // A paste that repeats an address already there writes nothing at all.
  assert.deepEqual(edit(service, root, { kind: 'add-many', rules: [rules[0], { from: '/keep/', to: '/x', status: 301 }] }), {
    ok: false,
    error: { code: 'exists' },
  });
  assert.deepEqual(snapshot(root), before);
  const config = project();
  context.after(() => fs.rmSync(config, { recursive: true, force: true }));
  assert.ok(edit(service, config, { kind: 'add-many', rules }).ok);
  assert.deepEqual(
    read(service, config)
      .rules.map((rule) => `${rule.from}>${rule.to}`)
      .sort(),
    ['/old>/about', '/one>/about', '/two>/contact'],
  );
});

test('in _redirects a rule moves by drag, every line kept; astro.config’s order is not offered', (context) => {
  const file = '# first match wins\n/blog/* /news/:splat 302\n/blog/old /about 301\n';
  const root = project({ 'public/_redirects': file });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const moved = edit(service, root, { kind: 'move', id: 2, before: 1 });
  assert.ok(moved.ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), '# first match wins\n/blog/old /about 301\n/blog/* /news/:splat 302\n');
  assert.deepEqual(
    moved.value.state.rules.map((rule) => rule.from),
    ['/blog/old', '/blog/*'],
  );
  assert.ok(service.revert(root, { token: moved.value.undo ?? '', direction: 'undo' }, ALL).ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), file);
  assert.deepEqual(edit(service, root, { kind: 'move', id: 0, before: undefined }), { ok: false, error: { code: 'not-found' } }, 'a comment is not a rule');
  const config = project();
  context.after(() => fs.rmSync(config, { recursive: true, force: true }));
  assert.deepEqual(edit(service, config, { kind: 'move', id: 0, before: undefined }), { ok: false, error: { code: 'not-editable' } });
});

test('the screen is told the site’s ending slash and its pattern pages', (context) => {
  const root = project({
    'src/pages/blog/[slug].astro': '<h1>Post</h1>\n',
    'astro.config.mjs': CONFIG.replace('  site:', "  trailingSlash: 'always',\n  site:"),
  });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new RedirectsService({ port: plainTextPort });
  const state = read(service, root);
  assert.equal(state.trailingSlash, 'always');
  assert.deepEqual(state.routes, ['/blog/[slug]/']);
});

test('a 2 MB, 40,000-line _redirects is read whole, searched and edited one line, with nothing cut', (context) => {
  // Never capped (AGENTS.md): every line is listed, the file is edited in place, and every other byte stays.
  const lines = Array.from({ length: 40_000 }, (_, index) => `/archive/2019/posts/old-article-number-${index}  /blog/article-number-${index}  301`);
  const file = `${lines.join('\n')}\n`;
  assert.ok(file.length > 2_000_000, `the file is over 2 MB (${file.length})`);
  const root = project({ 'public/_redirects': file });
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // Desktop reads a person's list whole (siteSettingsHandlers.ts); the same port, on plain files.
  const service = new RedirectsService({ port: (projectRoot: string) => plainTextPort(projectRoot, { reads: 'whole' }) });
  const started = performance.now();
  const state = read(service, root);
  const readMs = performance.now() - started;
  assert.deepEqual(state.target, { kind: 'file', file: 'public/_redirects', host: 'existing' });
  assert.equal(state.rules.length, 40_000, 'every line is a rule');
  // The screen's search, over the whole list.
  const found = state.rules.filter((rule) => rule.from.includes('number-39999') || rule.to.includes('number-39999'));
  assert.deepEqual(
    found.map((rule) => rule.id),
    [39_999],
  );
  const changed = edit(service, root, {
    kind: 'update',
    id: 20_000,
    rule: { from: '/archive/2019/posts/old-article-number-20000', to: '/blog/renamed', status: 302 },
  });
  assert.ok(changed.ok, JSON.stringify(changed));
  assert.equal(changed.value.state.rules.length, 40_000);
  const after = fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8');
  assert.equal(after, file.replace(lines[20_000] ?? '', '/archive/2019/posts/old-article-number-20000  /blog/renamed  302'), 'one line changed');
  assert.ok(service.revert(root, { token: changed.value.undo ?? '', direction: 'undo' }, ALL).ok);
  assert.equal(fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8'), file);
  console.log(`  40,000 rules read and checked in ${Math.round(readMs)} ms`);
});
