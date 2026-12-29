// The command that updates an installed Codex, matched to how it was installed. Run only when the person presses
// "Update Codex" (agentSetup.ts); this file only says what would run.
//
// - A copy from npm: npm itself, into the folder that copy is in. `codex update` runs `npm install -g` too, but the
//   folder npm calls global can be another one (Stacki's button installs into ~/.local, and a Mac can hold several Nodes): a
//   second copy would be updated and the one in use would stay old.
// - A copy from OpenAI's standalone installer, Homebrew, pnpm, Bun or Vite+: `codex update`, which finds out which of
//   them it is (codex-rs/install-context, rust-v0.180.0) and runs that one's own update.
// - A copy inside an app (the ChatGPT app carries a Codex): nothing. It is the app's own part and is updated with it.
// - Before 0.128.0 Codex has no `update`: the word would be read as a message to the agent, so nothing runs.
//
// With nothing to run the version stays old, which the panel answers with a link to OpenAI's guide.
import { assert } from '../../../shared/core/assert';
import { CODEX_PACKAGE, codexInstalledVersion, isOlderVersion } from './cliVersion';
import type { CommandLine } from './windowsCommand';

/** The first Codex with an `update` command (codex-rs/cli/src/main.rs: absent in 0.125.0, the release before it). */
const CODEX_UPDATE_VERSION_MIN = '0.128.0';

/** What the version and the npm folder are read from. */
export interface InstalledCodex {
  /** The file `findCli` answered, resolved through links. */
  readonly file: string;
  readonly platform: NodeJS.Platform;
  /** A small text file, or undefined when it cannot be read. */
  readonly readText: (file: string) => string | undefined;
}

/** `by` says whose command it is: an installer gets the plain environment, never the agent's sign-in settings. */
export interface CodexUpdate {
  readonly by: 'installer' | 'agent';
  readonly command: CommandLine;
}

/** The update for this copy of Codex, or undefined when there is none that is safe to run. */
export function codexUpdate(installed: InstalledCodex): CodexUpdate | undefined {
  const prefix = npmPrefix(installed);
  if (prefix !== undefined) {
    const npm = installed.platform === 'win32' ? 'npm.cmd' : 'npm';
    return { by: 'installer', command: { command: npm, args: ['install', '--global', '--prefix', prefix, `${CODEX_PACKAGE}@latest`] } };
  }
  if (installed.file.includes('.app/Contents/')) {
    return undefined;
  }
  const version = codexInstalledVersion(installed.file, installed.readText);
  if (version === undefined || isOlderVersion(version, CODEX_UPDATE_VERSION_MIN)) {
    return undefined;
  }
  return { by: 'agent', command: { command: installed.file, args: ['update'] } };
}

/**
 * The npm global folder (`--prefix`) that holds this copy, or undefined when npm did not install it. Elsewhere npm
 * keeps global packages in `<prefix>/lib/node_modules`; on Windows in `<prefix>\node_modules`, beside the .cmd shim.
 */
function npmPrefix(installed: InstalledCodex): string | undefined {
  if (installed.platform === 'win32') {
    const shim = /^(.*)\\codex\.(?:cmd|ps1|bat)$/i.exec(installed.file)?.[1];
    if (shim === undefined || shim === '') {
      return undefined;
    }
    return installed.readText(`${shim}\\node_modules\\${CODEX_PACKAGE.replace('/', '\\')}\\package.json`) === undefined ? undefined : shim;
  }
  const at = installed.file.indexOf(`/lib/node_modules/${CODEX_PACKAGE}/`);
  // Vite+ and Volta keep a global package in an npm layout of their own (…/packages/@openai/codex/…/lib/node_modules).
  if (at <= 0 || installed.file.includes(`/packages/${CODEX_PACKAGE}`)) {
    return undefined;
  }
  const prefix = installed.file.slice(0, at);
  assert(prefix.startsWith('/'), 'npmPrefix: an absolute folder');
  return prefix;
}
