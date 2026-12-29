// Goal: a setup command is never a .cmd or .bat shim handed straight to the operating system (that is
// `spawn EINVAL` on current Node, CVE-2024-27980). On Windows a shim becomes the JavaScript entry it runs,
// under a real node.exe or Stacki's own binary; only when no entry exists does a quoted cmd.exe line run it,
// and that line is built from checked constants. Off Windows nothing changes.
// Methodology: the pure resolver from dist/ with an injected platform, environment and in-memory file
// system, so Windows behaviour is tested on any host. Paths are built with path.win32, never the host's path.
// The negative space is covered on purpose: npm missing, unsafe characters in a shim path, an entry that
// tries to leave node_modules, and arguments outside the safe alphabet. Claude Code's shim is covered for each package
// manager, with the program, the placeholder and the older script behind it; one case starts a real program, on Windows only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  describeAttempt,
  nodeMissingMessage,
  realFileSystem,
  resolveWindowsCommand,
  runnableCli,
  type CommandFileSystem,
  type ResolveOptions,
} from '#dist/electron/handlers/ai/windowsCommand.js';

const win = path.win32;

/** What `claude.exe` holds until the package's install script replaces it (2.1.358's own first line). */
const PLACEHOLDER = 'echo "Error: claude native binary not installed." >&2';

function fakeFileSystem(files: Readonly<Record<string, string>>, links: Readonly<Record<string, string>> = {}): CommandFileSystem {
  const lower = new Map(Object.entries(files).map(([file, text]) => [file.toLowerCase(), text]));
  return {
    fileExists: (file) => lower.has(file.toLowerCase()),
    readText: (file) => lower.get(file.toLowerCase()),
    listDirectory: (directory) => {
      const prefix = `${directory.toLowerCase()}\\`;
      const names = new Set<string>();
      for (const file of Object.keys(files)) {
        if (file.toLowerCase().startsWith(prefix)) {
          names.add(file.slice(prefix.length).split('\\')[0] ?? '');
        }
      }
      return [...names];
    },
    // A file is a program unless its text is the placeholder an npm package leaves when its install script did not run.
    isProgram: (file) => lower.has(file.toLowerCase()) && lower.get(file.toLowerCase()) !== PLACEHOLDER,
    realPath: (file) => links[file] ?? file,
  };
}

function windows(files: Readonly<Record<string, string>>, environment: Record<string, string> = {}, platform: NodeJS.Platform = 'win32'): ResolveOptions {
  return {
    platform,
    environment: { Path: 'C:\\Windows\\System32;C:\\Program Files\\nodejs', ...environment },
    home: 'C:\\Users\\Ada',
    execPath: 'C:\\Program Files\\Stacki\\Stacki.exe',
    fileSystem: fakeFileSystem(files),
  };
}

const NPM_ARGS = ['install', '--global', '@openai/codex'] as const;
const NODE_DIRECTORY = 'C:\\Program Files\\nodejs';
const NPM_FILES = {
  [win.join(NODE_DIRECTORY, 'npm.cmd')]: '@ECHO OFF',
  [win.join(NODE_DIRECTORY, 'node.exe')]: '',
  [win.join(NODE_DIRECTORY, 'node_modules', 'npm', 'bin', 'npm-cli.js')]: '',
};

test('npm.cmd on Windows runs npm-cli.js under the node.exe beside it, with no shim and no shell', () => {
  const result = resolveWindowsCommand({ command: 'npm.cmd', args: NPM_ARGS }, windows(NPM_FILES));
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.value.command.command, win.join(NODE_DIRECTORY, 'node.exe'));
  assert.deepEqual(result.value.command.args, [win.join(NODE_DIRECTORY, 'node_modules', 'npm', 'bin', 'npm-cli.js'), ...NPM_ARGS]);
  assert.equal(result.value.command.argumentStyle, undefined);
  assert.deepEqual(result.value.environment, {});
  assert.doesNotMatch(result.value.command.command, /\.(cmd|bat)$/i);
});

