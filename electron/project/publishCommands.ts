import { PLATFORM_LIMITS } from '../../shared/core/limits';
import { spawn } from 'node:child_process';
import { PUBLISH_LIMITS } from '../../shared/properties/publishConfig';
import type { PublishConfig } from '../../shared/properties/publishConfig';
import { hostingCommand } from '../../shared/properties/publishCommands';
import { resolvePublishExecutable, type ExecutableCommand } from './publishExecutable';
import { siteScriptCommand } from './publishScript';
import { cloudflareWay, untestedAdapter } from './cloudflare/siteVersion';
import { deployCloudflareOutput } from './cloudflare/deployOutput';
import { checkWorkerReady, withWorkerAccount } from './publishWorkerConfig';
import { described, type Described } from '../../shared/properties/i18n/messageRef';
import { ok, type Result } from '../../shared/core/result';
import { netlifyEnvironment, publishEnvironment } from './publishEnvironment';
import { checkDeployScript } from './publishCustom';
import { deployNetlify, netlifyBuildPlan } from './publishNetlifyDeploy';
import { DescribedError } from '../../shared/properties/describedError';

export { publishEnvironment };

export async function runPublishScripts(
  root: string,
  scripts: readonly string[],
  environment: Readonly<Record<string, string>> = {},
  withheld: readonly string[] = [],
): Promise<void> {
  for (const script of scripts) {
    const command = siteScriptCommand(root, script);
    await runPublishCommand(root, { ...command, environment: { ...command.environment, ...environment }, withheld });
  }
}

/**
 * Whether the saved hosting can deploy from this site right now, asked before Publish builds or pushes anything. A Worker
 * uses checkWorkerReady, the same check Add Worker ends with, so setup and Publish cannot disagree about a site.
 */
export async function checkHostingReady(root: string, config: PublishConfig): Promise<Result<void, Described>> {
  if (config.customHosting?.deploy === 'script') {
    const script = await checkDeployScript(root, config.customHosting.script);
    return script.ok ? ok(undefined) : script;
  }
  if (config.hosting.provider === 'cloudflare-workers') {
    const ready = await checkWorkerReady(root);
    return ready.ok ? ok(undefined) : ready;
  }
  if (config.hosting.provider === 'netlify') {
    const plan = await netlifyBuildPlan(root);
    return plan.ok ? ok(undefined) : plan;
  }
  return ok(undefined);
}

export async function deployHosting(root: string, config: PublishConfig, environment: Readonly<Record<string, string>> = {}): Promise<void> {
  if (config.customHosting?.deploy === 'script') {
    // The same contract as the publish hooks: a package.json script by name, never a command from the settings file.
    await runPublishScripts(root, [config.customHosting.script], environment);
    return;
  }
  if (config.hosting.provider === 'none') {
    throw new DescribedError(described('error.publish.chooseHosting'));
  }
  if (config.hosting.provider === 'netlify') {
    // Netlify checks the site, picks how to build, and reads back which site it deployed (publishNetlifyDeploy.ts).
    await deployNetlify(root, config.hosting, (command) => runPublishCommandOutput(root, command));
    return;
  }
  const command = hostingCommand(config.hosting);
  if (config.hosting.provider === 'cloudflare-workers' && cloudflareWay(root) === 'cf') {
    const { accountId, project } = config.hosting;
    await deployCloudflareOutput(root, { target: { account: accountId, worker: project, takes: 'everything' }, environment: {} }, (command) =>
      runPublishCommandOutput(root, command),
    );
  } else if (config.hosting.provider === 'cloudflare-workers') {
    await withWorkerAccount(root, config.hosting.accountId, (configuration) =>
      runPublishCommand(root, {
        ...command,
        arguments: [...command.arguments, '--config', configuration],
      }),
    );
  } else {
    await runPublishCommand(root, command);
  }
}

/**
 * Run installed tools only: publishing must never implicitly download executable packages. A package manager may run
 * here too, when Worker setup adds the deploy tool to the site as a development dependency.
 */
export async function runPublishCommand(root: string, command: ExecutableCommand): Promise<void> {
  await runPublishProcess(root, command, 'discard');
}

/** The same run, returning what the command prints as its result. It stays in this process. */
export async function runPublishCommandOutput(root: string, command: ExecutableCommand): Promise<string> {
  return runPublishProcess(root, command, 'keep');
}

async function runPublishProcess(root: string, command: ExecutableCommand, output: 'keep' | 'discard'): Promise<string> {
  const resolved = resolvePublishExecutable(root, command);
  const inherited = command.executable === 'netlify' ? netlifyEnvironment() : publishEnvironment();
  for (const name of command.withheld ?? []) {
    delete inherited[name];
  }
  const environment = {
    ...inherited,
    ...command.environment,
    CI: 'true',
    NO_COLOR: '1',
    npm_config_yes: 'false',
  };
  const argumentsList = [...resolved.arguments];
  const token = process.env['VERCEL_TOKEN'];
  if (command.executable === 'vercel' && token) {
    argumentsList.push('--token', token);
  }
  return new Promise((resolve, reject) => {
    const child = spawn(resolved.executable, argumentsList, {
      cwd: root,
      env: environment,
      shell: false,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Logs may contain credentials from third-party hooks. Keep them out of IPC and UI errors.
    let keptBytes = 0;
    const printed: Buffer[] = [];
    let failure: Described | undefined;
    const stop = (problem: Described) => {
      failure = problem;
      stopPublishProcess(child.pid);
      child.kill('SIGKILL');
    };
    // A build may log a line per page, so output is read and dropped however long it is. Only what is kept as the
    // command's answer is held, up to what one string can hold.
    // Cloudflare's `cf` prints its report, with the address it published to, on the error stream.
    const [answer, other] = command.executable === 'cf' ? [child.stderr, child.stdout] : [child.stdout, child.stderr];
    answer.on('data', (chunk: Buffer) => {
      if (output === 'keep' && failure === undefined) {
        keptBytes += chunk.length;
        if (keptBytes > PLATFORM_LIMITS.stringUnitsMax) {
          stop(described('publish.command.outputLimit'));
        } else {
          printed.push(chunk);
        }
      }
    });
    other.resume();
    const timer = setTimeout(() => stop(described('publish.command.timeLimit')), PUBLISH_LIMITS.commandTimeoutMs);
    child.once('error', () => {
      clearTimeout(timer);
      reject(new DescribedError(described('publish.command.startFailed', { executable: command.executable })));
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && failure === undefined) {
        resolve(Buffer.concat(printed).toString('utf8'));
      } else {
        reject(new DescribedError(failure ?? exitFailed(root, command.executable, String(code))));
      }
    });
  });
}

/** A failed command; when the site's Cloudflare adapter is newer than Stacki has been tested with, that may be why. */
function exitFailed(root: string, executable: string, code: string): Described {
  const untested = untestedAdapter(root);
  return untested === undefined
    ? described('publish.command.exitFailed', { executable, code })
    : described('publish.command.exitFailedUntested', { executable, code, ...untested });
}

export function stopPublishProcess(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      const cleanup = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
      cleanup.on('error', () => undefined);
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // The command may have exited between its timeout and process-group cleanup.
  }
}
