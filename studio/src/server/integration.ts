// i18n-ignore-file: HTTP API fallback text on the Studio server: it has no language, and the editor shows its own sentence for a failed request.
import { PREVIEW_ERROR_BEACON } from '../features/preview/previewHandshake';
import { withGitWorkspaceLease, isGitWorkspaceRead } from '../features/history/gitWorkspaceLease';
import { GITHUB_PUSH_PATH } from '../features/history/gitWorkspaceContract';
import { createAstroNotifications } from '../features/notifications/astroNotificationServer';
import { readPackagePreviews } from '../../vendor/stacki/electron/lib/componentSources';
import { METADATA_FILES } from '../../vendor/stacki/shared/properties/projectMetadata';
import { readProjectFolders } from '../../vendor/stacki/electron/lib/projectFolders';
import { configOf } from '../../vendor/stacki/shared/properties/projectFolders';
import { isDefaultsCanvas } from '../../vendor/stacki/shared/properties/defaultsCanvas';
import { instrumentVariant } from '../features/preview/variantRuntime';
import { mutateAsset } from '../features/assets/assetOperations';
import { relinkMovedDefaults } from '../features/settings/projectMetadata';
import { describeReplacementRefusal } from '../../vendor/stacki/shared/properties/mediaHosting';
import { configureRenderPush } from '../features/preview/renderPushServer';
import { managedAsset, MEDIA_EXT } from '../features/assets/assetStateTypes';
import { PASTE_REQUEST_BYTES_MAX, importStudioPasteImages } from '../features/assets/pasteImagesServer';
import { assetFolderPath } from '../features/assets/assetFolders';
import { readAssetState, saveAssetState } from '../features/assets/assetState';
import { reauthorizeConnection } from '../features/collaboration/connectionLease';
import { projectCatalogs } from '../features/project/projectCatalogs';
import { sourceWatch } from '../features/project/sourceWatch';
import { parseProfile } from '../features/auth/profile';
import { requestPerson } from '../features/auth/requestPerson';
import { GITHUB_PROVIDER_ID, identityProvider } from '../../vendor/stacki/shared/properties/memberIdentity';
import { parseStudioChunkPath, studioChunkContentType, STUDIO_CHUNK_CACHE_CONTROL, STUDIO_CHUNK_DIRECTORY } from '../shared/studioChunks';
import type { Duplex } from 'node:stream';
import type { AstroIntegration } from 'astro';
import { readFile, writeFile, access, mkdir } from 'node:fs/promises';
import { prepareStudioLocal } from '../../vendor/stacki/electron/previewServer/studioLocalMove';
import { STUDIO_STATE_DIRECTORY } from '../../vendor/stacki/shared/properties/studioLocal';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { markSourceFile, sectionGuardPlugin } from '../../vendor/stacki/electron/previewServer/previewMarkers';
import { componentPreviewPlugin, previewSupportFiles, renderComponentPreviewPage } from '../../vendor/stacki/electron/previewServer/componentPreview';
import { CANVAS_ROUTE_FILE, CANVAS_ROUTE_PATTERN } from '../../vendor/stacki/electron/previewServer/canvasRoute';
import { astroConfigFile, configImportFiles } from '../../vendor/stacki/electron/preview/configImports';
import { createRooms } from '../features/collaboration/rooms';
import { assert } from '../../vendor/stacki/shared/core/assert';
import { safePath, preparePath, readSource } from '../features/project/projectServer';
import { filePath, sourcePath, string, record } from '../shared/validation';
import { bodyBytes, routeBody } from './boundedBody';
import { SOURCE_REQUEST_BYTES_MAX } from '../shared/dataFileLimit';
import { featureRoutes } from './featureRoutes';
import { DescribedError } from '../../vendor/stacki/shared/properties/describedError';
import { ReferencedError } from '../shared/referencedError';
import { fileStamps, parseFileStampRequest } from '../features/apps/pageFileStamps';
import { saveAsset } from '../features/storage/assetStorage';
import { interceptBrowserReloads } from '../features/preview/browserReloads';
import { slashRedirect } from './pageNavigation';
import { assertRouteAllowed, connectionRole, requestRole, RoleRefusal, routeRule } from '../features/roles/serverAccess';
import type { RoleView } from '../../vendor/stacki/shared/properties/projectRoles';
import { assertEditorRequest, routeReadsBody } from '../features/roles/editorRoutes';
import { CodeRefusal } from '../features/roles/codeGuard';
import { assertCreateAllowed } from '../features/roles/writeRules';

