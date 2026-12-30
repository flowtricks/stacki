// Goal: one file goes back to a commit's version through the Git route, for the Git panel's "Discard changes" (the last
// commit) and the history's "Put it back" (any commit), and each role gets only what it may write.
// Method: real Git commits, rooms and HTTP as in gitWorkspaceRoutes.test.ts; a hosted request carries the worker's
// `x-studio-user` header with STUDIO_CONTAINER_TOKEN set, so the roles file in the project decides who is who.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createGitWorkspaceFixture } from './gitWorkspaceFixture';
import { startGitWorkspaceHTTP } from './gitWorkspaceHTTP';
import { record } from '../src/shared/validation';
import { removeFolder } from '../../test/helpers/removeFolder';

type Rooms = Awaited<ReturnType<typeof startGitWorkspaceHTTP>>['rooms'];
const ROLES = {
  version: 1,
  defaultRole: 'client',
  roles: [
    { id: 'admin', name: 'Admin', members: ['owner'] },
    { id: 'client', name: 'Client', members: ['acme'] },
    { id: 'viewer', name: 'Viewer', members: ['vic'], editorOff: ['text', 'drag', 'images'] },
  ],
};

async function command(origin: string, name: string, data: unknown, person?: string) {
  return fetch(origin + '/studio/api/git/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(person === undefined ? {} : { 'x-studio-user': person }) },
    body: JSON.stringify(data),
  });
}

async function withProject(run: (setup: Awaited<ReturnType<typeof createGitWorkspaceFixture>>, origin: string, rooms: Rooms) => Promise<void>) {
  const setup = await createGitWorkspaceFixture();
  await mkdir(path.join(setup.root, '.stacki'), { recursive: true });
  await writeFile(path.join(setup.root, '.stacki/roles.json'), JSON.stringify(ROLES));
  const server = await startGitWorkspaceHTTP(setup.root, setup.connection);
  try {
    await run(setup, server.origin, server.rooms);
  } finally {
    delete process.env['STUDIO_CONTAINER_TOKEN'];
    await server.stop();
    removeFolder(setup.parent);
  }
}

test('discarding a changed file puts back the last commit and the file leaves the changes list', async () => {
  await withProject(async (setup, origin) => {
    const response = await command(origin, 'restoreFile', { ref: 'HEAD', path: 'src/pages/index.astro' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), '<h1>Original</h1>');
    assert.equal(await readFile(path.join(setup.root, 'src/pages/about.astro'), 'utf8'), '<h1>Draft</h1>', 'only the named file changes');
    const status = await command(origin, 'status', {});
    const files = (await status.json()) as readonly unknown[];
    const paths = files.map((file) => record(file)['path']);
    assert.ok(paths.includes('src/pages/about.astro'), 'the other changed file stays listed');
    assert.ok(!paths.includes('src/pages/index.astro'), 'the discarded file is no longer a change');
  });
});

test('an older version is put back by hash, a version without the file says so, and a repeat changes nothing', async () => {
  await withProject(async (setup, origin) => {
    assert.equal((await command(origin, 'commit', { message: 'Second' })).status, 200);
    const restored = await command(origin, 'restoreFile', { ref: setup.head, path: 'src/pages/index.astro' });
    assert.equal(restored.status, 200, await restored.text());
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), '<h1>Original</h1>');
    const again = await command(origin, 'restoreFile', { ref: setup.head, path: 'src/pages/index.astro' });
    assert.deepEqual(await again.json(), { ok: true });
    const missing = record(await (await command(origin, 'restoreFile', { ref: setup.head, path: 'src/pages/later.astro' })).json());
    assert.equal(missing['ok'], false);
    assert.equal(missing['missing'], true);
    assert.ok(record(missing['messageRef'])['key'], 'the sentence travels as a reference so the browser words it in the person’s language');
  });
});

test('a path that is not a project source file, or a revision that is not a commit hash, is refused', async () => {
  await withProject(async (setup, origin) => {
    for (const body of [
      { ref: 'HEAD', path: 'public/logo.png' },
      { ref: 'HEAD', path: '../outside.astro' },
      { ref: 'main', path: 'src/pages/index.astro' },
      { ref: '--output=x', path: 'src/pages/index.astro' },
    ]) {
      const response = await command(origin, 'restoreFile', body);
      assert.equal(response.status, 409, JSON.stringify(body));
    }
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), '<h1>Changed</h1>');
  });
});

const page = (heading: string) => `---\nimport Layout from '../layouts/Layout.astro';\n---\n<Layout><h1>${heading}</h1></Layout>\n`;

test('a client discards to the last commit but cannot bring back an older version', async () => {
  await withProject(async (setup, origin, rooms) => {
    process.env['STUDIO_CONTAINER_TOKEN'] = 'test-token';
    const index = await rooms.get('src/pages/index.astro');
    await index.setSource(page('Inside'));
    assert.equal((await command(origin, 'commit', { message: 'Second' }, 'owner')).status, 200);
    await index.setSource(page('Typo'));
    const older = await command(origin, 'restoreFile', { ref: setup.head, path: 'src/pages/index.astro' }, 'acme');
    assert.equal(older.status, 409);
    assert.match(String(record(await older.json())['error']), /Your role \(Client\)/);
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), page('Typo'), 'the refused restore wrote nothing');
    const last = await command(origin, 'restoreFile', { ref: 'HEAD', path: 'src/pages/index.astro' }, 'acme');
    assert.equal(last.status, 200, await last.text());
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), page('Inside'));
    assert.equal(index.text.toString(), page('Inside'), 'the open editors hold it too');
  });
});

test('a role with editing switched off, one without a user, and a client asking for the roles file get nothing written', async () => {
  await withProject(async (setup, origin, rooms) => {
    process.env['STUDIO_CONTAINER_TOKEN'] = 'test-token';
    assert.equal((await command(origin, 'commit', { message: 'Second' }, 'owner')).status, 200);
    const roles = await rooms.get('.stacki/roles.json');
    const edited = JSON.stringify(ROLES, null, 2);
    await roles.setSource(edited);
    await (await rooms.get('src/pages/index.astro')).setSource('<h1>Typo</h1>');
    const viewer = await command(origin, 'restoreFile', { ref: 'HEAD', path: 'src/pages/index.astro' }, 'vic');
    assert.equal(viewer.status, 409);
    const settings = record(await (await command(origin, 'restoreFile', { ref: 'HEAD', path: '.stacki/roles.json' }, 'acme')).json());
    assert.match(String(settings['error']), /Your role \(Client\)/, 'a client cannot rewrite the roles file through Git');
    assert.equal(roles.text.toString(), edited);
    const unsigned = await command(origin, 'restoreFile', { ref: 'HEAD', path: 'src/pages/index.astro' });
    assert.equal(unsigned.status, 409, 'a hosted request with no user has no role and fails closed');
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), '<h1>Typo</h1>');
    assert.equal((await command(origin, 'restoreFile', { ref: 'HEAD', path: 'src/pages/index.astro' }, 'owner')).status, 200, 'admin may');
    assert.equal(await readFile(path.join(setup.root, 'src/pages/index.astro'), 'utf8'), '<h1>Changed</h1>');
  });
});