test('a bare npm is found on PATH through PATHEXT, whatever the case of Path and PATHEXT', () => {
  const result = resolveWindowsCommand({ command: 'npm', args: NPM_ARGS }, windows(NPM_FILES, { PATHEXT: '.EXE;.CMD' }));
  assert.equal(result.ok && result.value.command.args[0], win.join(NODE_DIRECTORY, 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  const lowerCase = resolveWindowsCommand(
    { command: 'npm', args: NPM_ARGS },
    { ...windows(NPM_FILES), environment: { PATH: NODE_DIRECTORY, pathext: '.cmd' } },
  );
  assert.equal(lowerCase.ok, true);
});

test('npm in a user folder with spaces and non-ASCII characters stays whole arguments', () => {
  const folder = 'C:\\Users\\Zoë Müller\\Node Tools';
  const files = {
    [win.join(folder, 'npm.cmd')]: '',
    [win.join(folder, 'node.exe')]: '',
    [win.join(folder, 'node_modules', 'npm', 'bin', 'npm-cli.js')]: '',
  };
  const result = resolveWindowsCommand({ command: 'npm.cmd', args: NPM_ARGS }, windows(files, { Path: `"${folder}"` }));
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.value.command.command, win.join(folder, 'node.exe'));
  assert.equal(result.value.command.args[0], win.join(folder, 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  assert.match(result.value.description, /^"C:\\Users\\Zoë Müller\\Node Tools\\node\.exe" "/);
});

test('npm that is not on PATH is still found in Node’s install folder and in the user’s npm prefix', () => {
  const result = resolveWindowsCommand({ command: 'npm.cmd', args: NPM_ARGS }, windows(NPM_FILES, { Path: 'C:\\Windows\\System32' }));
  assert.equal(result.ok, true);
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const codex = resolveWindowsCommand(
    { command: 'codex.cmd', args: ['login', 'status'] },
    windows(
      {
        [win.join(prefix, 'codex.cmd')]: '"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
        [win.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')]: '',
        [win.join(NODE_DIRECTORY, 'node.exe')]: '',
      },
      { Path: 'C:\\Windows\\System32' },
    ),
  );
  assert.equal(codex.ok && codex.value.command.command, win.join(NODE_DIRECTORY, 'node.exe'));
  assert.equal(codex.ok && codex.value.command.args[0], win.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
});

test('a codex.cmd shim runs the entry its own text names, and an absolute shim path works too', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'codex.cmd');
  const entry = win.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'custom.js');
  const files = { [shim]: '"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\custom.js" %*', [entry]: '', [win.join(NODE_DIRECTORY, 'node.exe')]: '' };
  const result = resolveWindowsCommand({ command: shim, args: ['login'] }, windows(files));
  assert.deepEqual(result.ok && result.value.command.args, [entry, 'login']);
});

test('opencode.cmd runs its extension-less entry as Node, so a PATH without node cannot stop it ("operable program or batch file")', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'opencode.cmd');
  const entry = win.join(prefix, 'node_modules', 'opencode-ai', 'bin', 'opencode');
  const files = { [shim]: '"%_prog%"  "%dp0%\\node_modules\\opencode-ai\\bin\\opencode" %*', [entry]: '' };
  const result = resolveWindowsCommand({ command: 'opencode', args: ['acp'] }, windows(files, { Path: prefix }));
  assert.equal(result.ok && result.value.command.command, 'C:\\Program Files\\Stacki\\Stacki.exe');
  assert.deepEqual(result.ok && result.value.command.args, [entry, 'acp']);
  assert.deepEqual(result.ok && result.value.environment, { ELECTRON_RUN_AS_NODE: '1' });
});

test('a shim that runs a native .exe starts that program directly, never through cmd.exe (issue 137)', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'opencode.cmd');
  const program = win.join(prefix, 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
  const files = { [shim]: '"%dp0%\\node_modules\\@opencode\\cli\\bin\\opencode.exe"   %*', [program]: '' };
  const result = resolveWindowsCommand({ command: 'opencode', args: ['acp'] }, windows(files, { Path: prefix }));
  assert.equal(result.ok && result.value.command.command, program);
  assert.deepEqual(result.ok && result.value.command.args, ['acp']);
  assert.equal(result.ok && result.value.command.argumentStyle, undefined);
});

test('a shim naming an .exe outside its own node_modules is not followed', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'opencode.cmd');
  const outside = win.join(prefix, 'elsewhere', 'opencode.exe');
  const files = { [shim]: '"%dp0%\\..\\elsewhere\\opencode.exe" %*', [outside]: '' };
  const result = resolveWindowsCommand({ command: 'opencode', args: ['acp'] }, windows(files, { Path: prefix }));
  assert.equal(result.ok && result.value.command.argumentStyle, 'verbatim');
});