interface Options {
  readonly root: string;
  readonly assets: string;
  readonly port: number;
  readonly editing?: 'source' | 'draft';
}
interface PreviewOptions extends Options {
  readonly trailingSlash: 'always' | 'never' | 'ignore';
}
import type { ViteDevServer, Plugin } from 'vite';
declare global {
  var stackiStudioIntegration: ((options: Options) => AstroIntegration) | undefined;
}

// Astro restarts the dev server by evaluating the config again, and with it a second copy of this whole
// module. Only the first copy ever runs: its workspace runtimes, Git leases and error classes are module
// state, and a second copy beside them would not see a running Git command or a storage recovery.
export default function studio(options: Options): AstroIntegration {
  globalThis.stackiStudioIntegration ??= studioIntegration;
  return globalThis.stackiStudioIntegration(options);
}
interface StudioRuntime {
  readonly rooms: ReturnType<typeof createRooms>;
  readonly features: ReturnType<typeof featureRoutes>;
}

// A dev server serves one workspace. The margin is for tests, which make many in one process.
const RUNTIMES_MAX = 64;
const runtimes = new Map<string, StudioRuntime>();

/**
 * The shared documents, queues and services of one workspace, made once per process.
 *
 * Why: a dev server restarts while Studio is in use, often because a pull rewrote a file it watches.
 * Vite's restart reuses the plugins, and Astro's runs the integration again while the old server may
 * still be inside a Git command. Either way the new server must serve the same documents, Git queue,
 * publish state and edit coordinator: a second set would run Git beside the first over one index.
 */
export function studioRuntime(root: string): StudioRuntime {
  assert(root.length > 0, 'A Studio runtime belongs to a workspace');
  const existing = runtimes.get(root);
  if (existing) {
    return existing;
  }
  assert(runtimes.size < RUNTIMES_MAX, 'Studio runtimes stay bounded');
  const rooms = createRooms(root);
  const runtime = { rooms, features: featureRoutes(root, rooms) };
  runtimes.set(root, runtime);
  return runtime;
}

function studioIntegration(options: Options): AstroIntegration {
  let prioritizeRequests = () => {};
  const { rooms, features } = studioRuntime(options.root);
  return {
    name: 'astro-studio-cms',
    hooks: {
      'astro:server:setup': ({ server }) => {
        prioritizeRequests = () => prioritizeStudioRequests(server);
      },
      'astro:server:start': () => prioritizeRequests(),
      'astro:config:setup': async ({ updateConfig, addMiddleware, injectRoute, addWatchFile, command, config }) => {
        if (command === 'dev') {
          watchProjectConfig(options, addWatchFile);
          // `.stacki/studio/` ignores its own contents; an older `.studio-state` moves in.
          prepareStudioLocal(options.root);
          await mkdir(path.join(options.root, STUDIO_STATE_DIRECTORY), { recursive: true });
          const entrypoint = path.join(options.root, '.stacki/studio/state/component-preview.astro');
          // The route's globs follow the project's component folders (.stacki/folders.json) at start.
          await writeFile(entrypoint, renderComponentPreviewPage(configOf(readProjectFolders(options.root))));
          // The page imports the recipe node, attempt and guard components from beside it, as Desktop's
          // dev server writes them (electron/handlers/devServers.ts); a missing one fails every preview.
          for (const [name, text] of Object.entries(previewSupportFiles())) {
            await writeFile(path.join(path.dirname(entrypoint), name), text);
          }
          injectRoute({ pattern: '/__avb/preview', entrypoint });
          // Canvas pages render on a route of their own, its page written beside (previewServer/canvasRoute.ts).
          injectRoute({ pattern: CANVAS_ROUTE_PATTERN, entrypoint: path.join(path.dirname(entrypoint), CANVAS_ROUTE_FILE) });
        }
        addMiddleware({
          entrypoint: path.join(options.assets, 'previewMiddleware.mjs'),
          order: 'pre',
        });
        updateConfig({
          vite: {
            plugins: [
              sourceWatch(),
              componentPreviewPlugin([options.root], readPackagePreviews),
              previewPlugin({ ...options, trailingSlash: config.trailingSlash }, features, rooms),
              // One component that throws renders as a placeholder; the rest of the page renders (sectionGuard.ts).
              sectionGuardPlugin(),
            ],
          },
        });
      },
    },
  };
}
/**
 * Restarts this dev server when the project's Astro config, or a local file it imports, changes.
 *
 * Why: Studio starts Astro with its own config (`astro.studio.config.ts`), which imports the project's, and Astro
 * restarts by itself only when the config it was started with changes: an edit to the project's config was never
 * loaded. Astro loads a TypeScript config through a new Vite server each time, so the restart reads the project's
 * config and every file it imports afresh. A config that does not load keeps the server on the last one that did
 * (Astro's "Continuing with previous valid configuration").
 *
 * Not for the Studio Desktop starts (`editing: 'source'`): Desktop restarts the whole preview, Studio with it, when
 * the same files change (electron/preview/restartWatcher.ts), so a restart in place here would only be a second one.
 * The list is read on every start and restart, so a new import is followed from the next one.
 */
