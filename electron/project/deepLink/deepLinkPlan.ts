// What a parsed `stacki://` link would do, worked out before anyone is asked: which host it reaches and whether the
// person already uses it, whether they already have the project (a recent project, or the download folder, with the
// same remote), and where a download would go. Reads only: nothing here creates, clones or opens anything.
//
// The host rule: GitHub, GitLab and Bitbucket, plus any host the person's recent projects come from (their own
// company's server, say). A link to any other host is refused with a toast that names it, so a page cannot point
// Stacki at a server the person has never used.
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { remoteFromGitConfig, remoteKey, remoteName, type DeepLinkPage, type GitRemote, type StackiLink } from '../../../shared/ipc/deepLink';
import type { DeepLinkNotice, DeepLinkOffer } from '../../../shared/ipc/deepLinkChannel';
import type { FolderOpenChoice } from '../../../shared/ipc/folderOpen';

export const KNOWN_HOSTS: readonly string[] = ['github.com', 'gitlab.com', 'bitbucket.org'];

export const DEEP_LINK_PLAN_LIMITS = {
  /** Recent projects whose remotes are read (recents.json keeps 12). */
  recentsMax: 12,
  /** `name`, `name-2` … `name-20` in the download folder. */
  folderNamesMax: 20,
} as const satisfies Record<string, number>;

/** The reads a plan makes, so a test can stand in for the disk and git. */
export interface DeepLinkPlanSystem {
  /** The recent projects' folders, newest first. */
  readonly recentProjects: () => readonly string[];
  /** A folder's `origin` as git has it, or undefined. */
  readonly remoteOf: (folder: string) => Promise<string | undefined>;
  /** Where downloads go: the default projects folder. */
  readonly projectsRoot: () => string;
  readonly exists: (target: string) => boolean;
  /** What "Open from folder" makes of a folder (project/folderOpen.ts folderOpenChoice). */
  readonly folderChoice: (folder: string) => Promise<FolderOpenChoice>;
  readonly newId: () => string;
}

/** What Open will do, kept in main beside the offer; the renderer only ever sees the offer. */
export type OfferTarget =
  | {
      readonly kind: 'download';
      readonly remote: GitRemote;
      readonly branch: string | undefined;
      readonly subfolder: string | undefined;
      readonly destination: string;
      readonly page: DeepLinkPage | undefined;
    }
  | { readonly kind: 'open'; readonly projectPath: string; readonly page: DeepLinkPage | undefined };

export type DeepLinkPlan =
  { readonly kind: 'offer'; readonly offer: DeepLinkOffer; readonly target: OfferTarget } | { readonly kind: 'notice'; readonly notice: DeepLinkNotice };

export async function planDeepLink(link: StackiLink, system: DeepLinkPlanSystem): Promise<DeepLinkPlan> {
  switch (link.kind) {
    case 'folder':
      return planFolder(link.folder, link.page, system);
    case 'repo':
      return planRepository(link, system);
    default: {
      const exhaustive: never = link;
      return exhaustive;
    }
  }
}

async function planFolder(folder: string, page: DeepLinkPage | undefined, system: DeepLinkPlanSystem): Promise<DeepLinkPlan> {
  // Only a folder that is an Astro project of its own is offered; a link never creates, copies or searches anything.
  const choice = await system.folderChoice(folder);
  if (choice.kind !== 'astro') {
    return { kind: 'notice', notice: { kind: 'notProject' } };
  }
  const id = system.newId();
  const offer: DeepLinkOffer = { kind: 'folder', id, projectName: path.basename(choice.projectPath), projectPath: choice.projectPath };
  return { kind: 'offer', offer, target: { kind: 'open', projectPath: choice.projectPath, page } };
}

