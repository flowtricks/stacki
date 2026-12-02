// Downloading a project a `stacki://` link named, once the person said Open. The one place a link leads to a process.
//
// The command is git with an argument array (no shell), and every value in it was rebuilt from parsed parts: the
// remote is `remoteUrl(remote)`, never the link's text, and it follows `--`, so nothing in it can be read as an option.
// What the child is told, and why:
// - `GIT_ALLOW_PROTOCOL=https:ssh`: git refuses every other transport (`file:`, `ext::`, `git://`), for the clone and
//   for anything it would fetch on the way (git reads this variable instead of `protocol.allow`).
// - `--no-recurse-submodules`: a project's submodules are other remotes nobody was asked about.
// - `GIT_TERMINAL_PROMPT=0` (from `git()`), `SSH_ASKPASS_REQUIRE=never` and no `SSH_ASKPASS`: no prompt of any kind;
//   a private project fails with a reason and the app offers its own sign-in.
// - GitHub's credential comes only from the GitHub CLI's sign-in (`gh auth git-credential`), the same helper
//   publishing uses (project/publishGitHub.ts); other hosts use the person's own git credential helper (their
//   keychain). A link never carries a credential: the parser refuses one.
// - `GIT_LFS_SKIP_SMUDGE=1` and `core.fsmonitor=false`: no helper program runs during the checkout. A clone copies no
//   hooks from the project, so none of its own code runs either.
// - The clone has the existing clone's time limit (`CLONE_TIMEOUT_MS`, as `git:clone`). git has no size limit; the
//   time limit is what bounds it.
//
// The transport is a seam for the tests alone: they clone a local bare repository over `file:`, which the link
// parser can never produce. Production passes `PRODUCTION_TRANSPORT`.
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { remoteUrl, type GitRemote } from '../../../shared/ipc/deepLink';
import type { DeepLinkFailure } from '../../../shared/ipc/deepLinkChannel';
import { toRecord } from '../../../shared/core/record';
import { cloneIntoNewFolder } from '../cloneFolder';

/** As the welcome screen's clone (`git:clone`, gitRepositoryHandlers.ts). */
export const CLONE_TIMEOUT_MS = 180_000;

/** Where a clone comes from, and which transports git may use for it. */
export interface CloneTransport {
  readonly url: (remote: GitRemote) => string;
  /** Colon-separated, as `GIT_ALLOW_PROTOCOL` takes it. */
  readonly protocols: string;
}

export const PRODUCTION_TRANSPORT: CloneTransport = { url: remoteUrl, protocols: 'https:ssh' };

/** Runs git in `cwd`: `git()` from lib/nodeTools.ts in production, which adds the no-prompt environment. */
export type RunGit = (cwd: string, args: readonly string[], options: { readonly env: NodeJS.ProcessEnv; readonly timeout: number }) => Promise<unknown>;

/** The clone's arguments, run inside the new, empty folder. */
export function cloneArguments(url: string, branch: string | undefined): readonly string[] {
  assert(url.length > 0, 'cloneArguments: a remote');
  assert(!url.startsWith('-'), 'cloneArguments: the remote is never an option');
  const branchArguments = branch === undefined ? [] : ['--branch', branch];
  if (branch !== undefined) {
    assert(!branch.startsWith('-'), 'cloneArguments: the branch is never an option');
  }
  return ['-c', 'core.fsmonitor=false', 'clone', '--no-recurse-submodules', ...branchArguments, '--', url, '.'];
}

/** The child's environment for a clone from `remote`. */
export function cloneEnvironment(base: NodeJS.ProcessEnv, remote: GitRemote, transport: CloneTransport): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...base };
  delete environment['SSH_ASKPASS'];
  delete environment['GIT_ASKPASS'];
  environment['SSH_ASKPASS_REQUIRE'] = 'never';
  environment['GIT_ALLOW_PROTOCOL'] = transport.protocols;
  environment['GIT_LFS_SKIP_SMUDGE'] = '1';
  if (remote.host === 'github.com') {
    // The GitHub CLI's own sign-in, as publishing uses it; the helper list is reset first so no other helper answers.
    environment['GIT_CONFIG_COUNT'] = '2';
    environment['GIT_CONFIG_KEY_0'] = 'credential.https://github.com.helper';
    environment['GIT_CONFIG_VALUE_0'] = '';
    environment['GIT_CONFIG_KEY_1'] = 'credential.https://github.com.helper';
    environment['GIT_CONFIG_VALUE_1'] = '!gh auth git-credential';
  }
  return environment;
}

/** Clones `remote` into `destination`, a folder that must not exist yet; on failure, why. */
export async function cloneProject(
  options: {
    readonly destination: string;
    readonly remote: GitRemote;
    readonly branch: string | undefined;
    readonly transport: CloneTransport;
    readonly environment: NodeJS.ProcessEnv;
  },
  runGit: RunGit,
): Promise<DeepLinkFailure | undefined> {
  assert(path.isAbsolute(options.destination), 'cloneProject: an absolute destination');
  const url = options.transport.url(options.remote);
  try {
    await cloneIntoNewFolder(options.destination, () =>
      runGit(options.destination, cloneArguments(url, options.branch), {
        env: cloneEnvironment(options.environment, options.remote, options.transport),
        timeout: CLONE_TIMEOUT_MS,
      }),
    );
    return undefined;
  } catch (error: unknown) {
    return cloneFailure(error, options.remote);
  }
}

/** git's words, as the person should hear them. A private GitHub project answers "not found" to someone signed out. */
export function cloneFailure(error: unknown, remote: GitRemote): DeepLinkFailure {
  const fields = toRecord(error);
  if (fields?.['code'] === 'EEXIST') {
    return 'destinationTaken';
  }
  if (fields?.['code'] === 'ENOENT') {
    return 'gitMissing';
  }
  if (fields?.['killed'] === true) {
    return 'timedOut';
  }
  const words = [fields?.['stderr'], fields?.['stdout'], error instanceof Error ? error.message : undefined]
    .filter((part): part is string => typeof part === 'string')
    .join('\n');
  if (/Remote branch .* not found|couldn't find remote ref/i.test(words)) {
    return 'branchMissing';
  }
  if (/Authentication failed|could not read Username|could not read Password|terminal prompts disabled|Invalid username or password/i.test(words)) {
    return remote.host === 'github.com' ? 'signInNeeded' : 'accessDenied';
  }
  if (/Repository not found|not found/i.test(words)) {
    return remote.host === 'github.com' ? 'signInNeeded' : 'accessDenied';
  }
  if (/Permission denied \(publickey|Host key verification failed/i.test(words)) {
    return 'accessDenied';
  }
  if (/Could not resolve host|unable to access|Network is unreachable|Connection timed out|Connection refused|Operation timed out/i.test(words)) {
    return 'offline';
  }
  return 'downloadFailed';
}
