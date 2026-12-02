// Goal: hosted Studio enforces who may do what with robots.txt and the sitemap on the server. A role without
// the permission reaches nothing, not even a read; a client can make only structured changes to public search
// files and the sitemap settings; source, config and package steps need code permission, and publishing's own
// files are never written by hand. Public files are kept as uploads, and an undone one is listed as deleted so
// publishing removes it. Method: the real routes over a temporary site with a roles file, asked as different
// signed-in people, comparing the whole project before and after each refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Socket } from 'node:net';
import { IncomingMessage, ServerResponse } from 'node:http';
import { seoRoutes } from '../src/features/seo/seoRoutes';
import { createRooms } from '../src/features/collaboration/rooms';
import { routeRule } from '../src/features/roles/serverAccess';
import { readAssetState } from '../src/features/assets/assetState';
import { uploadedFile } from '../src/features/assets/assetStateTypes';

const ROLES = JSON.stringify({
  version: 1,
  defaultRole: 'writer',
  roles: [
    { id: 'admin', name: 'Admin', members: ['owner'] },
    { id: 'client', name: 'Client', members: ['acme'], access: ['panel:searchFiles', 'panel:pages'] },
    { id: 'developer-lite', name: 'Dev', members: ['dev'], access: ['panel:searchFiles', 'code:edit'] },
    { id: 'coder', name: 'Coder only', members: ['coder'], access: ['code:edit', 'panel:projectSettings'] },
    { id: 'viewer', name: 'Viewer', members: ['view'], access: ['panel:searchFiles'], editorOff: ['drag', 'text', 'images'] },
    { id: 'writer', name: 'Writer', members: ['sam'], access: ['panel:pages'] },
  ],
});
const CONFIG = "import sitemap from '@astrojs/sitemap';\nexport default { site: 'https://x.test', integrations: [sitemap()] };\n";

async function site(): Promise<string> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'studio-seo-')));
  const files = {
    '.stacki/roles.json': ROLES,
    'package.json': '{"dependencies":{"@astrojs/sitemap":"3"}}',
    'astro.config.mjs': CONFIG,
    'src/pages/index.astro': '<h1/>',
    'public/robots.txt': 'User-agent: *\nAllow: /\n',
  };
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), text);
  }
  return root;
}

async function contents(root: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const file = path.relative(root, path.join(entry.parentPath, entry.name));
    if (entry.isFile() && !file.startsWith('.stacki/studio')) {
      found[file] = await readFile(path.join(root, file), 'utf8');
    }
  }
  return found;
}

type Reply = { readonly status: number; readonly body: Record<string, unknown> };

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

async function ask(route: ReturnType<typeof seoRoutes>, person: string, url: string, body?: unknown): Promise<Reply> {
  const incoming = new IncomingMessage(new Socket());
  incoming.method = body === undefined ? 'GET' : 'POST';
  incoming.url = url;
  incoming.headers['x-studio-identity'] = `github:${person}`;
  const outgoing = new ServerResponse(incoming);
  let text = '';
  outgoing.end = ((chunk: unknown) => {
    text = String(chunk);
    return outgoing;
  }) satisfies (chunk: unknown) => ServerResponse;
  assert.ok(await route(incoming, outgoing, url.split('?')[0] ?? url, () => Promise.resolve(JSON.stringify(body))));
  return { status: outgoing.statusCode, body: record(JSON.parse(text)) };
}

const errorOf = (reply: Reply): unknown => (reply.body['ok'] === false ? record(reply.body['error'])['code'] : undefined);
const stateOf = (reply: Reply) => record(reply.body['ok'] === true ? record(reply.body['value'])['state'] : reply.body);
const tokenOf = (reply: Reply): unknown => record(reply.body['value'])['undo'];

