// Goal: the guided setup takes a designer from "not installed" to "ready" by
// buttons, driving only the agent's own CLI: install runs the official
// installer and re-detects; sign-in runs the CLI's login in a terminal, opens
// the first sign-in page it prints on the provider's own hosts (never another
// address), shows a code field when the CLI asks for one and types the code in,
// and ends ready, failed, cancelled or timed out; sign-out runs the CLI's
// logout. A sign-in is never an endless wait: every way it can stall (the CLI
// exits without signing in, prints no page, exits with an error while the CLI
// still reports an old sign-in, or is simply never finished) ends in a failed
// state that carries the CLI's words, with links and tokens left out. The status readers understand what each CLI prints.
// The page opened is always the whole address (issue 123): however the terminal's reads split it or its lines wrap it,
// and an address that stays unfinished is never opened; the sign-in fails with what to do instead.
// Methodology: AgentSetup from dist/ with an in-process fake CLI behind both
// process seams (pipe and terminal), a temporary PATH holding a fake `claude`
// and `codex`, and the pure readers on recorded-style outputs.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mock, test } from 'node:test';
import {
  AgentSetup,
  asksForCode,
  readClaudeStatus,
  readCodexStatus,
  redactSignInOutput,
  SETUP_LIMITS,
  signInStartFailure,
  signInStopped,
} from '#dist/electron/handlers/ai/agentSetup.js';
import { stripTerminalCodes } from '#dist/electron/handlers/ai/terminalText.js';
import type { SetupState } from '#dist/shared/ipc/aiChat.js';

interface FakeProcess {
  readonly command: string;
  readonly args: readonly string[];
  readonly written: string[];
  emit: (text: string) => void;
  exit: (code: number) => void;
  killed: boolean;
}

/** The fields of `claude auth status` that make a sign-in a subscription. */
const SUBSCRIPTION = { authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max' } as const;

function fakeCli(script: (process: FakeProcess) => void) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-ai-setup-'));
  const started: FakeProcess[] = [];
  const make = (command: { command: string; args: readonly string[] }) => {
    let data: (text: string) => void = () => undefined;
    let done: (code: number) => void = () => undefined;
    // Claude's commands begin with the settings that switch other billing routes off (claudeSubscriptionOnly.test.ts); the
    // scripts here read the command after them.
    const flagged = command.args[0] === '--settings';
    const process: FakeProcess = {
      command: command.command,
      args: flagged ? command.args.slice(2) : command.args,
      written: [],
      emit: (text) => data(text),
      exit: (code) => done(code),
      killed: false,
    };
    started.push(process);
    setImmediate(() => script(process));
    return {
      onData: (listener: (text: string) => void) => {
        data = listener;
      },
      onExit: (listener: (code: number) => void) => {
        done = listener;
      },
      write: (text: string) => process.written.push(text),
      kill: () => {
        process.killed = true;
      },
    };
  };
  const states: SetupState[] = [];
  const opened: string[] = [];
  const lines: string[] = [];
  const setup = new AgentSetup({
    environment: () => ({ PATH: bin }),
    openExternal: (url: string) => opened.push(url),
    publish: (state: SetupState) => states.push(state),
    log: (line: string) => lines.push(line),
    spawnPipe: make,
    spawnTerminal: async (command: { command: string; args: readonly string[] }) => make(command),
    home: bin,
    platform: 'darwin',
    // The fake CLI is a real file in a real folder, so it is found by the host's own PATH rules (an .exe on Windows).
    cliPlatform: process.platform,
  });
  const install = (name: string) => fs.writeFileSync(path.join(bin, process.platform === 'win32' ? `${name}.exe` : name), '#!/bin/sh\n', { mode: 0o755 });
  return { bin, setup, started, states, opened, lines, install };
}

/**
 * What `claude auth login` prints on macOS (CLI 2.1.322), recorded in a 120-column pseudo-terminal: the page as an OSC 8
 * link and as visible text, then the code prompt. The challenge and state are stand-ins.
 */
const CLAUDE_PAGE =
  'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code' +
  '&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=org%3Acreate_api_key+user%3Aprofile+user%3Ainference' +
  '&code_challenge=CHALLENGE&code_challenge_method=S256&state=SECRETSTATE';
