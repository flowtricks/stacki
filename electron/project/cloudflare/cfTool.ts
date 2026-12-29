// Stacki's own copy of Cloudflare's `cf` (publishToolInstall.ts says how a pinned tool is installed and checked), fetched
// the first time a site needs it: to publish a site on @astrojs/cloudflare 15 that has no `cf` of its own, or to make
// cloudflare.config.ts from a Wrangler file. A site made by Stacki, or moved to 15 with it, has its own copy.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { problemOf } from '../../../shared/properties/describedError';
import { described, type Described } from '../../../shared/properties/i18n/messageRef';
import { runPublishCommand } from '../publishCommands';
import { cfAvailable, type ExecutableCommand } from '../publishExecutable';
import {
  appToolsDirectory,
  CF_PIN,
  checkPinnedTool,
  discardWranglerInstall,
  finishToolInstall,
  prepareToolInstall,
  type ToolInstallFailure,
} from '../publishToolInstall';

/** Runs npm in the staging folder; a test stands in for it so nothing is downloaded. */
export type ToolInstaller = (folder: string, command: ExecutableCommand) => Promise<void>;

/** Installs that are out, by tools folder: a publish and a review asked at once share one download. */
const INSTALLING = new Map<string, Promise<Result<undefined, Described>>>();

/** Makes sure `cf` can run for this site: its own copy, else Stacki's. */
export async function ensureCfFor(root: string, install: ToolInstaller = runPublishCommand): Promise<Result<undefined, Described>> {
  return cfAvailable(root) ? ok(undefined) : ensurePinnedCf(install);
}

/** Makes sure Stacki's own pinned copy is there, whole. */
export async function ensurePinnedCf(install: ToolInstaller = runPublishCommand): Promise<Result<undefined, Described>> {
  const tools = appToolsDirectory();
  if (checkPinnedTool(tools, CF_PIN).kind === 'ready') {
    return ok(undefined);
  }
  const out = INSTALLING.get(tools);
  if (out !== undefined) {
    return out;
  }
  const started = installPinnedCf(tools, install).finally(() => INSTALLING.delete(tools));
  INSTALLING.set(tools, started);
  return started;
}

async function installPinnedCf(tools: string, install: ToolInstaller): Promise<Result<undefined, Described>> {
  const plan = prepareToolInstall(tools, CF_PIN);
  if (!plan.ok) {
    return err(installProblem(plan.error));
  }
  try {
    await install(plan.value.staging, { executable: 'npm', arguments: plan.value.arguments, environment: {} });
  } catch (failure: unknown) {
    // The installer's own words can carry registry credentials; only a fixed sentence leaves main.
    console.warn('Stacki could not install cf.', problemOf(failure).message);
    discardWranglerInstall(plan.value);
    return err(described('publish.account.setup.failed', CLOUDFLARE));
  }
  const finished = finishToolInstall(plan.value);
  if (!finished.ok) {
    return err(installProblem(finished.error));
  }
  assert(checkPinnedTool(tools, CF_PIN).kind === 'ready', 'An installed cf can run');
  return ok(undefined);
}

// i18n-ignore: a product name, shown as written in every language.
const CLOUDFLARE = { provider: 'Cloudflare' };

function installProblem(failure: ToolInstallFailure): Described {
  switch (failure) {
    case 'disk':
      return described('publish.account.setup.disk', CLOUDFLARE);
    case 'verify':
      return described('publish.account.setup.verifyFailed', CLOUDFLARE);
    default: {
      const exhaustive: never = failure;
      return exhaustive;
    }
  }
}