function watchProjectConfig(options: Options, addWatchFile: (path: string) => void): void {
  if (options.editing === 'source') {
    return;
  }
  const config = astroConfigFile(path.resolve(options.root));
  if (config === undefined) {
    return;
  }
  addWatchFile(config);
  for (const file of configImportFiles(config)) {
    addWatchFile(file);
  }
}

function prioritizeStudioRequests(server: ViteDevServer): void {
  // Astro prepends route policy after Vite configureServer and server:setup.
  // At server:start, move only our authenticated namespace ahead of site routing.
  const index = server.middlewares.stack.findIndex((entry) => typeof entry.handle === 'function' && entry.handle.name === 'studioRequests');
  if (index >= 0) {
    const [entry] = server.middlewares.stack.splice(index, 1);
    if (entry) {
      server.middlewares.stack.unshift(entry);
    }
  }
}

function previewPlugin(options: PreviewOptions, features: ReturnType<typeof featureRoutes>, rooms: ReturnType<typeof createRooms>): Plugin {
  return {
    name: 'studio-preview-markers',
    apply: 'serve',
    enforce: 'pre',
    load(id: string) {
      if (id.includes('?')) {
        return undefined;
      }
      const marked = markSourceFile(id, [options.root]);
      return marked
        ? instrumentVariant(marked.code, path.relative(options.root, id).split(path.sep).join('/'), path.join(options.assets, 'variantRuntime.mjs')) +
            (marked.page
              ? `\n<meta name="studio-parent-origin" content="${process.env['STUDIO_PARENT_ORIGIN'] ?? ''}">` +
                `\n<script is:inline>${PREVIEW_ERROR_BEACON}</script>` +
                '\n<script is:inline type="module" src="/studio/morph.js"></script>\n<script is:inline type="module" async src="/studio/preview.js"></script>'
              : '')
        : undefined;
    },
    configureServer(server: ViteDevServer) {
      configureStudioServer(server, options, features, rooms);
      server.httpServer?.once('close', () => rooms.release());
      // `astro:server:start` runs for the first server only. A restarted one must move Studio's routes ahead
      // of the site's again, once every plugin has added its middleware: when it starts listening.
      server.httpServer?.once('listening', () => prioritizeStudioRequests(server));
    },
  };
}