const CLAUDE_LOGIN_OUTPUT = [
  "Opening browser to sign in…\r\nIf the browser didn't open, visit: ",
  `\x1b]8;;${CLAUDE_PAGE}\x07`,
  `\x1b[94m${CLAUDE_PAGE}\x1b[39m\x1b]8;;\x07`,
  '\r\nPaste code here if prompted > ',
];
/** A Codex sign-in page with every parameter an OAuth request needs. */
const CODEX_PAGE =
  'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_abc&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&code_challenge=C&state=1';

const until = async (label: string, condition: () => boolean) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${label}`);
};

test('not installed → installing → signed out, by the official installer', async () => {
  let signedIn = false;
  const cli = fakeCli((process) => {
    if (process.command === '/bin/bash') {
      cli.install('claude');
      process.emit('Installing Claude Code…\n');
      process.exit(0);
    } else if (process.args.join(' ') === 'auth status') {
      process.emit(JSON.stringify({ ...SUBSCRIPTION, loggedIn: signedIn, email: 'designer@example.com', orgName: 'Acme Studio' }));
      process.exit(signedIn ? 0 : 1);
    }
  });
  assert.equal((await cli.setup.act('claude', { kind: 'detect' })).step, 'missing');
  const installed = await cli.setup.act('claude', { kind: 'install' });
  assert.equal(installed.step, 'signed-out');
  assert.deepEqual(
    cli.states.map((state) => state.step),
    ['missing', 'installing', 'signed-out'],
  );
  assert.deepEqual(cli.started.find((process) => process.command === '/bin/bash')?.args, ['-c', 'curl -fsSL https://claude.ai/install.sh | bash']);
  signedIn = true;
  assert.deepEqual(await cli.setup.act('claude', { kind: 'detect' }), {
    agent: 'claude',
    step: 'ready',
    account: { name: 'Acme Studio', plan: 'Max', email: 'designer@example.com', source: 'account' },
  });
});

test('a failed install says why, keeps the details, and never asks for a password', async () => {
  const cli = fakeCli((process) => {
    process.emit('npm ERR! code EACCES\nnpm ERR! permission denied\n');
    process.exit(243);
  });
  const failed = await cli.setup.act('codex', { kind: 'install' });
  assert.ok(failed.step === 'failed');
  assert.equal(failed.during, 'install');
  assert.match(failed.message, /Copy details/);
  assert.match(failed.details, /EACCES/);
  const npm = cli.started[0];
  assert.deepEqual([npm?.command, ...(npm?.args ?? [])], ['npm', 'install', '--global', '--prefix', path.join(cli.bin, '.local'), '@openai/codex']);
});

test('sign-in opens the provider’s page, takes a pasted code, and ends ready', async () => {
  let signedIn = false;
  let login: FakeProcess | undefined;
  const cli = fakeCli((process) => {
    if (process.args[0] === 'login' && process.args.length === 1) {
      login = process;
      process.emit('\x1b[1mVisit https://evil.example.com/steal first\x1b[0m\n');
      process.emit(`Open ${CODEX_PAGE} to sign in.\n`);
      process.emit('Paste the authorization code here: ');
    } else if (process.args.join(' ') === 'login status') {
      process.emit(signedIn ? 'Logged in using ChatGPT\n' : 'Not logged in\n');
      process.exit(signedIn ? 0 : 1);
    }
  });
  cli.install('codex');
  assert.equal((await cli.setup.act('codex', { kind: 'detect' })).step, 'signed-out');
  assert.equal((await cli.setup.act('codex', { kind: 'signIn' })).step, 'signing-in');
  await until('the code prompt', () => cli.states.some((state) => state.step === 'signing-in' && state.needsCode));
  assert.deepEqual(cli.opened, [CODEX_PAGE], 'only the provider’s own page opens, once');
  const asked = cli.states.at(-1);
  assert.ok(asked?.step === 'signing-in');
  assert.equal(asked.url, CODEX_PAGE);
  await cli.setup.act('codex', { kind: 'code', code: 'ABC-123' });
  assert.deepEqual(login?.written, ['ABC-123\r']);
  signedIn = true;
  login?.exit(0);
  await until('ready', () => cli.states.at(-1)?.step === 'ready');
  assert.deepEqual(cli.states.at(-1), { agent: 'codex', step: 'ready', account: { name: undefined, plan: undefined, email: undefined, source: 'account' } });
});

test('cancel stops the sign-in; a sign-in that ends signed out is a failure with details; sign-out runs logout', async () => {
  let signedIn = false;
  const cli = fakeCli((process) => {
    if (process.args.join(' ') === 'auth login --claudeai') {
      process.emit(`Opening ${CLAUDE_PAGE} in your browser\n`);
      if (process.written.length === 0 && cli.started.filter((other) => other.args[1] === 'login').length === 2) {
        process.emit('Login failed: denied\n');
        process.exit(1);
      }
    } else if (process.args.join(' ') === 'auth status') {
      process.emit(JSON.stringify({ ...SUBSCRIPTION, loggedIn: signedIn }));
      process.exit(0);
    } else if (process.args.join(' ') === 'auth logout') {
      signedIn = false;
      process.exit(0);
    }
  });
  cli.install('claude');
  await cli.setup.act('claude', { kind: 'signIn' });
  await until('the page', () => cli.opened.length === 1);
  const cancelled = await cli.setup.act('claude', { kind: 'cancel' });
  assert.equal(cancelled.step, 'signed-out');
  assert.equal(cli.started.find((process) => process.args[1] === 'login')?.killed, true);
  await cli.setup.act('claude', { kind: 'signIn' });
  await until('the failure', () => cli.states.at(-1)?.step === 'failed');
  const failed = cli.states.at(-1);
  assert.ok(failed?.step === 'failed');
  assert.equal(failed.during, 'sign-in');
  assert.match(failed.details, /denied/);
  signedIn = true;
  assert.equal((await cli.setup.act('claude', { kind: 'signOut' })).step, 'signed-out');
});

test('the readers: code prompts, terminal codes and each CLI’s status (sign-in addresses: signInLink.test.ts)', () => {
  assert.ok(asksForCode('Paste code here if prompted >'));
  assert.ok(asksForCode('Enter the authorization code:'));
  assert.ok(!asksForCode('Signing in… waiting for the browser'));
  assert.equal(stripTerminalCodes('\x1b[2K\x1b[1mBold\x1b[0m\x1b]0;title\x07'), 'Bold');
  const none = { name: undefined, plan: undefined, email: undefined, source: 'account' };
  const claude = (stdout: string, exitCode: number) => readClaudeStatus({ stdout, stderr: '', exitCode });
  const subscribed = (fields: Readonly<Record<string, string>>) => claude(JSON.stringify({ ...SUBSCRIPTION, loggedIn: true, ...fields }), 0);
  // A personal account's organisation is named after its email: that is no display name.
  assert.deepEqual(subscribed({ email: 'a@b.c', orgName: "a@b.c's Organization", subscriptionType: 'team' }), {
    kind: 'signed-in',
    account: { name: undefined, plan: 'Team', email: 'a@b.c', source: 'account' },
  });
  assert.deepEqual(subscribed({ orgName: 'Timothy Ricks' }), {
    kind: 'signed-in',
    account: { name: 'Timothy Ricks', plan: 'Max', email: undefined, source: 'account' },
  });
  assert.deepEqual(claude('{"loggedIn":false}', 1), { kind: 'signed-out' });
  assert.deepEqual(claude('not json', 0), { kind: 'unreadable' });
  assert.deepEqual(readCodexStatus({ stdout: '', stderr: 'Logged in using ChatGPT\n', exitCode: 0 }), { kind: 'signed-in', account: none });
  assert.deepEqual(readCodexStatus({ stdout: '', stderr: 'Not logged in\n', exitCode: 1 }), { kind: 'signed-out' });
});

function claudeCli(onLogin: (process: FakeProcess) => void, status: () => { readonly signedIn: boolean; readonly exit: number }) {
  const cli = fakeCli((process) => {
    if (process.args.join(' ') === 'auth login --claudeai') {
      onLogin(process);
    } else if (process.args.join(' ') === 'auth status') {
      const answer = status();
      process.emit(JSON.stringify({ ...SUBSCRIPTION, loggedIn: answer.signedIn }));
      process.exit(answer.exit);
    }
  });
  cli.install('claude');
  return cli;
}

test('the real CLI’s output: the page opens once, the code field appears, a code is typed in, no link or state is kept in the card or the log', async () => {
  let login: FakeProcess | undefined;
  const cli = fakeCli((process) => {
    if (process.args[1] === 'login') {
      login = process;
      // The chunks split inside an escape sequence, the way a terminal's reads can.
      const whole = CLAUDE_LOGIN_OUTPUT.join('');
      const cut = whole.indexOf('\x1b[39m') + 1;
      process.emit(whole.slice(0, cut));
      process.emit(whole.slice(cut));
    } else if (process.args.join(' ') === 'auth status') {
      process.emit('{"loggedIn":false}');
      process.exit(1);
    }
  });
  cli.install('claude');
  const states: SetupState[] = cli.states;
  const withLog = cli.setup;
  const lines = cli.lines;
  await withLog.act('claude', { kind: 'signIn' });
  await until('the code prompt', () => states.some((state) => state.step === 'signing-in' && state.needsCode));
  assert.deepEqual(cli.opened, [CLAUDE_PAGE], 'the page opens once, with the state intact (no escape code glued on)');
  const waiting = states.at(-1);
  assert.ok(waiting?.step === 'signing-in');
  assert.equal(waiting.url, CLAUDE_PAGE);
  assert.match(waiting.output, /Paste code here if prompted/);
  assert.doesNotMatch(waiting.output, /SECRETSTATE|https:/, 'the card’s Details never hold the link');
  assert.doesNotMatch(lines.join('\n'), /SECRETSTATE|https:/, 'the log never holds the link');
  assert.ok(
    lines.some((line) => /Paste code here/.test(line)),
    'the CLI’s words are logged',
  );
  await withLog.act('claude', { kind: 'code', code: 'CODE-FROM-PAGE' });
  assert.deepEqual(login?.written, ['CODE-FROM-PAGE\r']);
  assert.doesNotMatch(lines.join('\n'), /CODE-FROM-PAGE/, 'a pasted code is never logged');
  withLog.stopAll();
});

test('a sign-in whose CLI exits with an error is a failure even while the CLI still reports an old sign-in', async () => {
  const cli = claudeCli(
    (process) => {
      process.emit('Opening https://claude.ai/oauth/authorize?state=S\nLogin failed: access_denied\n');
      process.exit(1);
    },
    () => ({ signedIn: true, exit: 0 }), // An expired session still says "logged in".
  );
  await cli.setup.act('claude', { kind: 'signIn' });
  await until('the failure', () => cli.states.at(-1)?.step === 'failed');
  const failed = cli.states.at(-1);
  assert.ok(failed?.step === 'failed');
  assert.equal(failed.during, 'sign-in');
  assert.equal(failed.message, 'Sign-in stopped: Login failed: access_denied');
  assert.match(failed.details, /access_denied/);
  assert.doesNotMatch(failed.details, /claude\.ai/, 'details leave the link out');
  assert.ok(!cli.states.some((state) => state.step === 'ready'), 'never reported ready');
});

test('a CLI that exits cleanly without signing in, and one that prints no page at all, both end in the failed state', async () => {
  const cli = claudeCli(
    (process) => {
      process.exit(0);
    },
    () => ({ signedIn: false, exit: 1 }),
  );
  await cli.setup.act('claude', { kind: 'signIn' });
  await until('the failure', () => cli.states.at(-1)?.step === 'failed');
  const failed = cli.states.at(-1);
  assert.ok(failed?.step === 'failed');
  assert.equal(failed.message, 'Sign-in did not finish. Try again.');
  assert.equal(cli.opened.length, 0, 'no page was printed, none was opened');
  // The card can start again: the failed process is let go.
  assert.equal((await cli.setup.act('claude', { kind: 'signIn' })).step, 'signing-in');
  assert.equal(cli.started.filter((process) => process.args[1] === 'login').length, 2);
});

test('a sign-in nobody finishes ends by itself after the bound, kills the process, and keeps what the CLI said', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const cli = claudeCli(
      (process) => {
        process.emit(CLAUDE_LOGIN_OUTPUT.join(''));
      },
      () => ({ signedIn: false, exit: 1 }),
    );
    const settled = async (condition: () => boolean) => {
      for (let attempt = 0; attempt < 200 && !condition(); attempt++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.ok(condition(), 'settled');
    };
    await cli.setup.act('claude', { kind: 'signIn' });
    await settled(() => cli.opened.length === 1);
    assert.equal(SETUP_LIMITS.signInMsMax, 5 * 60 * 1000, 'five minutes');
    mock.timers.tick(SETUP_LIMITS.signInMsMax);
    await settled(() => cli.states.at(-1)?.step === 'failed');
    const failed = cli.states.at(-1);
    assert.ok(failed?.step === 'failed');
    assert.match(failed.message, /^Sign-in didn’t finish in 5 minutes\. Try again, and open the emailed link in the browser the sign-in page opened in/);
    assert.match(failed.details, /Paste code here if prompted/);
    assert.doesNotMatch(failed.details, /SECRETSTATE/);
    assert.equal(cli.started.find((process) => process.args[1] === 'login')?.killed, true, 'no login process is left behind');
  } finally {
    mock.timers.reset();
  }
});

test('starting a sign-in twice runs one process; a terminal that cannot start says what to do', async () => {
  const cli = claudeCli(
    (process) => {
      process.emit('waiting\n');
    },
    () => ({ signedIn: false, exit: 1 }),
  );
  await cli.setup.act('claude', { kind: 'signIn' });
  await cli.setup.act('claude', { kind: 'signIn' });
  assert.equal(cli.started.filter((process) => process.args[1] === 'login').length, 1);
  cli.setup.stopAll();
  assert.match(signInStartFailure('Error: posix_spawnp failed.'), /npm run fix:pty/);
  assert.equal(signInStartFailure('something else'), 'The sign-in could not start.');
});

test('redaction keeps links, tokens and codes out; the stopped sentence prefers the CLI’s last plain line', () => {
  assert.equal(redactSignInOutput('visit https://claude.com/x?state=S now'), 'visit [sign-in link] now');
  assert.equal(redactSignInOutput('key sk-ant-oat01-ABCDEFGHIJKL end'), 'key [token] end');
  assert.equal(redactSignInOutput('Authorization: Bearer abcdefghijklmnop'), 'Authorization: Bearer [token]');
  assert.equal(redactSignInOutput('access_token=abcdefghijklmnop12'), 'access_token=[token]');
  assert.equal(redactSignInOutput('nothing secret here'), 'nothing secret here');
  assert.equal(signInStopped(1, 'Opening [sign-in link]\nLogin failed: denied\n'), 'Sign-in stopped: Login failed: denied');
  assert.equal(signInStopped(7, 'Opening [sign-in link]\n'), 'Sign-in stopped (code 7). Open Details for what the CLI said.');
  assert.equal(signInStopped(2, ''), 'Sign-in stopped (code 2). Open Details for what the CLI said.');
});

// Windows, driven through AgentSetup with a fake file system (the spawn EINVAL report: windowsCommand.ts).
function windowsSetup(files: ReadonlySet<string>) {
  const started: { command: string; args: readonly string[]; style: string | undefined; environment: Record<string, string | undefined> }[] = [];
  const states: SetupState[] = [];
  const lower = new Set([...files].map((file) => file.toLowerCase()));
  const setup = new AgentSetup({
    environment: () => ({ Path: 'C:\\Program Files\\nodejs' }),
    openExternal: () => undefined,
    publish: (state: SetupState) => states.push(state),
    log: () => undefined,
    spawnPipe: (command, environment) => {
      started.push({ command: command.command, args: command.args, style: command.argumentStyle, environment: { ...environment } });
      return {
        onData: (listener: (text: string) => void) => setImmediate(() => listener('')),
        onExit: (listener: (code: number) => void) => setImmediate(() => listener(0)),
        write: () => undefined,
        kill: () => undefined,
      };
    },
    home: 'C:\\Users\\Ada',
    platform: 'win32',
    execPath: 'C:\\Program Files\\Stacki\\Stacki.exe',
    fileSystem: {
      fileExists: (file) => lower.has(file.toLowerCase()),
      readText: () => undefined,
      listDirectory: () => [],
      isProgram: () => false,
      realPath: () => undefined,
    },
  });
  return { setup, started, states };
}

test('on Windows the Codex install runs npm-cli.js under node.exe, never npm.cmd', async () => {
  const directory = 'C:\\Program Files\\nodejs';
  const cli = windowsSetup(new Set([`${directory}\\npm.cmd`, `${directory}\\node.exe`, `${directory}\\node_modules\\npm\\bin\\npm-cli.js`]));
  await cli.setup.act('codex', { kind: 'install' });
  const npm = cli.started[0];
  assert.equal(npm?.command, `${directory}\\node.exe`);
  assert.deepEqual(npm?.args, [`${directory}\\node_modules\\npm\\bin\\npm-cli.js`, 'install', '--global', '@openai/codex']);
  assert.equal(
    cli.started.some((process) => /\.(cmd|bat)$/i.test(process.command)),
    false,
  );
});

test('on Windows a missing npm ends in a sentence with the Node.js link, Details name the platform and command, and Try again can follow', async () => {
  const cli = windowsSetup(new Set());
  const failed = await cli.setup.act('codex', { kind: 'install' });
  assert.ok(failed.step === 'failed');
  assert.equal(failed.during, 'install');
  assert.match(failed.message, /Node\.js from nodejs\.org/);
  assert.match(failed.details, /^Platform: win32 /);
  assert.match(failed.details, /Tried: npm\.cmd install --global @openai\/codex/);
  assert.match(failed.details, /https:\/\/nodejs\.org/);
  assert.doesNotMatch(failed.details, /EINVAL/);
  assert.equal(cli.started.length, 0, 'nothing was started');
  assert.equal((await cli.setup.act('codex', { kind: 'install' })).step, 'failed', 'a second try is accepted, not stuck');
});

test('a spawn EINVAL from the system still gets a sentence and the last output in Details', async () => {
  const cli = fakeCli(() => undefined);
  const refusing = new AgentSetup({
    environment: () => ({ PATH: cli.bin }),
    openExternal: () => undefined,
    publish: () => undefined,
    log: () => undefined,
    spawnPipe: () => {
      throw new Error('spawn EINVAL');
    },
    home: cli.bin,
    platform: 'darwin',
  });
  const failed = await refusing.act('codex', { kind: 'install' });
  assert.ok(failed.step === 'failed');
  assert.match(failed.message, /could not start the Codex installer/);
  assert.doesNotMatch(failed.message, /EINVAL/);
  assert.match(failed.details, /spawn EINVAL/);
  assert.match(failed.details, /Tried: npm install --global --prefix/);
});

/** `text` broken into lines of `columns`, the way a terminal screen that wraps by printing line breaks shows it. */
function wrapped(text: string, columns: number, indent: string): string {
  const lines: string[] = [];
  for (let start = 0; start < text.length; start += columns - indent.length) {
    lines.push(`${start === 0 ? '' : indent}${text.slice(start, start + columns - indent.length)}`);
  }
  return lines.join('\r\n');
}

const settledSoon = async (condition: () => boolean) => {
  for (let attempt = 0; attempt < 200 && !condition(); attempt++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(condition(), 'settled');
};

test('issue 123: a sign-in page split across terminal reads, or wrapped across lines, opens whole and only once', async () => {
  let login: FakeProcess | undefined;
  const cli = claudeCli(
    (process) => {
      login = process;
    },
    () => ({ signedIn: false, exit: 1 }),
  );
  await cli.setup.act('claude', { kind: 'signIn' });
  await until('the login', () => login !== undefined);
  const printed = `If the browser didn't open, visit:\r\n${wrapped(CLAUDE_PAGE, 120, '  ')}\r\nPaste code here if prompted > `;
  // The read ends inside the address's second line, the way a terminal read of about a kilobyte can.
  const cut = printed.indexOf('\r\n  ') + 12;
  assert.ok(cut > 12, 'the address wraps');
  assert.ok(cut < printed.indexOf('Paste'), 'the cut is inside it');
  login?.emit(printed.slice(0, cut));
  assert.deepEqual(cli.opened, [], 'half an address is never opened');
  const waiting = cli.states.at(-1);
  assert.ok(waiting?.step === 'signing-in');
  assert.equal(waiting.url, undefined, 'and never offered to copy');
  login?.emit(printed.slice(cut));
  assert.deepEqual(cli.opened, [CLAUDE_PAGE], 'the whole page opens, wrapped lines joined back');
  const offered = cli.states.at(-1);
  assert.ok(offered?.step === 'signing-in');
  assert.equal(offered.url, CLAUDE_PAGE, 'Copy sign-in link copies the whole page');
  assert.doesNotMatch(cli.lines.join('\n'), /SECRETSTATE|CHALLENGE|redirect_uri/, 'no piece of the address reaches the log');
  cli.setup.stopAll();
});

