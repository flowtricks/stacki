// Goal: formatting a file uses the project's own Prettier and lets it decide everything (its config, its
// .prettierignore, the parser for the file's name), says why when it cannot format, and never hangs or answers twice.
// Method: scratch projects written per test, with the repository's Prettier 3 linked in as the project's
// node_modules/prettier, run through formatWithProjectPrettier as the utility process runs it; then the main side,
// formatInUtilityProcess, against a stand-in child that answers, exits, answers garbage or never answers. Every reply
// passes the contract's parser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import {
  formatInUtilityProcess,
  formatWithProjectPrettier,
  parseFormatJob,
  type FormatChild,
  type FormatJob,
} from '#dist/electron/lib/codeFormat/projectPrettier.js';
import { parseCodeFormatReply, type CodeFormatReply } from '#dist/shared/ipc/codeIntel.js';

const repositoryPath = (relative: string): string => fileURLToPath(new URL(`../../../${relative}`, import.meta.url));
const PRETTIER = repositoryPath('node_modules/prettier');
const WITH_PRETTIER = '{"devDependencies":{"prettier":"^3"}}';

interface Project {
  readonly root: string;
  readonly format: (file: string, text: string) => Promise<CodeFormatReply>;
}

function project(context: TestContext, files: Readonly<Record<string, string>>, options: { readonly linked?: 'unlinked' } = {}): Project {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-format-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  if (options.linked === undefined) {
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    fs.symlinkSync(PRETTIER, path.join(root, 'node_modules', 'prettier'), 'junction');
  }
  return {
    root,
    format: async (file, text) => parseCodeFormatReply(structuredClone(await formatWithProjectPrettier({ root, file: path.join(root, file), text }))),
  };
}

test("the project's config decides how the file is written", async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER, '.prettierrc': '{"singleQuote":true,"semi":false}' });
  assert.deepEqual(await site.format('src/a.js', 'const a = "x";'), { kind: 'formatted', text: "const a = 'x'\n" });
});

test('without a config, Prettier writes its defaults', async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER });
  assert.deepEqual(await site.format('src/a.ts', "const a='x'"), { kind: 'formatted', text: 'const a = "x";\n' });
});

test('text already written as Prettier writes it is unchanged', async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER });
  assert.deepEqual(await site.format('src/a.js', 'const a = "x";\n'), { kind: 'unchanged' });
});

test('a project that does not depend on Prettier is left alone, even with one installed', async (context) => {
  const site = project(context, { 'package.json': '{"dependencies":{"astro":"*"}}' });
  assert.deepEqual(await site.format('src/a.js', 'const a="x"'), { kind: 'no-prettier' });
});

test("a workspace's site is formatted by the Prettier its root depends on, and only when the root does", async (context) => {
  const workspace = (rootManifest: string): Project =>
    project(context, { 'package.json': rootManifest, 'apps/web/package.json': '{"dependencies":{"astro":"*"}}', 'apps/web/.prettierrc': '{"semi":false}' });
  const format = async ({ root }: Project): Promise<CodeFormatReply> => {
    const member = path.join(root, 'apps', 'web');
    return parseCodeFormatReply(
      structuredClone(await formatWithProjectPrettier({ root: member, file: path.join(member, 'src', 'a.js'), text: 'const a="x"' })),
    );
  };
  const named = '{"workspaces":["apps/*"],"devDependencies":{"prettier":"^3"}}';
  assert.deepEqual(await format(workspace(named)), { kind: 'formatted', text: 'const a = "x"\n' });
  assert.deepEqual(await format(workspace('{"workspaces":["apps/*"]}')), { kind: 'no-prettier' });
});

test('a Prettier named but not installed, or a missing or broken package.json, is no Prettier', async (context) => {
  assert.deepEqual(await project(context, { 'package.json': WITH_PRETTIER }, { linked: 'unlinked' }).format('a.js', 'a'), { kind: 'no-prettier' });
  assert.deepEqual(await project(context, {}).format('a.js', 'a'), { kind: 'no-prettier' });
  assert.deepEqual(await project(context, { 'package.json': '{not json' }).format('a.js', 'a'), { kind: 'no-prettier' });
  assert.deepEqual(await project(context, { 'package.json': '["prettier"]' }).format('a.js', 'a'), { kind: 'no-prettier' });
});

