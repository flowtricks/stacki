// The sign-in of the agents whose CLI has no status or sign-in command of its own: Gemini CLI and Antigravity CLI.
// Pure readers, tested on their own; agentSetup.ts runs them.
//
// Gemini CLI 0.72.0 signs in only from its own screen (`/auth`) or through ACP's `authenticate` request, and keeps
// the account's tokens in `~/.gemini/oauth_creds.json` (packages/core/src/config/storage.ts; GEMINI_CLI_HOME moves
// the home folder). A Gemini or Google key, Vertex AI, or Code Assist in the environment signs it in as well
// (packages/core/src/core/contentGenerator.ts). So whether it is signed in is read from the disk and the
// environment, never from a token's contents: only the file's presence and the account's email are read.
//
// Antigravity CLI keeps its tokens in the system keychain and prints no status, so nothing on the computer says
// whether it is signed in: its reading is `session`, and the agent's own answer to a message (ACP's "authentication
// required") is what signs the panel out (agentHost.ts, `noteFailure`).
//
// Sign-in through ACP (Gemini): Stacki starts `gemini --acp`, asks `initialize` and then `authenticate` with the
// "Log in with Google" method. The CLI opens Google's sign-in page itself and waits on a loopback address for the
// answer, so nothing is pasted back. `NO_BROWSER` is never set: its flow asks for a pasted code, which the CLI
// refuses in a session that is not interactive.
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import type { SetupAccount } from '../../../shared/ipc/aiChat';
import { ACP_PROTOCOL_VERSION } from '../../../shared/properties/ai/acpWire';

/** What a local reading can see: the home folder, the agent's environment, and two bounded reads of the disk. */
export interface SignInPlace {
  readonly home: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly fileExists: (file: string) => boolean;
  /** A small text file, or undefined when it is missing, unreadable or past LOCAL_SIGN_IN_LIMITS.fileBytesMax. */
  readonly readText: (file: string) => string | undefined;
}

/** What the disk and the environment say. `session`: nothing local can tell; the agent's own answer decides. */
export type LocalSignInReading =
  { readonly kind: 'signed-in'; readonly account: SetupAccount } | { readonly kind: 'signed-out' } | { readonly kind: 'session' };

export const LOCAL_SIGN_IN_LIMITS = {
  /** Far above Gemini's account file (one email and a short list); a larger file is not read. */
  fileBytesMax: 64 * 1024,
  /** An email shown in the account menu; a longer one is left out. */
  emailCharsMax: 254,
  /** The most of the agent's standard output an ACP sign-in keeps while it waits for its answer. */
  replyCharsMax: 64 * 1024,
} as const satisfies Record<string, number>;

/** The ACP method that signs in with a Google account (Gemini CLI's `authMethods`, packages/cli/src/acp/acpRpcDispatcher.ts). */
export const GEMINI_SIGN_IN_METHOD = 'oauth-personal';

/** The request ids the ACP sign-in uses; only the answer to `authenticate` decides it. */
export const ACP_SIGN_IN_IDS = { initialize: 1, authenticate: 2 } as const;

function isSet(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== '';
}

/** Gemini CLI's `.gemini` folder: under GEMINI_CLI_HOME when the person moved it, else under the home folder. */
export function geminiFolder(place: Pick<SignInPlace, 'home' | 'environment'>): string {
  const moved = place.environment['GEMINI_CLI_HOME'];
  const base = moved !== undefined && isSet(moved) ? moved : place.home;
  assert(base.length > 0, 'geminiFolder: a home folder is named');
  return path.join(base, '.gemini');
}

/**
 * Whether Gemini CLI is signed in, in the order its own auto-detection reads (contentGenerator.ts): Code Assist and
 * Vertex AI by variable, then a key, then a saved Google sign-in. A variable set to `false` or left empty is not one.
 */