function authorized(request: IncomingMessage, options: Options) {
  const token = process.env['STUDIO_CONTAINER_TOKEN'];
  if (token) {
    return request.headers['x-studio-token'] === token;
  }
  const host = request.headers.host;
  const allowed = [`localhost:${options.port}`, `127.0.0.1:${options.port}`, `[::1]:${options.port}`];
  if (!host || !allowed.includes(host)) {
    return false;
  }
  const origin = request.headers.origin;
  return !origin || origin === `http://${host}`;
}
async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: Options,
  features: ReturnType<typeof featureRoutes>,
  rooms: ReturnType<typeof createRooms>,
  catalogs: ReturnType<typeof projectCatalogs>,
) {
  if (!authorized(request, options)) {
    json(response, 403, { error: 'Unauthorized studio request' });
    return;
  }
  const work = () => handleRequestInWorkspace(request, response, options, features, rooms, catalogs);
  const pathname = new URL(request.url ?? '/', 'http://studio').pathname;
  // A GitHub push is followed without a lease; the follow locks the workspace itself.
  if (request.method === 'GET' || request.method === 'HEAD' || isGitWorkspaceRead(pathname) || pathname === GITHUB_PUSH_PATH) {
    return work();
  }
  const expected = request.headers['x-studio-workspace'];
  return withGitWorkspaceLease(options.root, typeof expected === 'string' ? expected : undefined, work);
}
async function handleRequestInWorkspace(
  request: IncomingMessage,
  response: ServerResponse,
  options: Options,
  features: ReturnType<typeof featureRoutes>,
  rooms: ReturnType<typeof createRooms>,
  catalogs: ReturnType<typeof projectCatalogs>,
) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!authorized(request, options)) {
    json(response, 403, { error: 'Unauthorized studio request' });
    return;
  }
  const url = new URL(request.url ?? '/', 'http://studio');
  if (url.pathname === '/studio/api/session') {
    json(response, 200, { kind: 'local', editing: options.editing ?? 'draft' });
    return;
  }
  // Project roles: a write the sender's role does not allow is refused before any handler runs.
  let received: Promise<string> | undefined;
  // Each route reads within its own bound; the CMS route's is the data-file one (boundedBody.ts).
  const readBody = () => (received ??= routeBody(request, url.pathname));
  if (!(await roleAllows(request, response, options.root, url.pathname, readBody))) {
    return;
  }
  if (await features(request, response, url.pathname, readBody)) {
    return;
  }
  if (url.pathname === '/studio/api/preview-url' && request.method === 'GET') {
    sendPreviewURL(request, response, url);
    return;
  }
  if (url.pathname === '/studio/api/assets' && request.method === 'POST') {
    const input: unknown = JSON.parse(await body(request));
    const { moved, ...answer } = { moved: undefined, ...(await rooms.coordinator.run(() => mutateAsset(options.root, input))) };
    if (moved !== undefined) {
      await relinkMovedDefaults(options.root, rooms, moved);
    }
    json(response, 200, answer);
    return;
  }
  if (url.pathname === '/studio/api/assets' && request.method === 'GET') {
    await sendCatalog(response, catalogs.assets);
    return;
  }
  if (url.pathname === '/studio/api/project' && request.method === 'GET') {
    await sendCatalog(response, catalogs.project);
    return;
  }
  if (request.method === 'GET' && (await sendSourceRead(response, url, options, catalogs))) {
    return;
  }
  if (url.pathname === '/studio/api/asset' && request.method === 'GET') {
    await sendAsset(response, options.root, url);
    return;
  }
  if (url.pathname === '/studio/api/create' && request.method === 'POST') {
    await createFile(await requestRole(options.root, request), readBody, response, options, rooms);
    return;
  }
  // The modification stamps a Stacki app's page index keys its cache by (pageFileStamps.ts).
  if (url.pathname === '/studio/api/file-stamps' && request.method === 'POST') {
    json(response, 200, await fileStamps(options.root, parseFileStampRequest(JSON.parse(await readBody()))));
    return;
  }
  if (url.pathname === '/studio/api/upload' && request.method === 'POST') {
    await uploadAsset(request, response, options, rooms, url);
    return;
  }
  // A paste's images: carried, or fetched under the same rules as Desktop's (features/assets/pasteImagesServer.ts).
  if (url.pathname === '/studio/api/paste-images' && request.method === 'POST') {
    const received = (await bodyBytes(request, PASTE_REQUEST_BYTES_MAX)).toString('utf8');
    json(response, 200, await importStudioPasteImages(options.root, received, (write) => rooms.coordinator.run(write)));
    return;
  }
  const chunk = parseStudioChunkPath(url.pathname);
  if (chunk !== undefined) {
    // The name matched a strict pattern with no slash or dot in it, so it cannot leave the chunk directory.
    const bytes = await readFile(path.join(options.assets, STUDIO_CHUNK_DIRECTORY, `${chunk.name}.${chunk.extension}`)).catch(() => undefined);
    if (bytes === undefined) {
      json(response, 404, { error: 'Not found' });
      return;
    }
    response.setHeader('Content-Type', studioChunkContentType(chunk));
    response.setHeader('Cache-Control', STUDIO_CHUNK_CACHE_CONTROL);
    response.end(bytes);
    return;
  }
  const name = url.pathname === '/studio' || url.pathname === '/studio/' ? 'index.html' : url.pathname.slice('/studio/'.length);
  if (!['index.html', 'studio.js', 'studio.css', 'preview.js', 'morph.js'].includes(name)) {
    json(response, 404, { error: 'Not found' });
    return;
  }
  response.setHeader('Content-Type', mime(name));
  response.end(await readFile(path.join(options.assets, name)));
}
async function roleAllows(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  pathname: string,
  readBody: () => Promise<string>,
): Promise<boolean> {
  const rule = routeRule(request.method, pathname);
  if (rule === undefined) {
    return editorAllows(request, response, root, pathname, readBody);
  }
  try {
    const role = await requestRole(root, request);
    assertRouteAllowed(role, rule, rule.kind === 'metadata' ? await readBody() : '');
    assertEditorRequest(role, pathname, routeReadsBody(role, pathname) ? await readBody() : '');
    return true;
  } catch (error) {
    if (error instanceof RoleRefusal) {
      json(response, 403, { error: error.message });
      return false;
    }
    throw error;
  }
}
// A write with no rule of its own is still a write: a limited role's options apply to it too. A request that
// carries no identity is left to the route, as before (a role cannot be resolved for it).
async function editorAllows(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  pathname: string,
  readBody: () => Promise<string>,
): Promise<boolean> {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === undefined) {
    return true;
  }
  const role = await requestRole(root, request).catch(() => undefined);
  if (role === undefined) {
    return true;
  }
  try {
    assertEditorRequest(role, pathname, routeReadsBody(role, pathname) ? await readBody() : '');
    return true;
  } catch (error) {
    if (error instanceof RoleRefusal) {
      json(response, 403, { error: error.message });
      return false;
    }
    throw error;
  }
}
function mime(file: string): string {
  const extension = path.extname(file).slice(1);
  return (
    (
      {
        html: 'text/html; charset=utf-8',
        js: 'text/javascript',
        css: 'text/css',
        svg: 'image/svg+xml',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        avif: 'image/avif',
        gif: 'image/gif',
        pdf: 'application/pdf',
        mp4: 'video/mp4',
      } as Record<string, string>
    )[extension] ?? 'application/octet-stream'
  );
}
async function sendCatalog(response: ServerResponse, read: () => Promise<{ readonly value: unknown; readonly timing: string }>) {
  const catalog = await read();
  response.setHeader('Server-Timing', catalog.timing);
  json(response, 200, catalog.value);
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(value));
}
async function body(request: IncomingMessage) {
  return (await bodyBytes(request, SOURCE_REQUEST_BYTES_MAX)).toString('utf8');
}

