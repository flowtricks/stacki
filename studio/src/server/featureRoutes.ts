import { GITHUB_PUSH_PATH } from '../features/history/gitWorkspaceContract';
import { pageRenameRoute } from '../features/pages/pageRenameServer';
import { gitWorkspaceRoutes, studioGitWorkspace } from '../features/history/gitWorkspaceRoutes';
import { followGitHub, gitHubAhead, type GitHubFollow } from '../features/history/gitWorkspaceActions';
import type { GitWorkspace } from '../features/history/gitWorkspace';
import { readGitWorkspace } from '../features/history/gitWorkspaceStorage';
import { availabilityRoutes } from '../features/publishing/availabilityRoutes';
import { siteRoute } from '../features/publishing/siteRoutes';
import { historyRoutes } from '../features/history/historyRoutes';
import { githubUserSearchRoute } from '../features/roles/githubUserSearchServer';
import { accountRoute } from '../features/publishing/accountRoutes';
import { repositoryRoute } from '../features/publishing/repositoryRoutes';
import { discoveryRoute } from '../features/publishing/discoveryRoutes';
import { workerRoute } from '../features/publishing/workerRoutes';
import { netlifySiteRoute } from '../features/publishing/netlifySiteRoutes';
import { customRoute } from '../features/publishing/customRoutes';
import { metadataRoute } from '../features/settings/projectMetadata';
import { cmsRoutes } from '../features/cms/cmsServer';
import { cmsRemoteRoutes } from '../features/cms/cmsRemoteServer';
import { mediaHostingRoutes } from '../features/assets/mediaHostingServer';
import { appsRoutes } from '../features/apps/appsServer';
import { aiRoute } from '../features/ai/aiRoutes';
import { publishRoute } from '../features/publishing/publishRoutes';
import { componentUsageRoute } from '../features/components/componentUsageServer';
import { propertyRoutes } from '../features/componentProperties/propertyServer';
import { variableRoutes } from '../features/variables/variableServer';
import { seoRoutes } from '../features/seo/seoRoutes';
import { StorageCleanup } from '../features/storage/cleanup';
import { styleFiles, saveSource } from '../features/settings/styleRoutes';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { aiConfiguration } from '../features/ai/agent';
import { ProposalStore } from '../features/ai/proposalStore';
import { Publisher, githubFromEnvironment } from '../features/publishing/publish';
import type { createRooms } from '../features/collaboration/rooms';
import { automaticSync } from '../features/github/automaticSync';
import { RepositorySync } from '../features/github/sync';
import { record, string } from '../shared/validation';
import { described } from '../../vendor/stacki/shared/properties/i18n/messageRef';

export function featureRoutes(root: string, rooms: ReturnType<typeof createRooms>) {
  const repository = githubFromEnvironment(root);
  const history = historyRoutes(root, repository);
  const githubUsers = githubUserSearchRoute(root, repository);
  const availability = availabilityRoutes(root, repository);
  const cms = cmsRoutes(root, rooms);
  const cmsRemote = cmsRemoteRoutes(root);
  const mediaHosting = mediaHostingRoutes(root);
  const apps = appsRoutes(root);
  const variables = variableRoutes(root, rooms);
  const searchFiles = seoRoutes(root, rooms);
  const properties = propertyRoutes(root, rooms);
  const { cleanup, publisher, synchronization, proposals, workspace, follow } = featureServices(root, rooms);
  const git = gitWorkspaceRoutes(root, workspace, rooms, () => publisher.state.kind === 'building');
  return async (request: IncomingMessage, response: ServerResponse, pathname: string, readBody: () => Promise<string>): Promise<boolean> => {
    if (
      (await git(request, response, pathname, readBody)) ||
      (await pageRenameRoute(root, rooms, request, response, pathname, readBody)) ||
      (await siteRoute(root, request, response, pathname)) ||
      (await availability(request, response, pathname)) ||
      (await history(request, response, pathname, readBody)) ||
      (await githubUsers(request, response, pathname)) ||
      (await defaultsCanvasRoute(root, rooms, request, response, pathname, readBody)) ||
      (await metadataRoute(root, rooms, request, response, pathname, readBody)) ||
      (await discoveryRoute(root, request, response, pathname, readBody)) ||
      (await accountRoute(root, request, response, pathname, readBody)) ||
      (await workerRoute(root, request, response, pathname, readBody)) ||
      (await netlifySiteRoute(root, request, response, pathname, readBody)) ||
      (await customRoute(root, request, response, pathname)) ||
      (await repositoryRoute(root, request, response, pathname, readBody)) ||
      (await componentUsageRoute(root, request, response, pathname)) ||
      (await cms(request, response, pathname, readBody)) ||
      (await cmsRemote(request, response, pathname, readBody)) ||
      (await mediaHosting(request, response, pathname, readBody)) ||
      (await apps(request, response, pathname, readBody)) ||
      (await variables(request, response, pathname, readBody)) ||
      (await searchFiles(request, response, pathname, readBody)) ||
      (await properties(request, response, pathname, readBody)) ||
      (await storageRoute(cleanup, request, response, pathname, readBody))
    ) {
      return true;
    }
    if (pathname === '/studio/api/styles' && request.method === 'GET') {
      respond(response, await styleFiles(root, new URL(request.url ?? '/', 'http://studio').searchParams.has('astro')));
      return true;
    }
    if (pathname === '/studio/api/source') {
      respond(response, await saveSource(request, rooms, readBody));
      return true;
    }
    if (await synchronizationRoute(request, response, pathname, readBody, { publisher, synchronization, workspace, follow })) {
      return true;
    }
    if (pathname === GITHUB_PUSH_PATH && request.method === 'POST') {
      respond(response, await followPush(publisher, follow));
      return true;
    }
    if (await publishRoute(publisher, request, response, pathname)) {
      return true;
    }
    if (await aiRoute(proposals, request, response, pathname, readBody)) {
      return true;
    }
    return false;
  };
}
function respond(response: ServerResponse, value: unknown) {
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(value));
}