export function readGeminiSignIn(place: SignInPlace): LocalSignInReading {
  const environment = place.environment;
  if (environment['GOOGLE_GENAI_USE_VERTEXAI'] === 'true' || environment['GOOGLE_GENAI_USE_GCA'] === 'true') {
    return { kind: 'signed-in', account: { name: undefined, plan: undefined, email: undefined, source: 'cloud' } };
  }
  if (isSet(environment['GEMINI_API_KEY']) || isSet(environment['GOOGLE_API_KEY'])) {
    return { kind: 'signed-in', account: { name: undefined, plan: undefined, email: undefined, source: 'api-key' } };
  }
  const folder = geminiFolder(place);
  if (!place.fileExists(path.join(folder, 'oauth_creds.json'))) {
    return { kind: 'signed-out' };
  }
  return {
    kind: 'signed-in',
    account: { name: undefined, plan: undefined, email: geminiAccountEmail(place.readText(path.join(folder, 'google_accounts.json'))), source: 'account' },
  };
}

/** The active account's email from Gemini CLI's `google_accounts.json` (`{ "active": "<email>", "old": [...] }`); undefined otherwise. */
export function geminiAccountEmail(text: string | undefined): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const active = toRecord(parsed)?.['active'];
  if (typeof active !== 'string' || active.length > LOCAL_SIGN_IN_LIMITS.emailCharsMax || !/^[^\s@]+@[^\s@]+$/.test(active)) {
    return undefined;
  }
  return active;
}

/** Antigravity's sign-in lives in the system keychain: nothing local can tell, so the session decides. */
export function readAntigravitySignIn(_place: SignInPlace): LocalSignInReading {
  return { kind: 'session' };
}

/** The files Gemini CLI's own `/auth signout` removes: the saved Google sign-in. Keys set on the computer stay. */
export function geminiSignOutFiles(place: Pick<SignInPlace, 'home' | 'environment'>): readonly string[] {
  const folder = geminiFolder(place);
  return [path.join(folder, 'oauth_creds.json')];
}

/** The two requests an ACP sign-in writes, one JSON-RPC message per line. */
export function acpSignInRequests(methodId: string, clientVersion: string): string {
  assert(methodId.length > 0, 'acpSignInRequests: a method is named');
  const initialize = {
    jsonrpc: '2.0',
    id: ACP_SIGN_IN_IDS.initialize,
    method: 'initialize',
    params: {
      protocolVersion: ACP_PROTOCOL_VERSION,
      // A sign-in reads and writes nothing in the project, so it offers no file or terminal access.
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      // i18n-ignore: the client name sent to the agent, a brand.
      clientInfo: { name: 'stacki', title: 'Stacki', version: clientVersion },
    },
  };
  const authenticate = { jsonrpc: '2.0', id: ACP_SIGN_IN_IDS.authenticate, method: 'authenticate', params: { methodId } };
  return `${JSON.stringify(initialize)}\n${JSON.stringify(authenticate)}\n`;
}

/** What the agent answered to `authenticate`, from one line of its output; `none` for any other line. */
export type AcpSignInReply = { readonly kind: 'none' } | { readonly kind: 'signed-in' } | { readonly kind: 'failed'; readonly message: string };

/** Reads one line the agent printed. A line that is not the answer to `authenticate` (or not JSON) says nothing. */
export function readAcpSignInReply(line: string): AcpSignInReply {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { kind: 'none' };
  }
  const message = toRecord(parsed);
  if (message === undefined || message['id'] !== ACP_SIGN_IN_IDS.authenticate) {
    return { kind: 'none' };
  }
  const error = toRecord(message['error']);
  if (error !== undefined) {
    const said = error['message'];
    return { kind: 'failed', message: typeof said === 'string' ? said.slice(0, 300) : '' };
  }
  if ('result' in message) {
    return { kind: 'signed-in' };
  }
  return { kind: 'none' };
}

/** The complete lines in `buffer` and what is left after the last newline, so a reply split across chunks is read whole. */
export function splitLines(buffer: string): { readonly lines: readonly string[]; readonly rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  assert(parts.join('\n').length + rest.length <= buffer.length, 'splitLines: nothing is invented');
  return { lines: parts.map((line) => line.trim()).filter((line) => line !== ''), rest };
}
