// Deploys what a build with @astrojs/cloudflare 15 made, with Cloudflare's `cf`.
//
// `cf` keeps a sign-in of its own and does not read Wrangler's, so without help everyone connected in Publish settings
// would have to sign in a second time. The settings screen signs in with Wrangler, and `wrangler auth token` hands out
// that sign-in's token; it goes to `cf` in the one variable `cf` looks at first, for the length of the command, and is
// never written or shown. A token this computer already sets in that variable is used as it is.
import { assert } from '../../../shared/core/assert';
import { record, text } from '../../../shared/core/boundary';
import { DescribedError, problemOf } from '../../../shared/properties/describedError';
import { described } from '../../../shared/properties/i18n/messageRef';
import { discoveryCommand } from '../publishDiscoveryCommand';
import type { ExecutableCommand } from '../publishExecutable';
import { aimCloudflareOutput, type OutputTarget } from './buildOutput';

type Variables = Readonly<Record<string, string>>;

/** The sign-in as `cf` reads it from its environment. A test stands in for it, so no real sign-in is read. */
export type CloudflareSignIn = (root: string) => Promise<Variables>;

/**
 * Variables of this computer that would send a deploy to another Worker, account or sign-in than the chosen one. The
 * first two are what Cloudflare's own build servers set.
 */
const WITHHELD: readonly string[] = [
  'CLOUDFLARE_CI_OVERRIDE_WORKER_NAME',
  'CLOUDFLARE_CI_MATCH_WORKER_TAG',
  'CLOUDFLARE_AUTH_PROFILE',
  'CLOUDFLARE_ENV',
  'CF_ACCOUNT_ID',
  'CF_API_TOKEN',
];

export interface OutputDeploy {
  readonly target: OutputTarget;
  /** What a destination's publish announces to hooks and tools; empty for production. */
  readonly environment: Variables;
  readonly signIn?: CloudflareSignIn;
}

export async function deployCloudflareOutput(
  root: string,
  { target, environment, signIn = wranglerSignIn }: OutputDeploy,
  run: (command: ExecutableCommand) => Promise<string>,
): Promise<string> {
  const aimed = await aimCloudflareOutput(root, target);
  if (!aimed.ok) {
    throw new DescribedError(aimed.error);
  }
  let credentials: Variables;
  try {
    credentials = await signIn(root);
  } catch (failure: unknown) {
    console.warn('Stacki could not read the Cloudflare sign-in.', problemOf(failure).message);
    throw new DescribedError(described('publish.cloudflare.signIn'));
  }
  assert(Object.keys(credentials).length > 0, 'A deploy never falls back on another sign-in of cf');
  return run({
    executable: 'cf',
    arguments: ['deploy', '--prebuilt'],
    environment: { ...environment, ...credentials, CLOUDFLARE_ACCOUNT_ID: target.account, CF_SEND_TELEMETRY: 'false', DO_NOT_TRACK: '1' },
    withheld: WITHHELD,
  });
}

export async function wranglerSignIn(root: string): Promise<Variables> {
  const own = process.env['CLOUDFLARE_API_TOKEN'];
  if (own !== undefined && own !== '') {
    return { CLOUDFLARE_API_TOKEN: own };
  }
  const signedIn = record(await discoveryCommand(root, 'wrangler', ['auth', 'token', '--json']));
  if (signedIn['type'] === 'api_key') {
    return { CLOUDFLARE_API_KEY: secret(signedIn['key']), CLOUDFLARE_EMAIL: secret(signedIn['email']) };
  }
  return { CLOUDFLARE_API_TOKEN: secret(signedIn['token']) };
}

function secret(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('The Cloudflare sign-in is empty.');
  }
  return value;
}