function configureStudioServer(
  server: ViteDevServer,
  options: PreviewOptions,
  features: ReturnType<typeof featureRoutes>,
  rooms: ReturnType<typeof createRooms>,
) {
  const render = configureRenderPush(server, options.port, options.root);
  // Vite owns source invalidation. Rendering immediately after a room write
  // races its watcher and renders the same edit again when HMR finishes.
  interceptBrowserReloads(server, render.invalidate);
  const stopRenderTiming = rooms.onWrite((_file, mode) => render.sourceWritten(mode));
  server.httpServer?.once('close', stopRenderTiming);
  const subscribe = createAstroNotifications(server, options.root);
  configureStudioRequests(server, options, features, rooms, subscribe);
  server.httpServer?.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? '/', 'http://studio');
    if (url.pathname !== '/studio/sync') {
      return;
    }
    if (!authorized(request, options)) {
      socket.destroy();
      return;
    }
    void withGitWorkspaceLease(options.root, url.searchParams.get('workspace') ?? undefined, () => rooms.get(url.searchParams.get('file') ?? ''))
      .then((room) => {
        rooms.sockets.handleUpgrade(request, socket, head, (client) =>
          room.attach(
            client,
            process.env['STUDIO_CONTAINER_TOKEN'] ? presence(request) : undefined,
            reauthorizeConnection(request),
            url.searchParams.get('participant') ?? undefined,
            // Edits over the socket answer to the same roles as the HTTP write routes.
            connectionRole(options.root, request),
          ),
        );
      })
      .catch(() => socket.destroy());
  });
  configureProjectWatching(server, options.root, rooms);
}

// Who a hosted collaboration connection is, for the other editors' presence. A GitHub person keeps their GitHub id (the
// avatar); another provider's person is shown by name under their provider-qualified identity.
function presence(request: IncomingMessage) {
  const person = requestPerson(request);
  if (identityProvider(person.identity) !== GITHUB_PROVIDER_ID) {
    return { key: person.identity, login: person.name };
  }
  return parseProfile({ login: request.headers['x-studio-user'], id: Number(request.headers['x-studio-user-id']) });
}

