// The renderer's side of `stacki://` links (shared/ipc/deepLinkChannel.ts): take what waited, answer an offer, and the
// open project's own link for "Copy open link". The service that holds the links is project/deepLink/deepLinkService.ts.
import { assert } from '../../shared/core/assert';
import { buildStackiLink, parsePage, remoteFromGitConfig, parseBranch, parseSubfolder } from '../../shared/ipc/deepLink';
import type { ProjectOpenLink } from '../../shared/ipc/deepLinkChannel';
import type { DeepLinkService } from '../project/deepLink/deepLinkService';
import type { MainHost } from './mainHost';

/** One git read in the open project; `git()` from lib/nodeTools.ts in main. */
export type ReadGit = (projectPath: string, args: readonly string[]) => Promise<{ readonly stdout: string }>;

export function registerDeepLinkHandlers(host: Pick<MainHost, 'ipcMain' | 'openProject'>, service: DeepLinkService, readGit: ReadGit): void {
  host.ipcMain.handle('deepLink:take', () => service.take());
  host.ipcMain.handle('deepLink:answer', (_event, { id, answer }) => service.answer(id, answer));
  host.ipcMain.handle('deepLink:projectLink', async (_event, { page }) => {
    // The open project main holds, never a path the page names: the link describes what is open.
    const projectPath = host.openProject();
    if (projectPath === undefined) {
      return { kind: 'none' };
    }
    return projectOpenLink(projectPath, page, readGit);
  });
}

/**
 * The link that opens `projectPath` as it is now: its `origin` (any credential in it dropped), its branch, the folder
 * it sits in inside the repository, and `page` when it is a page a link may name. None when there is no remote a
 * link can carry; a branch or folder a link cannot carry is left out rather than written wrong.
 */
export async function projectOpenLink(projectPath: string, page: string | undefined, readGit: ReadGit): Promise<ProjectOpenLink> {
  const remote = remoteFromGitConfig(await readOrEmpty(readGit, projectPath, ['remote', 'get-url', 'origin']));
  if (remote === undefined) {
    return { kind: 'none' };
  }
  const branch = parseBranch(await readOrEmpty(readGit, projectPath, ['branch', '--show-current']));
  const prefix = (await readOrEmpty(readGit, projectPath, ['rev-parse', '--show-prefix'])).replace(/\/$/, '');
  const subfolder = prefix.length === 0 ? undefined : parseSubfolder(prefix);
  if (subfolder !== undefined && !subfolder.ok) {
    // A link without the folder would open the repository's root, which is not this project.
    return { kind: 'none' };
  }
  const landing = page === undefined ? undefined : parsePage(page);
  const link = buildStackiLink({
    kind: 'repo',
    remote,
    ...(branch.ok ? { branch: branch.value } : {}),
    ...(subfolder === undefined ? {} : { subfolder: subfolder.value }),
    ...(landing?.ok === true ? { page: landing.value } : {}),
  });
  if (link === undefined) {
    return { kind: 'none' };
  }
  assert(link.startsWith('stacki://open?repo='), 'projectOpenLink: a repository link');
  return { kind: 'link', link };
}

async function readOrEmpty(readGit: ReadGit, projectPath: string, args: readonly string[]): Promise<string> {
  try {
    return (await readGit(projectPath, args)).stdout.trim();
  } catch {
    // No remote, a detached head, not a repository: each is simply not part of the link.
    return '';
  }
}
