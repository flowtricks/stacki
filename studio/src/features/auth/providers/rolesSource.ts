// Goal: `.stacki/roles.json` as the Worker sees it, for the built-in providers' edit policy.
// The file lives in Git, so the Worker reads the published branch through the GitHub App (the same credentials publishing
// uses). It is cached briefly: `cached` checks (every request) reuse an answer for `cacheMs`, `fresh` checks (sign-in) read
// again. If GitHub is unreachable an older answer serves for `staleMs`, so an outage does not lock every editor out; with
// no answer at all the policy fails closed.
import { parseProjectRolesSource, type ProjectRoles } from '../../../../vendor/stacki/shared/properties/projectRoles';
import { GitHubRepository, type GitHubConfig } from '../../github/github';
import { GitHubRequestError } from '../../github/githubErrors';

// `refreshMs`: how long one read may be refreshing before another read stops waiting for its answer and loads the file itself.
export const ROLES_SOURCE_LIMITS = { cacheMs: 60_000, staleMs: 3_600_000, refreshMs: 10_000 } as const satisfies Record<string, number>;

/** `none`: the repository has no roles file. `invalid`: it exists but does not parse, so it grants nobody anything. */
export type RolesState = { readonly kind: 'none' } | { readonly kind: 'invalid' } | { readonly kind: 'roles'; readonly roles: ProjectRoles };

export interface RolesSource {
  /** Throws when GitHub cannot be reached and no recent answer exists. */
  readonly read: (freshness: 'cached' | 'fresh') => Promise<RolesState>;
}

export function parseRolesState(source: string | undefined): RolesState {
  if (source === undefined) {
    return { kind: 'none' };
  }
  try {
    return { kind: 'roles', roles: parseProjectRolesSource(source) };
  } catch {
    return { kind: 'invalid' };
  }
}

/** A source that loads the file text (undefined when absent) and caches the parsed answer. */
export function createRolesSource(load: () => Promise<string | undefined>, now: () => number = Date.now): RolesSource {
  let answer: { readonly state: RolesState; readonly at: number } | undefined;
  // Only the answer is shared between reads, never a promise. On Workers a promise belongs to the request that created
  // it: when that request ends first (the visitor closed the tab), every other request awaiting it fails with "This
  // promise was created by a request that has since ended", and a promise kept here would fail every later read too.
  // So each read that needs GitHub loads the file itself, and this time only says that one of them is already doing so.
  let refreshingUntil = 0;
  const refresh = async (): Promise<RolesState> => {
    try {
      const state = parseRolesState(await load());
      answer = { state, at: now() };
      return state;
    } catch (error) {
      if (answer !== undefined && now() - answer.at < ROLES_SOURCE_LIMITS.staleMs) {
        return answer.state;
      }
      throw error;
    }
  };
  return {
    read: async (freshness) => {
      if (freshness === 'fresh') {
        return refresh();
      }
      if (answer !== undefined) {
        const age = now() - answer.at;
        // While another read refreshes, the older answer serves (as it would in an outage) instead of a second load.
        if (age < ROLES_SOURCE_LIMITS.cacheMs || (age < ROLES_SOURCE_LIMITS.staleMs && now() < refreshingUntil)) {
          return answer.state;
        }
      }
      // A time, not a flag: a read whose request ends mid-load never comes back to clear a flag.
      refreshingUntil = now() + ROLES_SOURCE_LIMITS.refreshMs;
      try {
        return await refresh();
      } finally {
        refreshingUntil = 0;
      }
    },
  };
}

export function createGitHubRolesSource(config: GitHubConfig): RolesSource {
  return createRolesSource(async () => {
    const repository = new GitHubRepository(config);
    const token = await repository.installationToken();
    try {
      return await repository.read('.stacki/roles.json', config.branch, token);
    } catch (error) {
      if (error instanceof GitHubRequestError && error.status === 404) {
        return undefined;
      }
      throw error;
    }
  });
}
