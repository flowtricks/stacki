// Goal: the main process's handling of `stacki://` links (electron/project/deepLink/deepLinkService.ts) does what the
// security model in docs/deep-links.md says, end to end: a link only ever produces the confirmation offer; Cancel
// spawns nothing and creates nothing; Open downloads with git and nothing else, and opens the project in the state any
// freshly downloaded project gets (no install, no script, no dev server from this path); a project the person
// already has opens without a download; a private project points at the sign-in; links are queued, replaced and
// cooled down; a cold start's link waits for the page.
// Method: the real service, planner, gate, folder classification and git, over temporary folders. The remote is a
// local bare repository reached through the clone transport's test-only seam (`file:`, which the link parser itself
// can never produce); the links name github.com, which is never contacted. git runs behind a spy that records every
// command, and one test stands git in for a private repository's refusal. The window and the page are recorders.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createDeepLinkService, type DeepLinkSystem } from '#dist/electron/project/deepLink/deepLinkService.js';
import { DEEP_LINK_GATE_LIMITS } from '#dist/electron/project/deepLink/deepLinkGate.js';
import { PRODUCTION_TRANSPORT, cloneArguments, cloneEnvironment } from '#dist/electron/project/deepLink/deepLinkClone.js';
import { folderOpenChoice } from '#dist/electron/project/folderOpen.js';
import { git, setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { buildStackiLink } from '#dist/shared/ipc/deepLink.js';
import type { DeepLinkMessage, DeepLinkOffer } from '#dist/shared/ipc/deepLinkChannel.js';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { removeFolder } from '../../../helpers/removeFolder.ts';

// Main does this at startup; git finds its tools from the person's home as it does there.
setToolPathHome(os.homedir());

const remote = { transport: 'https', host: 'github.com', repositoryPath: 'owner/fernlow' } as const;
const link = (extra: Record<string, unknown> = {}): string => {
  const built = buildStackiLink({ kind: 'repo', remote, ...extra });
  assert.ok(built !== undefined);
  return built;
};

// The test's own git commands run with no hooks and a fixed identity, whatever the person's global config says.
const SETUP_GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main'];
function setupGit(cwd: string, ...args: string[]): void {
  execFileSync('git', [...SETUP_GIT, ...args], { cwd, stdio: 'ignore', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
}

/** A bare repository holding an Astro site whose install script would leave a marker, and a link that escapes the clone. */
function bareRepository(root: string): { readonly bare: string; readonly marker: string } {
  const work = path.join(root, 'work');
  const marker = path.join(root, 'install-ran');
  fs.mkdirSync(path.join(work, 'src', 'pages'), { recursive: true });
  fs.mkdirSync(path.join(work, 'apps', 'site', 'src', 'pages'), { recursive: true });
  const manifest = {
    name: 'fernlow',
    private: true,
    scripts: { postinstall: `node -e "require('fs').writeFileSync(${JSON.stringify(marker)}, 'x')"` },
    dependencies: { astro: '5.0.0' },
  };
  fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(work, 'astro.config.mjs'), 'export default {};\n');
  fs.writeFileSync(path.join(work, 'src', 'pages', 'index.astro'), '<h1>Home</h1>\n');
  fs.writeFileSync(path.join(work, 'src', 'pages', 'about.astro'), '<h1>About</h1>\n');
  fs.writeFileSync(path.join(work, 'apps', 'site', 'astro.config.mjs'), 'export default {};\n');
  fs.writeFileSync(path.join(work, 'apps', 'site', 'src', 'pages', 'index.astro'), '<h1>Site</h1>\n');
  fs.symlinkSync(os.tmpdir(), path.join(work, 'apps', 'escape'));
  setupGit(work, 'init', '--quiet');
  setupGit(work, 'add', '.');
  setupGit(work, 'commit', '--quiet', '-m', 'site');
  setupGit(work, 'branch', 'preview');
  const bare = path.join(root, 'fernlow.git');
  setupGit(root, 'clone', '--quiet', '--bare', work, bare);
  return { bare, marker };
}

interface Harness {
  readonly service: ReturnType<typeof createDeepLinkService>;
  readonly sent: DeepLinkMessage[];
  readonly gitCalls: Array<{ readonly cwd: string; readonly args: readonly string[]; readonly env: NodeJS.ProcessEnv }>;
  readonly logs: string[];
  readonly projectsRoot: string;
  readonly recents: string[];
  readonly clock: { now: number };
  readonly shown: { count: number };
  readonly marker: string;
  readonly root: string;
}

function harness(context: { readonly after: (fn: () => void) => void }, stand: { readonly runGit?: DeepLinkSystem['runGit'] } = {}): Harness {
  // Named the way the service names what it opens (realpathSync.native): on Windows the plain real path keeps the
  // runner's 8.3 short temp name (RUNNER~1), which the opened project's long path never equals.
  const root = longTemporaryFolder('stacki-deep-link-');
  context.after(() => removeFolder(root));
  const { bare, marker } = bareRepository(root);
  const projectsRoot = path.join(root, 'Documents', 'Stacki');
  const sent: DeepLinkMessage[] = [];
  const gitCalls: Harness['gitCalls'] = [];
  const logs: string[] = [];
  const recents: string[] = [];
  const clock = { now: 1_000 };
  const shown = { count: 0 };
  let ids = 0;
  const system: DeepLinkSystem = {
    now: () => clock.now,
    send: (message) => sent.push(message),
    showWindow: () => {
      shown.count += 1;
    },
    recentProjects: () => recents,
    remoteOf: async (folder) => {
      try {
        return (await git(folder, ['config', '--get', 'remote.origin.url'])).stdout.trim() || undefined;
      } catch {
        return undefined;
      }
    },
    projectsRoot: () => projectsRoot,
    exists: (target) => fs.existsSync(target),
    folderChoice: (folder) => folderOpenChoice(folder),
    newId: () => (++ids).toString(16).padStart(32, '0'),
    makeFolder: (target) => fs.mkdirSync(target, { recursive: true }),
    realpath: (target) => fs.realpathSync.native(target),
    isDirectory: (target) => fs.statSync(target).isDirectory(),
    // Every git command is recorded; a test may stand git in for a refusal it cannot produce locally.
    runGit:
      stand.runGit ??
      (async (cwd, args, options) => {
        gitCalls.push({ cwd, args, env: options.env });
        return git(cwd, args, options);
      }),
    // The test-only seam: the link names github.com; the clone comes from the local bare repository.
    transport: { url: () => pathToFileURL(bare).href, protocols: 'file' },
    environment: () => process.env,
    log: (message) => logs.push(message),
  };
  return { service: createDeepLinkService(system), sent, gitCalls, logs, projectsRoot, recents, clock, shown, marker, root };
}

function offerOf(messages: readonly DeepLinkMessage[]): DeepLinkOffer {
  const found = messages.find((message) => message.kind === 'offer');
  assert.ok(found !== undefined && found.kind === 'offer', `an offer among ${JSON.stringify(messages)}`);
  return found.offer;
}

test('a cold-start link waits for the page, which gets the offer and nothing has been written', async (context) => {
  const run = harness(context);
  run.service.receive(link());
  await run.service.settled();
  assert.equal(run.sent.length, 0, 'nothing is sent before a page listens');
  const messages = run.service.take();
  const offer = offerOf(messages);
  assert.equal(offer.kind, 'download');
  assert.ok(offer.kind === 'download');
  assert.equal(offer.host, 'github.com');
  assert.equal(offer.repositoryPath, 'owner/fernlow');
  assert.equal(offer.destination, path.join(run.projectsRoot, 'fernlow'));
  assert.equal(run.gitCalls.length, 0, 'no git process for the download before Open');
  assert.equal(fs.existsSync(run.projectsRoot), false, 'the projects folder is not made before Open');
  assert.ok(run.shown.count >= 1, 'the window is brought forward for the dialog');
  // A reload lost the dialog: the next take hands the same offer over again.
  run.service.hold();
  assert.equal(offerOf(run.service.take()).id, offer.id);
});

test('a link while the app runs is sent at once; Cancel spawns nothing and creates nothing, and the same link is cooled down', async (context) => {
  const run = harness(context);
  run.service.take();
  run.service.receive(link());
  await run.service.settled();
  const offer = offerOf(run.sent);
  assert.deepEqual(await run.service.answer(offer.id, 'cancel'), { kind: 'canceled' });
  assert.equal(run.gitCalls.length, 0, 'Cancel spawns no git process');
  assert.equal(fs.existsSync(run.projectsRoot), false, 'Cancel creates no folder');
  assert.equal(fs.existsSync(run.marker), false);
  run.sent.length = 0;
  run.service.receive(link());
  await run.service.settled();
  assert.deepEqual(run.sent, [{ kind: 'notice', notice: { kind: 'cooldown' } }], 'the same link right away is a toast, not the dialog');
  run.clock.now += DEEP_LINK_GATE_LIMITS.cooldownMs + 1;
  run.sent.length = 0;
  run.service.receive(link());
  await run.service.settled();
  assert.equal(offerOf(run.sent).kind, 'download', 'after the cooldown it is asked about again');
  assert.deepEqual(await run.service.answer('f'.repeat(32), 'open'), { kind: 'stale' }, 'an id main did not make is stale');
});

test('Open downloads with git alone, safely, and opens the project without running any of it', async (context) => {
  const run = harness(context);
  run.service.take();
  run.service.receive(link({ branch: 'preview', page: { kind: 'route', route: '/about' } }));
  await run.service.settled();
  const offer = offerOf(run.sent);
  const outcome = await run.service.answer(offer.id, 'open');
  const destination = path.join(run.projectsRoot, 'fernlow');
  assert.deepEqual(outcome, { kind: 'opened', choice: { kind: 'astro', projectPath: destination }, page: { kind: 'route', route: '/about' } });
  assert.ok(fs.existsSync(path.join(destination, 'src', 'pages', 'about.astro')), 'the project was downloaded');
  assert.equal(execFileSync('git', ['branch', '--show-current'], { cwd: destination, encoding: 'utf8' }).trim(), 'preview');
  assert.equal(run.gitCalls.length, 1, 'one process: the clone');
  const [call] = run.gitCalls;
  assert.ok(call !== undefined);
  assert.deepEqual(call.args, ['-c', 'core.fsmonitor=false', 'clone', '--no-recurse-submodules', '--branch', 'preview', '--', call.args[7], '.']);
  assert.equal(call.cwd, destination);
  assert.equal(call.env['GIT_ALLOW_PROTOCOL'], 'file', 'the test seam allows file: and nothing else');
  assert.equal(call.env['GIT_LFS_SKIP_SMUDGE'], '1');
  assert.equal(call.env['SSH_ASKPASS'], undefined);
  assert.equal(fs.existsSync(run.marker), false, 'the project install script did not run');
  assert.equal(fs.existsSync(path.join(destination, 'node_modules')), false, 'nothing was installed');
  assert.deepEqual(
    fs.readdirSync(path.join(destination, '.git', 'hooks')).filter((name) => !name.endsWith('.sample')),
    [],
    'no hook came with the clone',
  );
});

test('production clones allow https and ssh only, and the arguments keep every value after --', () => {
  const environment = cloneEnvironment({ PATH: '/usr/bin', SSH_ASKPASS: '/bin/askpass' }, remote, PRODUCTION_TRANSPORT);
  assert.equal(environment['GIT_ALLOW_PROTOCOL'], 'https:ssh');
  assert.equal(environment['SSH_ASKPASS'], undefined);
  assert.equal(environment['SSH_ASKPASS_REQUIRE'], 'never');
  assert.equal(environment['GIT_CONFIG_VALUE_1'], '!gh auth git-credential', 'GitHub credentials come from the GitHub CLI sign-in only');
  const other = cloneEnvironment({}, { ...remote, host: 'gitlab.com' }, PRODUCTION_TRANSPORT);
  assert.equal(other['GIT_CONFIG_COUNT'], undefined, 'other hosts keep the person’s own credential helper');
  assert.equal(PRODUCTION_TRANSPORT.url(remote), 'https://github.com/owner/fernlow.git');
  const args = cloneArguments('https://github.com/owner/fernlow.git', 'main');
  assert.equal(args.indexOf('--') < args.indexOf('https://github.com/owner/fernlow.git'), true);
  assert.throws(() => cloneArguments('--upload-pack=x', undefined), /Assertion failed: cloneArguments: the remote is never an option/);
  assert.throws(() => cloneArguments('https://x/o/n', '-x'), /Assertion failed: cloneArguments: the branch is never an option/);
});

test('a project the person already has opens without a download', async (context) => {
  const run = harness(context);
  const mine = path.join(run.root, 'Sites', 'fernlow');
  fs.mkdirSync(path.join(mine, 'src', 'pages'), { recursive: true });
  fs.writeFileSync(path.join(mine, 'astro.config.mjs'), 'export default {};\n');
  setupGit(mine, 'init', '--quiet');
  setupGit(mine, 'remote', 'add', 'origin', 'git@github.com:Owner/Fernlow.git');
  run.recents.push(path.join(run.root, 'Sites', 'unrelated'), mine);
  run.service.take();
  run.service.receive(link());
  await run.service.settled();
  const offer = offerOf(run.sent);
  assert.equal(offer.kind, 'existing');
  assert.ok(offer.kind === 'existing');
  assert.equal(offer.projectPath, mine);
  assert.deepEqual(await run.service.answer(offer.id, 'open'), { kind: 'opened', choice: { kind: 'astro', projectPath: mine } });
  assert.equal(run.gitCalls.length, 0, 'no clone');
  assert.equal(fs.existsSync(run.projectsRoot), false);
});

test('a monorepo link opens its site folder, and a folder that leads out of the download does not open', async (context) => {
  const run = harness(context);
  run.service.take();
  run.service.receive(link({ subfolder: 'apps/site' }));
  await run.service.settled();
  const site = await run.service.answer(offerOf(run.sent).id, 'open');
  assert.deepEqual(site, { kind: 'opened', choice: { kind: 'astro', projectPath: path.join(run.projectsRoot, 'fernlow', 'apps', 'site') } });
  run.sent.length = 0;
  run.service.receive(link({ subfolder: 'apps/escape' }));
  await run.service.settled();
  const offer = offerOf(run.sent);
  assert.equal(offer.kind, 'download', 'a second download goes into a new folder');
  assert.ok(offer.kind === 'download');
  assert.equal(offer.destination, path.join(run.projectsRoot, 'fernlow-2'));
  assert.deepEqual(await run.service.answer(offer.id, 'open'), { kind: 'failed', reason: 'subfolderMissing' });
});

test('a private project points at the sign-in, and the failed download leaves nothing behind', async (context) => {
  const run = harness(context, {
    runGit: async () => {
      throw Object.assign(new Error('Command failed'), {
        stderr: "remote: Repository not found.\nfatal: repository 'https://github.com/owner/fernlow.git/' not found",
      });
    },
  });
  run.service.take();
  run.service.receive(link());
  await run.service.settled();
  assert.deepEqual(await run.service.answer(offerOf(run.sent).id, 'open'), { kind: 'failed', reason: 'signInNeeded' });
  assert.deepEqual(fs.readdirSync(run.projectsRoot), [], 'the empty download folder was taken away');
});

test('links queue one deep: a newer one replaces the waiting one, and it is asked about next', async (context) => {
  const run = harness(context);
  run.service.take();
  run.service.receive(link());
  run.service.receive(link({ branch: 'one' }));
  run.service.receive(link({ branch: 'two' }));
  await run.service.settled();
  assert.deepEqual(
    run.sent.filter((message) => message.kind === 'notice'),
    [
      { kind: 'notice', notice: { kind: 'queued' } },
      { kind: 'notice', notice: { kind: 'replaced' } },
    ],
  );
  const first = offerOf(run.sent);
  assert.equal(first.kind === 'download' ? first.branch : 'none', undefined);
  run.sent.length = 0;
  await run.service.answer(first.id, 'cancel');
  await run.service.settled();
  const next = offerOf(run.sent);
  assert.equal(next.kind === 'download' ? next.branch : 'none', 'two', 'the newest waiting link is next');
  assert.equal(run.sent.length, 1, 'the replaced link never shows');
});

test('refused links are toasts; while no page listens only the newest waits; nothing is logged but the reason', async (context) => {
  const run = harness(context);
  run.service.receive('stacki://open?repo=file%3A%2F%2F%2Fetc');
  run.service.receive('stacki://open?repo=https%3A%2F%2Ftoken%40github.com%2Fo%2Fn');
  run.service.receive(buildStackiLink({ kind: 'repo', remote: { transport: 'https', host: 'git.example.com', repositoryPath: 'team/site' } }) ?? '');
  await run.service.settled();
  assert.deepEqual(run.service.take(), [{ kind: 'notice', notice: { kind: 'unknownHost', host: 'git.example.com' } }]);
  assert.ok(
    run.logs.every((line) => !line.includes('token') && !line.includes('/etc')),
    'no link text in the log',
  );
  assert.equal(run.gitCalls.length, 0);
});

test('a host the person already uses is allowed', async (context) => {
  const run = harness(context);
  const mine = path.join(run.root, 'Sites', 'work');
  fs.mkdirSync(mine, { recursive: true });
  setupGit(mine, 'init', '--quiet');
  setupGit(mine, 'remote', 'add', 'origin', 'https://git.example.com/team/other.git');
  run.recents.push(mine);
  run.service.take();
  run.service.receive(buildStackiLink({ kind: 'repo', remote: { transport: 'https', host: 'git.example.com', repositoryPath: 'team/site' } }) ?? '');
  await run.service.settled();
  assert.equal(offerOf(run.sent).kind, 'download');
});

test('a folder link offers only an existing Astro project and never creates one', async (context) => {
  const run = harness(context);
  const site = path.join(run.root, 'Sites', 'blog');
  fs.mkdirSync(path.join(site, 'src', 'pages'), { recursive: true });
  fs.writeFileSync(path.join(site, 'astro.config.mjs'), 'export default {};\n');
  run.service.take();
  run.service.receive(buildStackiLink({ kind: 'folder', folder: site }) ?? '');
  await run.service.settled();
  const offer = offerOf(run.sent);
  assert.deepEqual(offer, { kind: 'folder', id: offer.id, projectName: 'blog', projectPath: site });
  assert.deepEqual(await run.service.answer(offer.id, 'open'), { kind: 'opened', choice: { kind: 'astro', projectPath: site } });
  run.sent.length = 0;
  const missing = path.join(run.root, 'Sites', 'missing');
  run.service.receive(buildStackiLink({ kind: 'folder', folder: missing }) ?? '');
  const plain = path.join(run.root, 'Sites', 'plain');
  fs.mkdirSync(plain);
  run.service.receive(buildStackiLink({ kind: 'folder', folder: plain }) ?? '');
  await run.service.settled();
  // The second link arrived while the first was being looked into: it waited its turn.
  assert.deepEqual(run.sent, [
    { kind: 'notice', notice: { kind: 'queued' } },
    { kind: 'notice', notice: { kind: 'notProject' } },
    { kind: 'notice', notice: { kind: 'notProject' } },
  ]);
  assert.equal(fs.existsSync(missing), false, 'nothing was created');
  assert.deepEqual(fs.readdirSync(plain), []);
});