test('with no node.exe anywhere, Stacki’s own binary runs the entry as Node', () => {
  const files = { [win.join(NODE_DIRECTORY, 'npm.cmd')]: '', [win.join(NODE_DIRECTORY, 'node_modules', 'npm', 'bin', 'npm-cli.js')]: '' };
  const result = resolveWindowsCommand({ command: 'npm.cmd', args: NPM_ARGS }, windows(files));
  assert.equal(result.ok && result.value.command.command, 'C:\\Program Files\\Stacki\\Stacki.exe');
  assert.deepEqual(result.ok && result.value.environment, { ELECTRON_RUN_AS_NODE: '1' });
  assert.match(result.ok ? result.value.description : '', /^ELECTRON_RUN_AS_NODE=1 /);
});

test('a real .exe is started as it is, and powershell.exe is left alone', () => {
  const exe = resolveWindowsCommand({ command: 'C:\\Users\\Ada\\.local\\bin\\claude.exe', args: ['auth', 'status'] }, windows({}));
  assert.deepEqual(exe.ok && exe.value.command, { command: 'C:\\Users\\Ada\\.local\\bin\\claude.exe', args: ['auth', 'status'] });
  const shell = resolveWindowsCommand({ command: 'powershell.exe', args: ['-NoProfile'] }, windows({}));
  assert.equal(shell.ok && shell.value.command.command, 'powershell.exe');
  const onPath = resolveWindowsCommand({ command: 'codex', args: ['login'] }, windows({ 'C:\\Program Files\\nodejs\\codex.exe': '' }));
  assert.equal(onPath.ok && onPath.value.command.command, 'C:\\Program Files\\nodejs\\codex.exe');
});

test('missing npm is a sentence with the Node.js download, and nothing is started', () => {
  const result = resolveWindowsCommand({ command: 'npm.cmd', args: NPM_ARGS }, windows({}));
  assert.deepEqual(result, { ok: false, error: nodeMissingMessage('npm') });
  assert.match(nodeMissingMessage('npm'), /https:\/\/nodejs\.org/);
  const other = resolveWindowsCommand({ command: 'codex.cmd', args: ['login'] }, windows({}));
  assert.equal(other.ok, false);
  const absent = resolveWindowsCommand({ command: 'C:\\gone\\npm.cmd', args: NPM_ARGS }, windows(NPM_FILES));
  assert.equal(absent.ok, false);
});