async function planRepository(link: Extract<StackiLink, { readonly kind: 'repo' }>, system: DeepLinkPlanSystem): Promise<DeepLinkPlan> {
  const recents = await recentRemotes(system);
  const key = remoteKey(link.remote);
  const hostsInUse = new Set(recents.map((recent) => recent.remote.host));
  if (!KNOWN_HOSTS.includes(link.remote.host) && !hostsInUse.has(link.remote.host)) {
    return { kind: 'notice', notice: { kind: 'unknownHost', host: link.remote.host } };
  }
  const facts = { projectName: remoteName(link.remote), host: link.remote.host, repositoryPath: link.remote.repositoryPath };
  const recent = recents.find((candidate) => remoteKey(candidate.remote) === key && inSubfolder(candidate.folder, link.subfolder));
  if (recent !== undefined) {
    return existing(recent.folder, facts, link.page, system);
  }
  const root = system.projectsRoot();
  assert(path.isAbsolute(root), 'planRepository: the projects folder is absolute');
  for (let attempt = 1; attempt <= DEEP_LINK_PLAN_LIMITS.folderNamesMax; attempt++) {
    const name = attempt === 1 ? facts.projectName : `${facts.projectName}-${attempt}`;
    const destination = path.join(root, name);
    if (!system.exists(destination)) {
      const id = system.newId();
      const offer: DeepLinkOffer = {
        kind: 'download',
        id,
        ...facts,
        ...(link.branch === undefined ? {} : { branch: link.branch }),
        ...(link.subfolder === undefined ? {} : { subfolder: link.subfolder }),
        destination,
      };
      return {
        kind: 'offer',
        offer,
        target: { kind: 'download', remote: link.remote, branch: link.branch, subfolder: link.subfolder, destination, page: link.page },
      };
    }
    // A folder of that name from an earlier download of the same project is the project the person already has.
    const there = remoteFromGitConfig((await system.remoteOf(destination)) ?? '');
    if (there !== undefined && remoteKey(there) === key) {
      const projectPath = link.subfolder === undefined ? destination : path.join(destination, ...link.subfolder.split('/'));
      if (system.exists(projectPath)) {
        return existing(projectPath, facts, link.page, system);
      }
    }
  }
  return { kind: 'notice', notice: { kind: 'noRoom' } };
}

function existing(
  projectPath: string,
  facts: { readonly projectName: string; readonly host: string; readonly repositoryPath: string },
  page: DeepLinkPage | undefined,
  system: Pick<DeepLinkPlanSystem, 'newId'>,
): DeepLinkPlan {
  assert(path.isAbsolute(projectPath), 'existing: an absolute project folder');
  const id = system.newId();
  return { kind: 'offer', offer: { kind: 'existing', id, ...facts, projectPath }, target: { kind: 'open', projectPath, page } };
}

// The recent projects' remotes, read one at a time (at most twelve short git reads). A folder with no remote, or one
// a link could not name, is left out.
async function recentRemotes(system: DeepLinkPlanSystem): Promise<ReadonlyArray<{ readonly folder: string; readonly remote: GitRemote }>> {
  const found: Array<{ readonly folder: string; readonly remote: GitRemote }> = [];
  for (const folder of system.recentProjects().slice(0, DEEP_LINK_PLAN_LIMITS.recentsMax)) {
    const remote = remoteFromGitConfig((await system.remoteOf(folder)) ?? '');
    if (remote !== undefined) {
      found.push({ folder, remote });
    }
  }
  assert(found.length <= DEEP_LINK_PLAN_LIMITS.recentsMax, 'recentRemotes: bounded by the recents limit');
  return found;
}

// A monorepo link names the site's folder: a recent project of the same repository is that site only when its folder
// ends with the same subfolder.
function inSubfolder(folder: string, subfolder: string | undefined): boolean {
  if (subfolder === undefined) {
    return true;
  }
  const segments = folder.split(/[\\/]/).filter((segment) => segment.length > 0);
  const wanted = subfolder.split('/');
  return segments.slice(-wanted.length).join('/') === wanted.join('/');
}