test('issue 123: every read the real output can be split into opens the whole page, once', async () => {
  const whole = CLAUDE_LOGIN_OUTPUT.join('');
  // Split points across both copies of the address (the OSC 8 link and the visible text), and around them.
  for (let cut = whole.indexOf('\x1b]8;;') - 2; cut < whole.indexOf('Paste'); cut += 7) {
    let login: FakeProcess | undefined;
    const cli = claudeCli(
      (process) => {
        login = process;
      },
      () => ({ signedIn: false, exit: 1 }),
    );
    await cli.setup.act('claude', { kind: 'signIn' });
    await until('the login', () => login !== undefined);
    login?.emit(whole.slice(0, cut));
    login?.emit(whole.slice(cut));
    assert.deepEqual(cli.opened, [CLAUDE_PAGE], `split at ${cut}`);
    assert.doesNotMatch(cli.lines.join('\n'), /SECRETSTATE|CHALLENGE/, `nothing of the address is logged, split at ${cut}`);
    cli.setup.stopAll();
  }
});

test('issue 123: an address that stays unfinished when the CLI goes quiet is never opened; the sign-in fails with what to do', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const cli = claudeCli(
      (process) => {
        process.emit(`If the browser didn't open, visit: ${CLAUDE_PAGE.slice(0, CLAUDE_PAGE.indexOf('&redirect_uri'))}\r\nPaste code here if prompted > `);
      },
      () => ({ signedIn: false, exit: 1 }),
    );
    await cli.setup.act('claude', { kind: 'signIn' });
    await settledSoon(() => cli.states.some((state) => state.step === 'signing-in' && state.output !== ''));
    assert.equal(SETUP_LIMITS.signInLinkQuietMs, 3_000, 'three seconds of quiet');
    mock.timers.tick(SETUP_LIMITS.signInLinkQuietMs - 1);
    assert.equal(cli.states.at(-1)?.step, 'signing-in', 'still waiting for the rest');
    mock.timers.tick(1);
    await settledSoon(() => cli.states.at(-1)?.step === 'failed');
    const failed = cli.states.at(-1);
    assert.ok(failed?.step === 'failed');
    assert.equal(failed.message, 'Couldn’t read the sign-in link from Claude. Try again, or use the terminal instead.');
    assert.equal(failed.messageRef?.key, 'ai.setupError.signInLinkUnreadable');
    assert.match(failed.details, /Paste code here if prompted/, 'the CLI’s own words stay in Details');
    assert.doesNotMatch(failed.details, /client_id|claude\.com/, 'the link does not');
    assert.deepEqual(cli.opened, [], 'nothing was opened');
    assert.equal(cli.started.find((process) => process.args[1] === 'login')?.killed, true, 'no login process is left behind');
  } finally {
    mock.timers.reset();
  }
});

test('issue 123: an address the CLI prints last, with nothing after it, opens once the CLI goes quiet', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const cli = claudeCli(
      (process) => {
        process.emit(`Visit this page to sign in:\n${CLAUDE_PAGE}\n`);
      },
      () => ({ signedIn: false, exit: 1 }),
    );
    await cli.setup.act('claude', { kind: 'signIn' });
    await settledSoon(() => cli.states.some((state) => state.step === 'signing-in' && state.output !== ''));
    assert.deepEqual(cli.opened, [], 'more of it may still be coming');
    mock.timers.tick(SETUP_LIMITS.signInLinkQuietMs);
    await settledSoon(() => cli.opened.length === 1);
    assert.deepEqual(cli.opened, [CLAUDE_PAGE]);
    const waiting = cli.states.at(-1);
    assert.ok(waiting?.step === 'signing-in');
    assert.equal(waiting.url, CLAUDE_PAGE);
    cli.setup.stopAll();
  } finally {
    mock.timers.reset();
  }
});