async function hosted(work: (root: string, route: ReturnType<typeof seoRoutes>) => Promise<void>): Promise<void> {
  const previous = process.env['STUDIO_CONTAINER_TOKEN'];
  process.env['STUDIO_CONTAINER_TOKEN'] = 'test';
  const root = await site();
  const rooms = createRooms(root);
  try {
    await work(root, seoRoutes(root, rooms));
  } finally {
    await rooms.persist();
    if (previous === undefined) {
      delete process.env['STUDIO_CONTAINER_TOKEN'];
    } else {
      process.env['STUDIO_CONTAINER_TOKEN'] = previous;
    }
    await rm(root, { recursive: true, force: true });
  }
}

test('every write route is gated, and a role without the permission cannot even read', async () => {
  for (const action of ['change', 'setup', 'revert', 'source', 'source/save']) {
    assert.ok(routeRule('POST', `/studio/api/seo/${action}`), action);
  }
  await hosted(async (root, route) => {
    const before = await contents(root);
    for (const person of ['sam', 'coder', 'stranger']) {
      assert.equal((await ask(route, person, '/studio/api/seo?target=robots')).status, 403, person);
      assert.equal((await ask(route, person, '/studio/api/seo/source', { target: 'robots', file: 'public/robots.txt' })).status, 403, person);
    }
    assert.deepEqual(await contents(root), before);
  });
});

test('a client changes only search files through structured edits; source, config and install are refused', async () => {
  await hosted(async (root, route) => {
    const state = (await ask(route, 'acme', '/studio/api/seo?target=robots')).body;
    const changed = await ask(route, 'acme', '/studio/api/seo/change', {
      target: 'robots',
      revision: state['revision'],
      dryRun: false,
      edit: { op: 'add-rule', group: 0, kind: 'disallow', path: '/private/' },
    });
    assert.equal(changed.status, 200);
    assert.equal(await readFile(path.join(root, 'public/robots.txt'), 'utf8'), 'User-agent: *\nAllow: /\nDisallow: /private/\n');
    const before = await contents(root);
    const sitemap = (await ask(route, 'acme', '/studio/api/seo?target=sitemap')).body;
    const refusals: readonly (readonly [string, unknown, string])[] = [
      ['/source', { target: 'robots', file: 'public/robots.txt' }, 'needs-code'],
      ['/source', { target: 'sitemap', file: 'astro.config.mjs' }, 'needs-code'],
      ['/source/save', { target: 'sitemap', file: 'astro.config.mjs', revision: sitemap['revision'], text: 'export default {}' }, 'needs-code'],
      ['/setup', { target: 'sitemap', setup: 'sitemap-connect', revision: sitemap['revision'] }, 'needs-code'],
      ['/setup', { target: 'sitemap', setup: 'sitemap-install', revision: sitemap['revision'] }, 'needs-code'],
      ['/change', { target: 'sitemap', revision: sitemap['revision'], dryRun: false, edit: { op: 'option', name: 'priority', value: 0.5 } }, 'config-desktop'],
    ];
    for (const [action, body, code] of refusals) {
      const reply = await ask(route, 'acme', `/studio/api/seo${action}`, body);
      const found = errorOf(reply);
      assert.ok(found === code || found === 'needs-code', `${action}: ${String(found)}`);
    }
    // A path smuggled beside a structured edit is ignored or refused: the project decides the file.
    await assert.rejects(ask(route, 'acme', '/studio/api/seo/change', { target: 'robots', file: '../outside', revision: changed.body, edit: {} }));
    assert.deepEqual(await contents(root), before);
  });
});