test('with no entry to run, the shim goes through cmd.exe /d /s /c with one verbatim, quoted line', () => {
  const folder = 'C:\\Users\\Ada Lovelace\\bin';
  const shim = win.join(folder, 'codex.cmd');
  const result = resolveWindowsCommand(
    { command: shim, args: ['login', 'status'] },
    windows({ [shim]: 'unreadable shim' }, { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.value.command.command, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(result.value.command.argumentStyle, 'verbatim');
  assert.deepEqual(result.value.command.args, ['/d', '/s', '/c', '""C:\\Users\\Ada Lovelace\\bin\\codex.cmd" login status"']);
});

test('the cmd.exe fallback finds the system cmd.exe without ComSpec, and ignores a ComSpec that is not a drive path', () => {
  const shim = 'C:\\tools\\codex.cmd';
  const withRoot = resolveWindowsCommand({ command: shim, args: ['login'] }, windows({ [shim]: '' }, { SystemRoot: 'C:\\Windows' }));
  assert.equal(withRoot.ok && withRoot.value.command.command, 'C:\\Windows\\System32\\cmd.exe');
  const hostile = resolveWindowsCommand({ command: shim, args: ['login'] }, windows({ [shim]: '' }, { ComSpec: 'cmd.exe & calc' }));
  assert.equal(hostile.ok && hostile.value.command.command, 'cmd.exe');
});

test('the cmd.exe fallback refuses a shim path cmd.exe would read as syntax', () => {
  for (const unsafe of ['C:\\100%\\codex.cmd', 'C:\\a"b\\codex.cmd', 'C:\\hello!\\codex.cmd']) {
    const result = resolveWindowsCommand({ command: unsafe, args: ['login'] }, windows({ [unsafe]: '' }));
    assert.equal(result.ok, false, unsafe);
  }
  const quoted = resolveWindowsCommand({ command: 'C:\\R&D ^team\\codex.cmd', args: ['login'] }, windows({ 'C:\\R&D ^team\\codex.cmd': '' }));
  assert.equal(quoted.ok, true, 'ampersand and caret are literal inside quotes');
});

test('the cmd.exe fallback asserts that arguments are safe constants', () => {
  const shim = 'C:\\tools\\codex.cmd';
  assert.throws(() => resolveWindowsCommand({ command: shim, args: ['login & calc'] }, windows({ [shim]: '' })), /safe constant argument/);
  assert.throws(() => resolveWindowsCommand({ command: shim, args: ['"'] }, windows({ [shim]: '' })), /safe constant argument/);
});

test('an entry named by a shim cannot leave the shim’s node_modules', () => {
  const shim = 'C:\\tools\\codex.cmd';
  const files = { [shim]: '"%dp0%\\..\\evil\\run.js"', 'C:\\evil\\run.js': '', 'C:\\tools\\evil\\run.js': '' };
  const result = resolveWindowsCommand({ command: shim, args: ['login'] }, windows(files));
  assert.equal(result.ok && result.value.command.argumentStyle, 'verbatim');
  const sibling = { [shim]: '"%dp0%\\bin\\run.js"', 'C:\\tools\\bin\\run.js': '' };
  const second = resolveWindowsCommand({ command: shim, args: ['login'] }, windows(sibling));
  assert.equal(second.ok && second.value.command.argumentStyle, 'verbatim');
});

test('off Windows nothing changes: npm, the CLI path and the arguments pass through', () => {
  for (const platform of ['darwin', 'linux'] as const) {
    const command = { command: 'npm', args: ['install', '--global', '--prefix', '/Users/ada/.local', '@openai/codex'] };
    const result = resolveWindowsCommand(command, windows({}, {}, platform));
    assert.deepEqual(result.ok && result.value.command, command);
    assert.deepEqual(result.ok && result.value.environment, {});
    for (const cli of ['/usr/local/bin/codex', '/usr/local/bin/claude', 'C:\\x\\codex.cmd', 'C:\\x\\claude.cmd']) {
      assert.deepEqual(runnableCli(cli, windows({}, {}, platform)), { file: cli });
    }
  }
});

test('runnableCli prefers the native codex.exe inside the package, else keeps the shim or the .exe', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'codex.cmd');
  const native = win.join(
    prefix,
    'node_modules',
    '@openai',
    'codex',
    'node_modules',
    '@openai',
    'codex-win32-x64',
    'vendor',
    'x86_64-pc-windows-msvc',
    'codex',
    'codex.exe',
  );
  assert.deepEqual(runnableCli(shim, windows({ [native]: '' })), { file: native });
  assert.deepEqual(runnableCli(shim, windows({})), { file: shim }, 'its adapter starts a shim itself');
  assert.deepEqual(runnableCli('C:\\bin\\codex.exe', windows({ [native]: '' })), { file: 'C:\\bin\\codex.exe' });
});

// Claude Code's shim (flowtricks/stacki#189). The shim texts are what each package manager writes: npm's cmd-shim run on
// the published 2.1.358 and 2.1.112 packages, pnpm's and Yarn's as their shim writers build them, Volta's as it ships.
const CLAUDE_PACKAGE = 'node_modules\\@anthropic-ai\\claude-code';
const NPM_HEAD = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n';
const NPM_NATIVE_SHIM = `${NPM_HEAD}"%dp0%\\${CLAUDE_PACKAGE}\\bin\\claude.exe"   %*\r\n`;
const NPM_SCRIPT_SHIM =
  `${NPM_HEAD}\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n\r\n` +
  `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${CLAUDE_PACKAGE}\\cli.js" %*\r\n`;
const pnpmShim = (target: string): string =>
  `@SETLOCAL\r\n@IF NOT DEFINED NODE_PATH (\r\n  @SET "NODE_PATH=C:\\pnpm\\x\\node_modules"\r\n)\r\n@"${target}"   %*\r\n`;

test('claude.cmd from npm becomes the claude.exe it runs, in a folder with spaces and non-ASCII characters too', () => {
  for (const prefix of ['C:\\Users\\Ada\\AppData\\Roaming\\npm', 'C:\\Users\\Zoë Müller\\Node Tools', 'C:\\nvm4w\\v24.11.0']) {
    const shim = win.join(prefix, 'claude.cmd');
    const program = win.join(prefix, CLAUDE_PACKAGE, 'bin', 'claude.exe');
    const options = windows({ [shim]: NPM_NATIVE_SHIM, [program]: 'MZ' });
    assert.deepEqual(runnableCli(shim, options), { file: program });
    // The status, sign-in and sign-out commands start the same program, with no cmd.exe between.
    const status = resolveWindowsCommand({ command: shim, args: ['auth', 'status'] }, options);
    assert.deepEqual(status.ok && status.value.command, { command: program, args: ['auth', 'status'] });
    assert.deepEqual(runnableCli(shim, windows({ [shim]: '', [program]: 'MZ' })), { file: program }, 'npm’s known place, when the shim says nothing');
  }
});

test('a claude.exe that is still the placeholder gives way to the platform package’s own program', () => {
  const prefix = 'C:\\Users\\Ada\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'claude.cmd');
  const folder = win.join(prefix, CLAUDE_PACKAGE);
  const files = { [shim]: NPM_NATIVE_SHIM, [win.join(folder, 'bin', 'claude.exe')]: PLACEHOLDER };
  const platformProgram = (architecture: string) => win.join(folder, 'node_modules', '@anthropic-ai', `claude-code-win32-${architecture}`, 'claude.exe');
  const [arm, intel] = [platformProgram('arm64'), platformProgram('x64')];
  assert.deepEqual(runnableCli(shim, windows({ ...files, [arm]: 'MZ' })), { file: arm });
  assert.deepEqual(runnableCli(shim, windows({ ...files, [arm]: 'MZ', [intel]: 'MZ' })), { file: intel }, 'the one every Windows runs');
  const status = resolveWindowsCommand({ command: shim, args: ['auth', 'status'] }, windows({ ...files, [intel]: 'MZ' }));
  assert.equal(status.ok && status.value.command.command, intel);
  assert.equal(runnableCli(shim, windows(files)), undefined, 'with no platform package nothing can start');
});

test('an older Claude Code (cli.js) runs on Node: the script, and the folder of the node.exe the adapter needs', () => {
  const prefix = 'C:\\Users\\Ada Lovelace\\AppData\\Roaming\\npm';
  const shim = win.join(prefix, 'claude.cmd');
  const script = win.join(prefix, CLAUDE_PACKAGE, 'cli.js');
  const files = { [shim]: NPM_SCRIPT_SHIM, [script]: '#!/usr/bin/env node' };
  const withNode = windows({ ...files, [win.join(NODE_DIRECTORY, 'node.exe')]: '' });
  assert.deepEqual(runnableCli(shim, withNode), { file: script, nodeDirectory: NODE_DIRECTORY });
  const status = resolveWindowsCommand({ command: shim, args: ['auth', 'status'] }, withNode);
  assert.deepEqual(status.ok && status.value.command, { command: win.join(NODE_DIRECTORY, 'node.exe'), args: [script, 'auth', 'status'] });
  assert.equal(runnableCli(shim, windows(files)), undefined, 'without Node the adapter could not start it');
});

test('claude.cmd from pnpm, Yarn, Volta and the old local install leads to its package', () => {
  const local = 'C:\\Users\\Ada\\AppData\\Local';
  const pnpm = win.join(local, 'pnpm', 'global', 'v11', 'ab12');
  const cases: readonly (readonly [label: string, shim: string, text: string, root: string])[] = [
    ['pnpm', win.join(local, 'pnpm', 'bin', 'claude.cmd'), pnpmShim(`%~dp0\\..\\global\\v11\\ab12\\${CLAUDE_PACKAGE}\\bin\\claude.exe`), pnpm],
    [
      'pnpm on another drive',
      win.join(local, 'pnpm', 'claude.cmd'),
      pnpmShim(`D:\\pnpm\\global\\5\\${CLAUDE_PACKAGE}\\bin\\claude.exe`),
      'D:\\pnpm\\global\\5',
    ],
    [
      'Yarn',
      win.join(local, 'Yarn', 'bin', 'claude.cmd'),
      '@"%~dp0\\..\\Data\\global\\node_modules\\.bin\\claude.cmd"   %*\r\n',
      win.join(local, 'Yarn', 'Data', 'global'),
    ],
    [
      'Volta',
      win.join(local, 'Volta', 'bin', 'claude.cmd'),
      '@echo off\r\nvolta run %~n0 %*\r\n',
      win.join(local, 'Volta', 'tools', 'image', 'packages', '@anthropic-ai', 'claude-code'),
    ],
    [
      '~/.claude/local',
      'C:\\Users\\Ada\\.claude\\local\\node_modules\\.bin\\claude.cmd',
      `${NPM_HEAD}"%dp0%\\..\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n`,
      'C:\\Users\\Ada\\.claude\\local',
    ],
  ];
  for (const [label, shim, text, root] of cases) {
    const program = win.join(root, CLAUDE_PACKAGE, 'bin', 'claude.exe');
    assert.deepEqual(runnableCli(shim, windows({ [shim]: text, [program]: 'MZ' })), { file: program }, label);
  }
});

test('pnpm skips install scripts: the program is found beside the real folder its link leads to', () => {
  const root = 'C:\\Users\\Ada\\AppData\\Local\\pnpm';
  const shim = win.join(root, 'claude.cmd');
  const link = win.join(root, 'global', '5', CLAUDE_PACKAGE);
  const scope = win.join(root, 'global', '5', '.pnpm', '@anthropic-ai+claude-code@2.1.358', 'node_modules', '@anthropic-ai');
  const program = win.join(scope, 'claude-code-win32-x64', 'claude.exe');
  const files = {
    [shim]: pnpmShim(`%~dp0\\global\\5\\${CLAUDE_PACKAGE}\\bin\\claude.exe`),
    [win.join(link, 'bin', 'claude.exe')]: PLACEHOLDER,
    [program]: 'MZ',
  };
  const options = { ...windows(files), fileSystem: fakeFileSystem(files, { [link]: win.join(scope, 'claude-code') }) };
  assert.deepEqual(runnableCli(shim, options), { file: program });
});

test('a claude.cmd is never followed outside a Claude Code package, and one with nothing behind it starts nothing', () => {
  const shim = 'C:\\tools\\claude.cmd';
  const elsewhere = { [shim]: '@"%~dp0\\..\\other\\claude.exe" %*\r\n@"C:\\evil\\claude.exe" %*', 'C:\\other\\claude.exe': 'MZ', 'C:\\evil\\claude.exe': 'MZ' };
  assert.equal(runnableCli(shim, windows(elsewhere)), undefined);
  assert.equal(runnableCli(shim, windows({ [shim]: NPM_NATIVE_SHIM })), undefined);
  const native = 'C:\\Users\\Ada\\.local\\bin\\claude.exe';
  assert.deepEqual(runnableCli(native, windows({})), { file: native }, 'the native installer’s program is handed over as it is');
});

test('realFileSystem tells a Windows program from text by its first bytes, and a missing file is neither', (context) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-windows-command-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const disk = realFileSystem(fs);
  const files = { 'program.exe': 'MZ\u0090', 'placeholder.exe': PLACEHOLDER, 'empty.exe': '', 'short.exe': 'M' };
  const answers = Object.entries(files).map(([name, text]) => {
    fs.writeFileSync(path.join(folder, name), text, 'latin1');
    return disk.isProgram(path.join(folder, name));
  });
  assert.deepEqual(answers, [true, false, false, false]);
  assert.equal(disk.isProgram(path.join(folder, 'missing.exe')), false);
  assert.equal(disk.realPath(path.join(folder, 'missing.exe')), undefined);
  assert.equal(disk.realPath(folder), fs.realpathSync(folder));
});

