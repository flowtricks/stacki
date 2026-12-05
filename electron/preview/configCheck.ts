// Whether the project's Astro config loads, asked before the preview is restarted for it (devServers.ts).
//
// Why ask first: a restart stops the running server before it starts the new one (Astro allows one dev server per
// project: its lock refuses a second, and `--force` ends the first), so a config with a mistake in it would leave the
// canvas with no server at all. Asked first, a config that does not load leaves the running server as it is: the
// canvas keeps the last page that worked, the person is told why, and the next save that fixes it restarts.
//
// How: a separate Node process loads the config the way the dev server will, with the project's own Astro and its
// `resolveConfig` (the function `astro dev` calls: it finds the config, loads it with Node or Vite, and checks it
// against Astro's schema). A new process, because this one must not run project code, and because a process that has
// loaded a config once keeps it (and every file it imports) for good. Integrations' hooks are not run here: they may
// write files, and they run when the server starts; a hook that throws still fails that start.
//
// `resolveConfig` is not part of Astro's public exports, so it is loaded from its file. An Astro that has moved it,
// a project without Astro, a missing Node or a check that takes too long all answer `unchecked`: the restart then
// goes ahead exactly as it did before this check existed.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assert } from '../../shared/core/assert';
import { toRecord } from '../../shared/core/record';
import { DEV_CONFIG_ERROR_CHARS_MAX } from '../../shared/ipc/devServerControl';
import { astroManifestPath } from '../lib/installFolders';
import { MAIN_LIMITS } from '../lib/mainLimits';
import { resolveNodeBin } from '../lib/nodeTools';

export const CONFIG_CHECK_LIMITS = {
  /** A config loads in well under a second; a TypeScript one starts a small Vite server first. Past this, unchecked. */
  timeoutMs: 30_000,
} as const satisfies Record<string, number>;

export type ConfigCheck =
  { readonly kind: 'loads' } | { readonly kind: 'fails'; readonly message: string } | { readonly kind: 'unchecked'; readonly why: string };

/** Where Astro 7 keeps `resolveConfig`, inside its package. */
const RESOLVE_CONFIG_MODULE = ['dist', 'core', 'config', 'index.js'] as const;
/** The line the check process answers on; anything else it prints is the config's own output. */
const ANSWER_MARK = 'STACKI_CONFIG_CHECK ';

// The check process: argv holds the module that exports resolveConfig and the project folder. It answers one marked
// line and exits, because a config may leave a timer or a socket open that would keep the process alive. A schema
// error is worded by Astro's own formatter (the sentences `astro dev` prints), or else listed issue by issue.
const CHECK_SCRIPT = `
const [moduleURL, root] = process.argv.slice(1);
const answer = (value) => process.stdout.write('\\n${ANSWER_MARK}' + JSON.stringify(value) + '\\n', () => process.exit(0));
const describe = async (error) => {
  if (error && Array.isArray(error.issues)) {
    try {
      const { formatConfigErrorMessage } = await import(new URL('../messages/runtime.js', moduleURL).href);
      return formatConfigErrorMessage(error);
    } catch {
      return error.issues.map((issue) => (Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join('.') + ': ' : '') + issue.message).join('\\n');
    }
  }
  if (!(error instanceof Error)) return String(error);
  const location = error.loc && typeof error.loc.file === 'string' ? ' (' + error.loc.file + (error.loc.line ? ':' + error.loc.line : '') + ')' : '';
  return error.message + location;
};
let resolveConfig;
try {
  ({ resolveConfig } = await import(moduleURL));
} catch (error) {
  resolveConfig = error;
}
if (typeof resolveConfig !== 'function') {
  answer({ kind: 'unchecked', why: resolveConfig instanceof Error ? await describe(resolveConfig) : 'resolveConfig is not a function' });
} else {
  try {
    await resolveConfig({ root, logLevel: 'silent' }, 'dev');
    answer({ kind: 'loads' });
  } catch (error) {
    answer({ kind: 'fails', message: await describe(error) });
  }
}
`;

export interface ConfigCheckDeps {
  /** The Node the dev server runs on; undefined when there is none. */
  readonly nodeBin?: () => string | undefined;
  readonly timeoutMs?: number;
}