function configureProjectWatching(server: ViteDevServer, root: string, rooms: ReturnType<typeof createRooms>) {
  server.watcher.on('all', (event, file) => {
    if (['change', 'add', 'unlink'].includes(event) && /\.(astro|json|md|mdx|mdoc|markdown|[cm]?[jt]sx?|yaml|yml|toml|csv|tsv|ndjson)$/.test(file)) {
      server.ws.send({ type: 'custom', event: 'studio:cms-changed' });
    }
  });
  server.watcher.on('change', (file) => {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const metadata = Object.values(METADATA_FILES).some((name) => name === relative);
    if (relative.startsWith('src/') || metadata || isDefaultsCanvas(relative)) {
      void rooms.changed(relative);
    }
    if (/^(src|public)\/.+\.css$/.test(relative)) {
      server.ws.send({ type: 'custom', event: 'studio:css-changed' });
    }
  });
}

// The Worker adds its container token and the viewer's session to every request it forwards. Sockets are upgraded
// elsewhere and keep theirs.
const STUDIO_CREDENTIALS: ReadonlySet<string> = new Set(['x-studio-token', 'x-studio-session']);
function withholdStudioCredentials(request: IncomingMessage) {
  for (const name of STUDIO_CREDENTIALS) {
    delete request.headers[name];
  }
  // A site server may rebuild its request from the raw list: names and values alternate.
  for (let index = request.rawHeaders.length - 2; index >= 0; index -= 2) {
    if (STUDIO_CREDENTIALS.has(request.rawHeaders[index]?.toLowerCase() ?? '')) {
      request.rawHeaders.splice(index, 2);
    }
  }
}

// Reads of a project file: its source, what its call to one of its imports
// returns, sampled for the binding picker (valueSampler.ts), or the source of
// a module it imports (importSource.ts). False: not a read.
async function sendSourceRead(response: ServerResponse, url: URL, options: Options, catalogs: ReturnType<typeof projectCatalogs>): Promise<boolean> {
  if (url.pathname === '/studio/api/file') {
    const file = sourcePath(url.searchParams.get('file'));
    json(response, 200, { file, source: await readSource(options.root, file) });
    return true;
  }
  if (url.pathname === '/studio/api/sample-value') {
    const file = sourcePath(url.searchParams.get('file'));
    const spec = string(url.searchParams.get('spec'), 500);
    const name = string(url.searchParams.get('name'), 200);
    json(response, 200, await catalogs.values({ file, spec, name }));
    return true;
  }
  if (url.pathname === '/studio/api/page-entries') {
    json(response, 200, await catalogs.templateEntries(sourcePath(url.searchParams.get('page'))));
    return true;
  }
  if (url.pathname === '/studio/api/import-source') {
    const file = sourcePath(url.searchParams.get('file'));
    const spec = string(url.searchParams.get('spec'), 500);
    json(response, 200, await catalogs.importSource({ file, spec }));
    return true;
  }
  return false;
}