// Only Windows refuses a .cmd without a shell, so only Windows can prove the start itself: a copy of Node stands in for
// claude.exe behind npm's own shim, and is started the way the adapter's SDK does.
test(
  'on Windows, the program found behind a real claude.cmd starts with no shell',
  { skip: process.platform === 'win32' ? false : 'only Windows runs .cmd shims' },
  (context) => {
    const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki claude Zoë-'));
    // More tries than elsewhere: Windows can hold a program that just ran for seconds (a virus scan of the 80 MB copy).
    context.after(() => fs.rmSync(prefix, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    const shim = path.join(prefix, 'claude.cmd');
    const program = path.join(prefix, CLAUDE_PACKAGE, 'bin', 'claude.exe');
    fs.mkdirSync(path.dirname(program), { recursive: true });
    fs.writeFileSync(shim, NPM_NATIVE_SHIM);
    fs.copyFileSync(process.execPath, program);
    const refused = spawnSync(shim, ['--version'], { encoding: 'utf8' });
    assert.ok(refused.error !== undefined, 'the shim itself is refused, which is the reported failure');
    const found = runnableCli(shim, { platform: 'win32', environment: process.env, home: os.homedir(), fileSystem: realFileSystem(fs) });
    assert.deepEqual(found, { file: program });
    const started = spawnSync(program, ['--version'], { encoding: 'utf8' });
    assert.equal(started.error, undefined);
    assert.equal(started.stdout.trim(), process.version);
  },
);

test('describeAttempt names the platform and the command for Details', () => {
  assert.equal(describeAttempt('win32', 'x64', 'node.exe npm-cli.js install'), 'Platform: win32 x64\nTried: node.exe npm-cli.js install');
  assert.throws(() => describeAttempt('win32', 'x64', ''), /a command was tried/);
});
