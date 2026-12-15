import { assert } from '../../../vendor/stacki/shared/core/assert';
import { record, string } from '../../shared/validation';

/**
 * The container route that takes in what GitHub's published branch gained. The Worker's
 * Durable Object calls it when GitHub reports a push; it holds no lease, because no editor's copy sent it.
 */
export const GITHUB_PUSH_PATH = '/studio/api/github-push';

export const gitWorkspaceLimits = {
  // Cloudflare takes a request body of at most 100 MB, and the Worker holds a manifest in its
  // 128 MB of memory. Neither counts branches: a repository has as many as it has.
  bundleBytes: 96 * 1024 ** 2,
  manifestBytes: 32 * 1024 ** 2,
} as const;
export interface GitWorkspaceBranch {
  readonly name: string;
  readonly head: string;
  readonly workspace: string;
}
export interface GitWorkspaceManifest {
  readonly version: 1;
  readonly revision: string;
  readonly repository: string;
  readonly branch: string;
  readonly branches: readonly GitWorkspaceBranch[];
  readonly remote: readonly { readonly name: string; readonly head: string }[];
  readonly parked: readonly { readonly name: string; readonly head: string }[];
  readonly draft: string | undefined;
  readonly bundle: string | undefined;
}

export function parseGitWorkspaceManifest(input: unknown): GitWorkspaceManifest {
  const value = record(input);
  if (value['version'] !== 1) {
    throw new Error('Unsupported Git workspace version.');
  }
  const repository = string(value['repository'], 200);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || repository.split('/').includes('..')) {
    throw new Error('Invalid Git workspace repository.');
  }
  const branches = parseGitWorkspaceList(value['branches'], (entry) => ({
    name: gitBranchName(entry['name']),
    head: gitRevision(entry['head']),
    workspace: gitDraftNamespace(entry['workspace']),
  }));
  if (new Set(branches.map((entry) => entry.workspace)).size !== branches.length) {
    throw new Error('Git branches require distinct draft namespaces.');
  }
  const branch = gitBranchName(value['branch']);
  if (!branches.some((entry) => entry.name === branch)) {
    throw new Error('The active Git branch is missing.');
  }
  const reference = (entry: Record<string, unknown>) => ({
    name: gitBranchName(entry['name']),
    head: gitRevision(entry['head']),
  });
  return {
    version: 1,
    revision: gitDraftNamespace(value['revision']),
    repository,
    branch,
    branches,
    remote: parseGitWorkspaceList(value['remote'], reference),
    parked: parseGitWorkspaceList(value['parked'], reference),
    draft: value['draft'] === undefined ? undefined : gitRevision(value['draft']),
    bundle: value['bundle'] === undefined ? undefined : gitBundleDigest(value['bundle']),
  };
}

export function gitBranchName(input: unknown): string {
  // GitHub's own ceiling on a branch name.
  const value = string(input, 255);
  if (value === 'HEAD' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) || value.includes('..')) {
    throw new Error('Invalid Git branch name.');
  }
  if (value.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) {
    throw new Error('Invalid Git branch name.');
  }
  return value;
}
export function gitRevision(input: unknown): string {
  const value = string(input, 40);
  if (!/^[a-f0-9]{40}$/.test(value)) {
    throw new Error('Invalid Git revision.');
  }
  return value;
}
export function gitBundleDigest(input: unknown): string {
  const value = string(input, 64);
  if (!/^[a-f0-9]{64}$/.test(value)) {
    throw new Error('Invalid Git checkpoint digest.');
  }
  return value;
}
export function gitDraftNamespace(input: unknown): string {
  const value = string(input, 36);
  if (value !== 'legacy' && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)) {
    throw new Error('Invalid Git draft namespace.');
  }
  return value;
}
export function gitWorkspaceBranch(manifest: GitWorkspaceManifest): GitWorkspaceBranch {
  const branch = manifest.branches.find((entry) => entry.name === manifest.branch);
  if (branch === undefined) {
    throw new Error('Git workspace lost its active branch.');
  }
  return branch;
}
function parseGitWorkspaceList<T extends { readonly name: string }>(input: unknown, parse: (entry: Record<string, unknown>) => T): readonly T[] {
  if (!Array.isArray(input)) {
    throw new Error('Invalid Git workspace branches.');
  }
  const entries = input.map((entry: unknown) => parse(record(entry)));
  if (new Set(entries.map((entry) => entry.name)).size !== entries.length) {
    throw new Error('Duplicate Git workspace branch.');
  }
  return entries;
}

// GitHub's push webhook (cloudflare/gitWorkspaceRoutes.ts githubWebhookRoute). Kept here, free of
// Worker types, so Node tests check the signature and the push rule directly.
export const GITHUB_WEBHOOK_PATH = '/studio/webhook/github';
/** The path the Worker asks the Durable Object to follow GitHub on; outside requests to it never reach the object. */
export const GITHUB_PUSH_INTERNAL_PATH = '/studio/internal/github-push';
export const GITHUB_WEBHOOK_LIMITS = {
  // GitHub caps a delivery at 25 MB, but a push lists at most 20 commits: its payload is far smaller.
  bodyBytesMax: 1024 * 1024,
  secretBytesMin: 16,
} as const satisfies Record<string, number>;

/** Whether `header` is GitHub's signature of `body` with `secret`. The comparison is WebCrypto's, in constant time. */
export async function githubSignatureValid(secret: string, header: string | null, body: Uint8Array<ArrayBuffer>): Promise<boolean> {
  assert(secret.length > 0, 'A webhook secret is set');
  const match = header === null ? null : /^sha256=([0-9a-f]{64})$/.exec(header);
  const hex = match?.[1];
  if (hex === undefined) {
    return false;
  }
  const signature = new Uint8Array(32);
  for (let index = 0; index < signature.length; index++) {
    signature[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  assert(signature.length * 2 === hex.length, 'Every signature byte is read');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, signature, body);
}

export interface GitHubPush {
  readonly ref: string;
  readonly repository: string;
  readonly deleted: boolean;
}

/** The fields of a push delivery Studio reads, or undefined when the payload is not a push. */
export function parseGitHubPush(text: string): GitHubPush | undefined {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!plainObject(input)) {
    return undefined;
  }
  const payload = record(input);
  const owner = payload['repository'];
  const repository = plainObject(owner) ? record(owner)['full_name'] : undefined;
  const ref = payload['ref'];
  if (typeof ref !== 'string' || typeof repository !== 'string') {
    return undefined;
  }
  return { ref, repository, deleted: payload['deleted'] === true };
}

function plainObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A push Studio follows: to its own repository's published branch, and not the branch's deletion. */
export function githubPushFollowed(push: GitHubPush, environment: { readonly GITHUB_REPOSITORY: string; readonly GITHUB_BRANCH: string }): boolean {
  assert(environment.GITHUB_REPOSITORY.length > 0, 'Studio knows its repository');
  if (push.deleted) {
    return false;
  }
  if (push.repository.toLowerCase() !== environment.GITHUB_REPOSITORY.toLowerCase()) {
    return false;
  }
  return push.ref === `refs/heads/${environment.GITHUB_BRANCH || 'main'}`;
}