/** Whether the Astro config of `projectPath` loads now. `environment`: the extra variables the dev server gets. */
export async function checkAstroConfig(
  projectPath: string,
  environment: Readonly<Record<string, string>>,
  { nodeBin = resolveNodeBin, timeoutMs = CONFIG_CHECK_LIMITS.timeoutMs }: ConfigCheckDeps = {},
): Promise<ConfigCheck> {
  assert(path.isAbsolute(projectPath), 'checkAstroConfig: the project folder is absolute');
  assert(timeoutMs > 0, 'checkAstroConfig: the check has time to run');
  const node = nodeBin();
  if (node === undefined) {
    return { kind: 'unchecked', why: 'Node.js was not found' };
  }
  const manifest = astroManifestPath(projectPath);
  if (manifest === undefined) {
    return { kind: 'unchecked', why: 'astro is not installed' };
  }
  const resolver = path.join(path.dirname(manifest), ...RESOLVE_CONFIG_MODULE);
  if (!fs.existsSync(resolver)) {
    return { kind: 'unchecked', why: 'this version of astro keeps resolveConfig elsewhere' };
  }
  const output = await runCheck(node, [pathToFileURL(resolver).href, projectPath], projectPath, environment, timeoutMs);
  if (output.kind === 'unanswered') {
    return { kind: 'unchecked', why: output.why };
  }
  return parseCheckAnswer(output.stdout, output.stderr);
}

/**
 * The check process's answer from its output: the last marked line. No marked line is a process that ended inside the
 * config (a `process.exit`, a crash), which is a config that does not load; its error output says why.
 */
export function parseCheckAnswer(stdout: string, stderr: string): ConfigCheck {
  const line = stdout
    .split('\n')
    .filter((each) => each.startsWith(ANSWER_MARK))
    .at(-1);
  if (line === undefined) {
    const said = stderr.trim();
    return { kind: 'fails', message: boundedMessage(said.length > 0 ? said : 'The config ended the process before it loaded.') };
  }
  let input: unknown;
  try {
    input = JSON.parse(line.slice(ANSWER_MARK.length));
  } catch {
    return { kind: 'unchecked', why: 'the check answered something unreadable' };
  }
  const fields = toRecord(input);
  if (fields === undefined) {
    return { kind: 'unchecked', why: 'the check answered something other than an object' };
  }
  switch (fields['kind']) {
    case 'loads': {
      return { kind: 'loads' };
    }
    case 'fails': {
      const message = fields['message'];
      return { kind: 'fails', message: boundedMessage(typeof message === 'string' ? message : 'The config does not load.') };
    }
    case 'unchecked': {
      const why = fields['why'];
      return { kind: 'unchecked', why: typeof why === 'string' ? boundedMessage(why) : 'unknown' };
    }
    default: {
      return { kind: 'unchecked', why: 'the check answered an unknown kind' };
    }
  }
}

// The end of a long message is kept: a stack's first line, the part that names the mistake, comes first, but Astro's
// own messages put the file and line last.
function boundedMessage(message: string): string {
  const trimmed = message.trim();
  if (trimmed.length <= DEV_CONFIG_ERROR_CHARS_MAX) {
    return trimmed;
  }
  return `…${trimmed.slice(trimmed.length - DEV_CONFIG_ERROR_CHARS_MAX + 1)}`;
}

type CheckOutput = { readonly kind: 'answered'; readonly stdout: string; readonly stderr: string } | { readonly kind: 'unanswered'; readonly why: string };

function runCheck(node: string, args: readonly string[], cwd: string, environment: Readonly<Record<string, string>>, timeoutMs: number): Promise<CheckOutput> {
  return new Promise((resolve) => {
    execFile(
      node,
      ['--input-type=module', '--eval', CHECK_SCRIPT, ...args],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: MAIN_LIMITS.commandOutputBytesMax,
        shell: false,
        windowsHide: true,
        // Telemetry off: Astro records a config error as an event, and this is not the person's run of Astro.
        env: { ...process.env, ...environment, ASTRO_TELEMETRY_DISABLED: '1', FORCE_COLOR: '0', NO_COLOR: '1' },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ kind: 'answered', stdout, stderr });
          return;
        }
        if (error.killed) {
          resolve({ kind: 'unanswered', why: `the check took longer than ${timeoutMs} ms` });
          return;
        }
        // A process that exited with an error code still answered when the config made it exit: read what it said.
        resolve({ kind: 'answered', stdout, stderr });
      },
    );
  });
}
