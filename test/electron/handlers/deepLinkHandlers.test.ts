// Goal: "Copy open link" (electron/handlers/deepLinkHandlers.ts projectOpenLink) writes the link for the project as
// it is, a link that parses back to the same project: its remote without any credential, its branch, its folder
// inside the repository and the page asked for; and no link at all for a project without a remote a link can carry.
// Method: real git repositories in temporary folders (a remote that holds a token, a monorepo subfolder, a local
// path remote, none), read with the same git main uses; each link is parsed back with the shared parser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { projectOpenLink } from '#dist/electron/handlers/deepLinkHandlers.js';
import { git, setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { parseStackiLink } from '#dist/shared/ipc/deepLink.js';
import { removeFolder } from '../../helpers/removeFolder.ts';

setToolPathHome(os.homedir());

const readGit = (projectPath: string, args: readonly string[]) => git(projectPath, args);

function repository(context: { readonly after: (fn: () => void) => void }, remote: string | undefined): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-open-link-')));
  context.after(() => removeFolder(root));
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--quiet'], { cwd: root });
  execFileSync('git', ['checkout', '--quiet', '-b', 'feature/home'], { cwd: root });
  if (remote !== undefined) {
    execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: root });
  }
  return root;
}

test('the link names the remote without its token, the branch, the folder and the page', async (context) => {
  const root = repository(context, 'https://x-access-token:ghp_secret@github.com/Owner/Fernlow.git');
  const site = path.join(root, 'apps', 'site');
  fs.mkdirSync(site, { recursive: true });
  const result = await projectOpenLink(site, '/about', readGit);
  assert.equal(result.kind, 'link');
  assert.ok(result.kind === 'link');
  assert.ok(!result.link.includes('ghp_secret'), 'no credential in the link');
  const parsed = parseStackiLink(result.link);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, {
    kind: 'repo',
    remote: { transport: 'https', host: 'github.com', repositoryPath: 'Owner/Fernlow' },
    branch: 'feature/home',
    subfolder: 'apps/site',
    page: { kind: 'route', route: '/about' },
  });
});

test('a page a link cannot name is left out; an ssh remote stays ssh', async (context) => {
  const root = repository(context, 'git@gitlab.com:team/site.git');
  const result = await projectOpenLink(root, '../secret', readGit);
  assert.ok(result.kind === 'link');
  const parsed = parseStackiLink(result.link);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, { kind: 'repo', remote: { transport: 'ssh', host: 'gitlab.com', repositoryPath: 'team/site' }, branch: 'feature/home' });
});

test('no remote, or one a link cannot carry, is no link', async (context) => {
  assert.deepEqual(await projectOpenLink(repository(context, undefined), undefined, readGit), { kind: 'none' });
  assert.deepEqual(await projectOpenLink(repository(context, '/Users/me/bare.git'), undefined, readGit), { kind: 'none' });
  const spaced = repository(context, 'https://github.com/o/n.git');
  const folder = path.join(spaced, 'my site');
  fs.mkdirSync(folder);
  assert.deepEqual(await projectOpenLink(folder, undefined, readGit), { kind: 'none' }, 'a folder a link cannot name would open the wrong one');
});