async function createFile(role: RoleView, readBody: () => Promise<string>, response: ServerResponse, options: Options, rooms: ReturnType<typeof createRooms>) {
  // Read once: the role check may already have read the body.
  const input = record(JSON.parse(await readBody()));
  const file = sourcePath(input['file']);
  if (!/^src\/(pages|content|data)\//.test(file)) {
    throw new Error('Create pages or collection items here');
  }
  const source = string(input['source']);
  await assertCreateAllowed(role, file, source, rooms.guard);
  await rooms.coordinator.run(async () => {
    const destination = await preparePath(options.root, file);
    await writeFile(destination, source, { flag: 'wx' });
    await rooms.get(file);
  });
  json(response, 201, { file });
  return;
}
async function uploadAsset(request: IncomingMessage, response: ServerResponse, options: Options, rooms: ReturnType<typeof createRooms>, url: URL) {
  const file = filePath(url.searchParams.get('file'));
  managedAsset(file);
  assetFolderPath(options.root, file);
  // A replacement (`replacement` names the chosen file) overwrites the asset in
  // place so every reference keeps working; Desktop's assets:replace holds the same rule.
  const replacement = url.searchParams.get('replacement');
  if (replacement !== null) {
    const refusal = describeReplacementRefusal(path.posix.basename(file), path.posix.basename(replacement));
    if (refusal !== undefined) {
      throw new DescribedError(refusal);
    }
  }
  const bytes = await bodyBytes(request, 20_000_000);
  await rooms.coordinator.run(async () => {
    let exists = false;
    try {
      await access(await safePath(options.root, file));
      exists = true;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
    if (replacement === null && exists) {
      throw new Error('An asset with this name already exists');
    }
    if (replacement !== null && !exists) {
      throw new Error(`${path.posix.basename(file)} is no longer there.`);
    }
    await saveAsset(options.root, file, bytes);
    const state = await readAssetState(options.root);
    if (state.deleted.includes(file)) {
      await saveAssetState(options.root, {
        ...state,
        deleted: state.deleted.filter((item) => item !== file),
      });
    }
  });
  json(response, 201, { file });
  return;
}

function sendPreviewURL(request: IncomingMessage, response: ServerResponse, url: URL) {
  const page = url.searchParams.get('page') ?? '/';
  if (!page.startsWith('/') || page.startsWith('//') || page.includes('\\')) {
    throw new Error('Invalid preview path');
  }
  const hash = url.searchParams.get('mode') === 'interactive' ? '#avb-preview' : '#avb-design';
  json(response, 200, { url: page + hash, origin: `http://${request.headers.host}` });
}

async function sendAsset(response: ServerResponse, root: string, url: URL) {
  const file = filePath(url.searchParams.get('file'));
  if (!MEDIA_EXT.test(file)) {
    throw new Error('Unsupported asset');
  }
  const bytes = await readFile(await safePath(root, file));
  response.setHeader('Content-Type', mime(file));
  response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'");
  response.end(bytes);
}

function configureStudioRequests(
  server: ViteDevServer,
  options: PreviewOptions,
  features: ReturnType<typeof featureRoutes>,
  rooms: ReturnType<typeof createRooms>,
  subscribe: ReturnType<typeof createAstroNotifications>,
) {
  const catalogs = projectCatalogs(server, options.root);
  // Accepted writes invalidate before their reply, independently of watcher timing.
  const stopCatalogs = rooms.onWrite(catalogs.invalidate);
  server.httpServer?.once('close', stopCatalogs);
  server.middlewares.use(function studioRequests(request, response, next) {
    const url = new URL(request.url ?? '/', 'http://studio');
    const pathname = url.pathname;
    if (pathname !== '/studio' && !pathname.startsWith('/studio/')) {
      // Everything else is the site's own code, which must not receive what only Studio's routes use.
      withholdStudioCredentials(request);
    }
    if (pathname === '/__avb/preview' || pathname === '/__avb/preview/') {
      // Internal preview links remain stable while Astro enforces the site's route policy.
      url.pathname = options.trailingSlash === 'always' ? '/__avb/preview/' : '/__avb/preview';
      request.url = url.pathname + url.search;
      next();
      return;
    }
    const fetchMode = request.headers['sec-fetch-mode'];
    const slashed = slashRedirect(
      { method: request.method ?? 'GET', pathname, search: url.search, fetchMode: typeof fetchMode === 'string' ? fetchMode : undefined },
      options.trailingSlash,
    );
    if (slashed !== undefined) {
      response.writeHead(302, { Location: slashed, 'Cache-Control': 'no-store' });
      response.end();
      return;
    }
    if (pathname !== '/studio' && !pathname.startsWith('/studio/')) {
      next();
      return;
    }
    if (request.url === '/studio/api/astro-events' && request.method === 'GET' && authorized(request, options)) {
      subscribe(response, reauthorizeConnection(request));
      return;
    }
    void handleRequest(request, response, options, features, rooms, catalogs)
      .catch((error) => {
        // A refusal that carries a message reference travels with it, so the editor shows the sentence in the person's language.
        const messageRef =
          error instanceof ReferencedError || error instanceof CodeRefusal
            ? error.messageRef
            : error instanceof DescribedError
              ? error.problem.messageRef
              : undefined;
        json(response, error instanceof RoleRefusal ? 403 : 400, {
          error: error instanceof Error ? error.message : 'Request failed',
          ...(messageRef === undefined ? {} : { messageRef }),
        });
      })
      .finally(() => {
        // Uploads and metadata writes also change catalogs outside document rooms.
        if (request.method !== 'GET') {
          catalogs.invalidate();
        }
      });
  });
}