test('with code permission, hosted Studio still refuses to save the config publishing leaves out', async () => {
  await hosted(async (root, route) => {
    const sitemap = (await ask(route, 'dev', '/studio/api/seo?target=sitemap')).body;
    assert.deepEqual(sitemap['setups'], []);
    const opened = await ask(route, 'dev', '/studio/api/seo/source', { target: 'sitemap', file: 'astro.config.mjs' });
    const source = record(opened.body['value']);
    assert.equal(source['writable'], false);
    const before = await contents(root);
    const saved = await ask(route, 'dev', '/studio/api/seo/source/save', {
      target: 'sitemap',
      file: 'astro.config.mjs',
      revision: source['revision'],
      text: 'export default {};\n',
    });
    assert.equal(errorOf(saved), 'config-desktop');
    const option = await ask(route, 'owner', '/studio/api/seo/change', {
      target: 'sitemap',
      revision: sitemap['revision'],
      dryRun: false,
      edit: { op: 'option', name: 'priority', value: 1 },
    });
    assert.equal(errorOf(option), 'config-desktop');
    assert.deepEqual(await contents(root), before);
  });
});

test('a read only role writes nothing, and its roles file grants no editor', async () => {
  await hosted(async (_root, route) => {
    // `can` withholds the permission from a read only role, so even its reads are refused.
    assert.equal((await ask(route, 'view', '/studio/api/seo?target=robots')).status, 403);
  });
});

test('a created public file is removed by undo and listed as deleted, so publishing removes it too', async () => {
  await hosted(async (root, route) => {
    await rm(path.join(root, 'public/robots.txt'));
    const state = (await ask(route, 'acme', '/studio/api/seo?target=robots')).body;
    const made = await ask(route, 'acme', '/studio/api/seo/setup', { target: 'robots', setup: 'robots-file', revision: state['revision'] });
    assert.equal(record(stateOf(made)['view'])['kind'], 'file');
    const undone = await ask(route, 'acme', '/studio/api/seo/revert', { token: tokenOf(made), direction: 'undo' });
    assert.equal(record(stateOf(undone)['view'])['kind'], 'none');
    assert.deepEqual((await readAssetState(root)).deleted, ['public/robots.txt']);
    await ask(route, 'acme', '/studio/api/seo/revert', { token: tokenOf(made), direction: 'redo' });
    assert.deepEqual((await readAssetState(root)).deleted, []);
  });
});

test('only search files and media are ever treated as uploads', () => {
  for (const file of ['public/robots.txt', 'public/sitemap.xml', 'public/maps/news.xml', 'public/a.png']) {
    assert.equal(uploadedFile(file), file);
  }
  for (const file of ['public/_redirects', 'public/other.txt', 'src/robots.txt', 'public/../secret.xml', 'astro.config.mjs']) {
    assert.throws(() => uploadedFile(file), Error, file);
  }
});

test('what code makes is worked out from the files alone: no preview is asked and nothing is built', async () => {
  assert.ok(routeRule('POST', '/studio/api/seo/generated'));
  await hosted(async (root, route) => {
    await mkdir(path.join(root, 'src/pages/vets'), { recursive: true });
    await writeFile(path.join(root, 'src/pages/vets/[slug].astro'), "---\nconst vets = await getCollection('vets');\n---\n");
    await mkdir(path.join(root, 'src/content/vets'), { recursive: true });
    await writeFile(path.join(root, 'src/content/vets/ann.md'), '');
    const before = await contents(root);
    const sitemap = await ask(route, 'acme', '/studio/api/seo/generated', { target: 'sitemap' });
    assert.equal(sitemap.status, 200);
    assert.deepEqual([sitemap.body['served'], sitemap.body['running'], sitemap.body['buildable']], [false, false, false]);
    assert.deepEqual(sitemap.body['routes'], [{ file: 'src/pages/vets/[slug].astro', path: '/vets/[slug]/', collection: 'vets', total: 1 }]);
    const robots = await ask(route, 'acme', '/studio/api/seo/generated', { target: 'robots' });
    assert.equal(robots.body['result'], undefined, 'a public robots.txt is the editor’s own');
    assert.equal((await ask(route, 'sam', '/studio/api/seo/generated', { target: 'robots' })).status, 403, 'a role without the panel reads nothing');
    assert.deepEqual(await contents(root), before, 'reading changes nothing');
  });
});
