// Goal: the guided setup of the agents whose CLI has no status, sign-in or sign-out command (Gemini, Antigravity;
// localSignIn.ts) ends in the same states as Claude's and Codex's. Gemini: signed out with no saved sign-in, ready
// from its saved sign-in (with the account's email), a key or Vertex AI; sign-in through ACP `authenticate` that
// shows the page the CLI printed without opening it again, ends ready, and fails with the agent's words when it is
// refused or the CLI exits; sign-out removes only the saved sign-in file. Antigravity: nothing local can tell, so it
// reads ready until a session said "authentication required"; its sign-in is `agy acp --login` in a terminal with a
// pasted code, after which the session's answer no longer holds; sign-out is not offered.
// The pure readers are driven on their own with valid input, damaged input and input past their bounds.
// Methodology: AgentSetup from dist/ with an in-process fake CLI behind both process seams (pipe and terminal), a
// temporary PATH holding stand-in `gemini` and `agy` files, and a temporary home folder for Gemini's files.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { waitFor } from '../../../helpers/waitFor.js';
import { AgentSetup, AGENT_SETUP } from '#dist/electron/handlers/ai/agentSetup.js';
import {
  ACP_SIGN_IN_IDS,
  acpSignInRequests,
  geminiAccountEmail,
  geminiFolder,
  geminiSignOutFiles,
  LOCAL_SIGN_IN_LIMITS,
  readAcpSignInReply,
  readGeminiSignIn,
  splitLines,
} from '#dist/electron/handlers/ai/localSignIn.js';
import type { SetupState } from '#dist/shared/ipc/aiChat.js';
import type { AgentId } from '#dist/shared/properties/ai/agentIds.js';

interface FakeProcess {
  readonly command: string;
  readonly args: readonly string[];
  readonly written: string[];
  emit: (text: string, stream?: 'stdout' | 'stderr') => void;
  exit: (code: number) => void;
  killed: boolean;
}