function featureServices(root: string, rooms: ReturnType<typeof createRooms>) {
  const cleanup = new StorageCleanup(root, rooms.coordinator);
  const repository = githubFromEnvironment(root);
  const synchronization = new RepositorySync(root, repository, rooms);
  const workspace = studioGitWorkspace(root, repository);
  const follow = followFor(root, workspace, rooms, repository !== undefined);
  const publisher = publisherFor(root, rooms, cleanup, synchronization, follow);
  const automatic = automaticSync(synchronization, () => !!repository && rooms.hasClients() && publisher.state.kind !== 'building');
  // The poller lives as long as the process, so syncing continues after a dev server restart. Its timer
  // never keeps Node running, and it only asks GitHub while an editor is connected.
  return {
    cleanup,
    publisher,
    synchronization,
    automatic,
    proposals: new ProposalStore(root, rooms),
    workspace,
    follow,
  };
}

/**
 * The Durable Object's word that GitHub's published branch moved (cloudflare/worker.ts): the same follow as before a
 * publish. It only ever takes commits in that touch no unsaved change, so it needs no role. A running publish follows
 * GitHub itself, so a push during one is left to it.
 */
async function followPush(publisher: Publisher, follow: () => Promise<GitHubFollow>): Promise<GitHubFollow | { readonly kind: 'publishing' }> {
  if (publisher.state.kind === 'building') {
    return { kind: 'publishing' };
  }
  return follow();
}

/**
 * Following GitHub applies only to a project that already has a Git workspace: loading one would otherwise create it,
 * which is the Git panel's decision. Without one, RepositorySync keeps the draft level as before.
 */
function followFor(root: string, workspace: GitWorkspace, rooms: ReturnType<typeof createRooms>, connected: boolean): () => Promise<GitHubFollow> {
  return async () => {
    if (!connected) {
      return { kind: 'current' };
    }
    if ((await readGitWorkspace(root)) === undefined) {
      return { kind: 'current' };
    }
    return followGitHub(root, workspace, rooms);
  };
}

async function storageRoute(cleanup: StorageCleanup, request: IncomingMessage, response: ServerResponse, pathname: string, readBody: () => Promise<string>) {
  if (pathname === '/studio/api/storage' && request.method === 'GET') {
    respond(response, await cleanup.inspect());
    return true;
  }
  if (pathname === '/studio/api/storage/cleanup' && request.method === 'POST') {
    const input = record(JSON.parse(await readBody()));
    respond(response, await cleanup.clean(input['candidates']));
    return true;
  }
  return false;
}

function publisherFor(
  root: string,
  rooms: ReturnType<typeof createRooms>,
  cleanup: StorageCleanup,
  synchronization: RepositorySync,
  follow: () => Promise<GitHubFollow>,
) {
  const publisher = new Publisher(
    root,
    synchronization.repository,
    rooms.coordinator,
    undefined,
    (files, sha) => cleanup.afterPublish(files, sha),
    undefined,
    () => synchronization.latest(),
    rooms.persist,
    undefined,
    follow,
  );
  publisher.subscribe(rooms.publishing);
  return publisher;
}

interface SyncServices {
  readonly publisher: Publisher;
  readonly synchronization: RepositorySync;
  readonly workspace: GitWorkspace;
  readonly follow: () => Promise<GitHubFollow>;
}

async function syncProject(services: SyncServices, root: string, body: string) {
  const { publisher, synchronization } = services;
  if (publisher.state.kind === 'building') {
    return {
      kind: 'failed',
      ...described('publish.studio.error.alreadySyncing'),
    };
  }
  const input = body ? record(JSON.parse(body)) : {};
  if (synchronization.repository !== undefined && (await readGitWorkspace(root)) !== undefined) {
    return followProject(services, input['follow'] === true);
  }
  const side = input['side'];
  return synchronization.sync(side === 'draft' || side === 'github' ? { side, sha: string(input['sha'], 64) } : undefined);
}

/**
 * The Git workspace's answer to the sync poll. A poll only asks whether GitHub is ahead (`behind`): taking commits in
 * resets every open canvas, so it happens only when someone asks for it (`follow`) or before a publish or review.
 */
async function followProject(services: SyncServices, follow: boolean) {
  if (!follow) {
    const ahead = await gitHubAhead(services.workspace);
    return ahead === undefined ? { kind: 'idle' } : { kind: 'behind', sha: ahead };
  }
  const followed = await services.follow();
  switch (followed.kind) {
    case 'current':
      return { kind: 'idle' };
    case 'pulled':
      return { kind: 'synced', sha: followed.sha };
    case 'overlap':
      return { kind: 'overlap', files: followed.files };
    case 'refused':
      return { kind: 'failed', ...described('git.sync.followRefused') };
    default: {
      const unknown: never = followed;
      return unknown;
    }
  }
}
import { defaultsCanvasRoute } from '../features/settings/defaultsCanvasServer';

async function synchronizationRoute(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  readBody: () => Promise<string>,
  services: SyncServices,
) {
  const { publisher, synchronization } = services;
  if (pathname === '/studio/api/status') {
    respond(response, {
      publishing: publisher.state,
      github: !!publisher.github,
      ai: !!aiConfiguration(),
      synchronization: synchronization.state,
    });
    return true;
  }
  if (pathname === '/studio/api/sync' && request.method === 'POST') {
    respond(response, await syncProject(services, synchronization.root, await readBody()));
    return true;
  }
  return false;
}