test("a file the project's .prettierignore names is not formatted", async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER, '.prettierignore': 'src/generated/\n' });
  assert.deepEqual(await site.format('src/generated/a.js', 'const a="x"'), { kind: 'ignored' });
  assert.equal((await site.format('src/a.js', 'const a="x"')).kind, 'formatted', 'a file outside the ignored folder still formats');
});

test('a kind of file no parser reads is unsupported', async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER });
  assert.deepEqual(await site.format('src/notes.unknownkind', 'anything'), { kind: 'unsupported' });
});

test('text that does not parse names its line, without the code frame', async (context) => {
  const site = project(context, { 'package.json': WITH_PRETTIER });
  const reply = await site.format('src/a.js', 'const a = 1;\nconst = ;\n');
  assert.equal(reply.kind, 'syntax');
  if (reply.kind === 'syntax') {
    assert.equal(reply.line, 2);
    assert.equal(reply.message.includes('\n'), false, 'one line of message');
    assert.ok(reply.message.length > 0);
  }
});

test('a job crossing into the formatting process is checked', () => {
  const root = path.resolve(os.tmpdir(), 'site');
  const good = { root, file: path.join(root, 'src', 'a.js'), text: 'a' };
  assert.deepEqual(parseFormatJob(good), good);
  const bad: readonly unknown[] = [
    undefined,
    { ...good, root: 'site' },
    { ...good, file: path.join(root + '-other', 'a.js') },
    { ...good, file: root },
    { ...good, text: 3 },
  ];
  for (const input of bad) {
    assert.throws(() => parseFormatJob(input), Error, JSON.stringify(input)?.slice(0, 120));
  }
});

interface StandIn {
  readonly child: FormatChild;
  readonly posted: unknown[];
  readonly answer: (message: unknown) => void;
  readonly exit: () => void;
  killed: number;
}

function standIn(): { readonly utility: { readonly fork: () => FormatChild }; readonly children: StandIn[] } {
  const children: StandIn[] = [];
  return {
    children,
    utility: {
      fork: () => {
        let message: (value: unknown) => void = () => {};
        let exit: () => void = () => {};
        const posted: unknown[] = [];
        const entry: StandIn = {
          posted,
          killed: 0,
          answer: (value) => message(value),
          exit: () => exit(),
          child: {
            postMessage: (value) => void posted.push(value),
            on: (_event, listener) => {
              message = listener;
            },
            once: (_event, listener) => {
              exit = listener;
            },
            kill: () => {
              entry.killed += 1;
              return true;
            },
          },
        };
        children.push(entry);
        return entry.child;
      },
    },
  };
}

const job: FormatJob = { root: path.resolve(os.tmpdir(), 'site'), file: path.resolve(os.tmpdir(), 'site', 'a.js'), text: 'a' };

test('the process is handed the job, its answer is the reply, and it is stopped once', async () => {
  const { utility, children } = standIn();
  const pending = formatInUtilityProcess(utility, job);
  const started = children[0];
  assert.ok(started);
  assert.deepEqual(started.posted, [job]);
  started.answer({ kind: 'formatted', text: 'a;\n' });
  started.exit();
  started.answer({ kind: 'unchanged' });
  assert.deepEqual(await pending, { kind: 'formatted', text: 'a;\n' });
  assert.equal(started.killed, 1, 'a later exit or answer does not settle again');
});

test('a process that exits before it answers, or answers garbage, is a failure', async () => {
  const exited = standIn();
  const first = formatInUtilityProcess(exited.utility, job);
  exited.children[0]?.exit();
  assert.deepEqual(await first, { kind: 'failed', message: 'Prettier stopped before it answered.' });
  const garbled = standIn();
  const second = formatInUtilityProcess(garbled.utility, job);
  garbled.children[0]?.answer({ kind: 'pretty' });
  assert.deepEqual(await second, { kind: 'failed', message: 'Prettier answered with something unreadable.' });
  assert.equal(garbled.children[0]?.killed, 1);
});

test('a process that never answers is stopped at the time limit', async () => {
  const { utility, children } = standIn();
  const reply = await formatInUtilityProcess(utility, job, { timeoutMs: 20 });
  assert.equal(reply.kind, 'failed');
  assert.match(reply.kind === 'failed' ? reply.message : '', /^Prettier took longer than \d+ seconds\.$/);
  assert.equal(children[0]?.killed, 1);
  assert.throws(() => formatInUtilityProcess(utility, job, { timeoutMs: 0 }), /time limit is positive/);
});