function fakeSetup(options: { readonly environment?: Record<string, string>; readonly sessionNeedsSignIn?: (agent: AgentId) => boolean } = {}) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-ai-setup-native-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-ai-setup-home-'));
  for (const cli of ['gemini', 'agy']) {
    fs.writeFileSync(path.join(bin, process.platform === 'win32' ? `${cli}.cmd` : cli), '#!/bin/sh\n', { mode: 0o755 });
  }
  const started: FakeProcess[] = [];
  let script: (process: FakeProcess) => void = () => undefined;
  const make = (command: { command: string; args: readonly string[] }) => {
    let data: (text: string, stream?: 'stdout' | 'stderr') => void = () => undefined;
    let done: (code: number) => void = () => undefined;
    const process: FakeProcess = {
      command: command.command,
      args: command.args,
      written: [],
      emit: (text, stream) => data(text, stream),
      exit: (code) => done(code),
      killed: false,
    };
    started.push(process);
    setImmediate(() => script(process));
    return {
      onData: (listener: (text: string, stream?: 'stdout' | 'stderr') => void) => {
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
  const completed: AgentId[] = [];
  const removed: string[] = [];
  const setup = new AgentSetup({
    environment: () => ({ PATH: bin, ...options.environment }),
    openExternal: (url: string) => opened.push(url),
    publish: (state: SetupState) => states.push(state),
    log: () => undefined,
    spawnPipe: make,
    spawnTerminal: async (command: { command: string; args: readonly string[] }) => make(command),
    signInCompleted: (agent: AgentId) => completed.push(agent),
    ...(options.sessionNeedsSignIn === undefined ? {} : { sessionNeedsSignIn: options.sessionNeedsSignIn }),
    clientVersion: 'test',
    removeFile: (file: string) => {
      removed.push(file);
      fs.rmSync(file, { force: true });
    },
    home,
    platform: 'darwin',
    cliPlatform: process.platform,
  });
  const geminiFile = (name: string, text: string) => {
    fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini', name), text);
  };
  return {
    setup,
    started,
    states,
    opened,
    completed,
    removed,
    home,
    geminiFile,
    run: (next: (process: FakeProcess) => void) => {
      script = next;
    },
  };
}

/** Waits on the state the test reads (waitFor.js polls it, bounded), never a fixed pause. */
async function until(label: string, condition: () => boolean): Promise<void> {
  await waitFor({ what: label, read: condition, until: (held: boolean) => held });
}

const GOOGLE_PAGE = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=stand-in&redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Foauth2callback&state=s';

test('Gemini reads signed out with no saved sign-in, and ready from a saved one, a key or Vertex AI', async () => {
  const plain = fakeSetup();
  assert.deepEqual(await plain.setup.act('gemini', { kind: 'detect' }), { agent: 'gemini', step: 'signed-out' });
  assert.equal(plain.started.length, 0, 'no process is started to read the sign-in');
  plain.geminiFile('oauth_creds.json', '{"refresh_token":"never-read"}');
  plain.geminiFile('google_accounts.json', JSON.stringify({ active: 'designer@example.com', old: [] }));
  assert.deepEqual(await plain.setup.act('gemini', { kind: 'detect' }), {
    agent: 'gemini',
    step: 'ready',
    account: { name: undefined, plan: undefined, email: 'designer@example.com', source: 'account' },
  });
  const keyed = fakeSetup({ environment: { GEMINI_API_KEY: 'key' } });
  const ready = await keyed.setup.act('gemini', { kind: 'detect' });
  assert.ok(ready.step === 'ready');
  assert.equal(ready.account.source, 'api-key');
  const vertex = fakeSetup({ environment: { GOOGLE_GENAI_USE_VERTEXAI: 'true' } });
  const cloud = await vertex.setup.act('gemini', { kind: 'detect' });
  assert.ok(cloud.step === 'ready');
  assert.equal(cloud.account.source, 'cloud');
  const off = fakeSetup({ environment: { GOOGLE_GENAI_USE_VERTEXAI: 'false', GEMINI_API_KEY: '  ' } });
  assert.equal((await off.setup.act('gemini', { kind: 'detect' })).step, 'signed-out', 'a switch set to false and a blank key sign nothing in');
});

test('a session that asked for a sign-in outweighs a saved sign-in', async () => {
  let needs = true;
  const fake = fakeSetup({ sessionNeedsSignIn: () => needs });
  fake.geminiFile('oauth_creds.json', '{}');
  assert.equal((await fake.setup.act('gemini', { kind: 'detect' })).step, 'signed-out', 'an expired saved sign-in');
  needs = false;
  assert.equal((await fake.setup.act('gemini', { kind: 'detect' })).step, 'ready');
});

test('Gemini signs in through ACP: the page it printed is shown, never opened again, and it ends ready', async () => {
  const fake = fakeSetup();
  fake.run((process) => {
    const written = process.written.join('');
    assert.match(written, /"method":"initialize"/);
    assert.match(written, /"method":"authenticate","params":\{"methodId":"oauth-personal"\}/);
    process.emit(`Attempting to open authentication page in your browser. Otherwise navigate to: ${GOOGLE_PAGE}\n`, 'stderr');
    // The answer arrives split across two reads, after an unrelated line.
    process.emit(`${JSON.stringify({ jsonrpc: '2.0', id: ACP_SIGN_IN_IDS.initialize, result: { protocolVersion: 1 } })}\n{"jsonrpc":"2.0",`, 'stdout');
    fake.geminiFile('oauth_creds.json', '{}');
    process.emit(`"id":${ACP_SIGN_IN_IDS.authenticate},"result":{}}\n`, 'stdout');
  });
  const waiting = await fake.setup.act('gemini', { kind: 'signIn' });
  assert.deepEqual(waiting, { agent: 'gemini', step: 'signing-in', url: undefined, needsCode: false, output: '' });
  assert.deepEqual(fake.started[0]?.args, ['--acp']);
  await until('ready', () => fake.states.at(-1)?.step === 'ready');
  assert.ok(
    fake.states.some((state) => state.step === 'signing-in' && state.url === GOOGLE_PAGE),
    'the card offers the page again',
  );
  assert.deepEqual(fake.opened, [], 'the CLI opened its page itself; Stacki opens nothing');
  assert.deepEqual(fake.completed, ['gemini']);
  assert.equal(fake.started[0]?.killed, true, 'the sign-in process is let go once it answered');
});

test('a refused or abandoned Gemini sign-in fails with the agent’s words', async () => {
  const refused = fakeSetup();
  refused.run((process) => {
    process.emit(
      `${JSON.stringify({ jsonrpc: '2.0', id: ACP_SIGN_IN_IDS.authenticate, error: { code: -32603, message: 'The sign-in was cancelled.' } })}\n`,
      'stdout',
    );
  });
  await refused.setup.act('gemini', { kind: 'signIn' });
  await until('failed', () => refused.states.at(-1)?.step === 'failed');
  const failed = refused.states.at(-1);
  assert.ok(failed?.step === 'failed');
  assert.equal(failed.during, 'sign-in');
  assert.match(failed.message, /The sign-in was cancelled\./);
  const exited = fakeSetup();
  exited.run((process) => {
    process.emit('Error: something broke\n', 'stderr');
    process.exit(1);
  });
  await exited.setup.act('gemini', { kind: 'signIn' });
  await until('failed', () => exited.states.at(-1)?.step === 'failed');
  assert.deepEqual(exited.completed, [], 'a sign-in that never answered is not a sign-in');
});

test('Gemini signs out by removing its saved sign-in only; Antigravity offers no sign-out', async () => {
  const fake = fakeSetup();
  fake.geminiFile('oauth_creds.json', '{}');
  fake.geminiFile('settings.json', '{"theme":"Dark"}');
  assert.equal((await fake.setup.act('gemini', { kind: 'detect' })).step, 'ready');
  assert.equal((await fake.setup.act('gemini', { kind: 'signOut' })).step, 'signed-out');
  assert.deepEqual(fake.removed, [path.join(fake.home, '.gemini', 'oauth_creds.json')]);
  assert.ok(fs.existsSync(path.join(fake.home, '.gemini', 'settings.json')), 'the person’s settings stay');
  assert.equal(fake.started.length, 0);
  const before = await fake.setup.act('antigravity', { kind: 'detect' });
  assert.deepEqual(await fake.setup.act('antigravity', { kind: 'signOut' }), before, 'nothing happens');
  assert.equal(AGENT_SETUP.antigravity.signOut.kind, 'none');
});

test('Antigravity reads ready until a session asks, signs in with a pasted code, and the session’s answer is dropped', async () => {
  let needs = false;
  const fake = fakeSetup({ sessionNeedsSignIn: () => needs });
  assert.deepEqual(await fake.setup.act('antigravity', { kind: 'detect' }), {
    agent: 'antigravity',
    step: 'ready',
    account: { name: undefined, plan: undefined, email: undefined, source: 'account' },
  });
  needs = true;
  assert.equal((await fake.setup.act('antigravity', { kind: 'detect' })).step, 'signed-out');
  fake.run((process) => {
    assert.deepEqual(process.args, ['acp', '--login']);
    process.emit(`Open this page to sign in:\r\n${GOOGLE_PAGE}\r\nEnter the authorization code: `);
  });
  await fake.setup.act('antigravity', { kind: 'signIn' });
  await until('the code field', () => {
    const last = fake.states.at(-1);
    return last?.step === 'signing-in' && last.needsCode;
  });
  assert.deepEqual(fake.opened, [GOOGLE_PAGE], 'the terminal sign-in opens the Google page it printed');
  await fake.setup.act('antigravity', { kind: 'code', code: 'pasted-code' });
  const login = fake.started[0];
  assert.ok(login !== undefined);
  assert.deepEqual(login.written, ['pasted-code\r']);
  needs = false; // What the host does when it hears `signInCompleted`.
  login.exit(0);
  await until('ready', () => fake.states.at(-1)?.step === 'ready');
  assert.deepEqual(fake.completed, ['antigravity']);
});

test('the local readers: Gemini’s folder, account email, sign-out files, and the ACP sign-in lines', () => {
  assert.equal(geminiFolder({ home: '/home/a', environment: {} }), path.join('/home/a', '.gemini'));
  assert.equal(geminiFolder({ home: '/home/a', environment: { GEMINI_CLI_HOME: '/elsewhere' } }), path.join('/elsewhere', '.gemini'));
  assert.equal(geminiFolder({ home: '/home/a', environment: { GEMINI_CLI_HOME: '' } }), path.join('/home/a', '.gemini'), 'an empty variable moves nothing');
  assert.deepEqual(geminiSignOutFiles({ home: '/home/a', environment: {} }), [path.join('/home/a', '.gemini', 'oauth_creds.json')]);
  assert.equal(geminiAccountEmail('{"active":"a@b.co"}'), 'a@b.co');
  assert.equal(geminiAccountEmail(undefined), undefined);
  assert.equal(geminiAccountEmail('not json'), undefined);
  assert.equal(geminiAccountEmail('{"active":42}'), undefined);
  assert.equal(geminiAccountEmail('{"active":"no-at-sign"}'), undefined);
  assert.equal(geminiAccountEmail(JSON.stringify({ active: `${'a'.repeat(LOCAL_SIGN_IN_LIMITS.emailCharsMax)}@b.co` })), undefined, 'past the bound');
  assert.equal(readGeminiSignIn({ home: '/h', environment: {}, fileExists: () => false, readText: () => undefined }).kind, 'signed-out');
  const requests = acpSignInRequests('oauth-personal', '1.4.25').trim().split('\n');
  assert.equal(requests.length, 2);
  assert.throws(() => acpSignInRequests('', '1'), /Assertion failed: acpSignInRequests: a method is named/);
  assert.deepEqual(readAcpSignInReply('{"id":2,"result":{}}'), { kind: 'signed-in' });
  assert.deepEqual(readAcpSignInReply('{"id":2,"error":{"code":-1,"message":"no"}}'), { kind: 'failed', message: 'no' });
  assert.deepEqual(readAcpSignInReply('{"id":2,"error":{"code":-1}}'), { kind: 'failed', message: '' });
  assert.deepEqual(readAcpSignInReply('{"id":1,"result":{}}'), { kind: 'none' }, 'the answer to initialize decides nothing');
  assert.deepEqual(readAcpSignInReply('{"id":2}'), { kind: 'none' });
  assert.deepEqual(readAcpSignInReply('[1,2]'), { kind: 'none' });
  assert.deepEqual(readAcpSignInReply('garbage'), { kind: 'none' });
  assert.deepEqual(splitLines('a\n\nb\nc'), { lines: ['a', 'b'], rest: 'c' });
  assert.deepEqual(splitLines(''), { lines: [], rest: '' });
});
