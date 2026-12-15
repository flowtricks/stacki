import { parseStudioChunkPath, studioChunkContentType, STUDIO_CHUNK_CACHE_CONTROL } from '../shared/studioChunks';
import { PublishIdleGuard } from './publishIdleGuard';
import { releaseAbandonedResponse } from './abandonedResponse';
import { updateRoutes } from './updateRoutes';
import { isStudioAPI, studioError } from './apiResponse';
import { Container } from '@cloudflare/containers';
import { authRoutes, installedProviderName } from '../features/auth/authRoutes';
import { loginPage } from '../features/auth/loginPage';
import {
  mayEdit,
  mayManage,
  memberAliases,
  mintSession,
  principalFromToken,
  readPrincipal,
  SESSION_COOKIES,
  type AuthRuntime,
} from '../features/auth/authRuntime';
import { SESSION_LIFETIME_MS, SESSION_LIFETIME_SECONDS } from '../features/auth/principalSession';
import type { Principal } from '../features/auth/authProvider';
import { activeAuthRuntime, passkeyStoreFor } from './activeAuthRuntime';
import { durableStorage } from './passkeyStorage';
import { parsePasskeyAdminCommand, runPasskeyAdmin, type PasskeyAdminFailure, type PasskeyAdminResult } from '../features/auth/providers/passkeyAdmin';
import { passkeyAdminRoute } from './passkeyAdminRoutes';
import { routeLogin } from '../features/auth/loginRoute';
import { cookie, previewSessionCookie } from '../features/auth/session';
import type { Environment } from './environment';
import { internal } from './internalRoutes';
import { GITHUB_PUSH_INTERNAL_PATH, GITHUB_PUSH_PATH, GITHUB_WEBHOOK_PATH } from '../features/history/gitWorkspaceContract';
import { assert } from '../../vendor/stacki/shared/core/assert';
import { githubWebhookRoute } from './gitWorkspaceRoutes';
import { claimLoginAttempt, LoginAttempts } from '../features/auth/loginAttempts';
import { warmupRequest } from './warmupRequest';
import { cmsConnectionRoute, cmsVault } from './cmsConnectionRoutes';
import { CmsUnavailable, cmsForwarded } from '../features/cms/cmsConnectionVault';
import { mediaConnectionRoute } from './mediaConnectionRoutes';
import { mediaForwarded } from '../features/assets/mediaConnectionVault';
import { appFileLinkRoute, appFileRedirect } from './appFileRoutes';
import { clientDiagnosticsRoute } from './clientDiagnostics';
import { StartupLog, type ContainerPhase } from '../features/startup/startupLog';
import { parseStartupReport, STARTUP_LIMITS } from '../features/startup/startupStages';

// How long a container that no one is using stays up. A cold start restores the repository and
// compiles the site (tens of seconds), a warm one answers at once, so a person who comes back
// after a coffee should find it warm. Billing is for the time it is up: ten minutes of one
// standard instance's memory and disk costs well under a cent. Open editors keep it alive on their own.
// Not exported: a Worker module's exports must be classes and handlers.
const CONTAINER_SLEEP_AFTER = '10m';
// Follows of GitHub pushes one wake-up runs at most: the first, and one for every push that arrived during it.
const GITHUB_FOLLOW_ROUNDS_MAX = 2;

export class PreviewContainer extends Container<Environment> {
  private readonly loginAttempts = new LoginAttempts((state, expires) => this.ctx.storage.transaction((storage) => claimLoginAttempt(storage, state, expires)));
  private readonly publishIdle = new PublishIdleGuard();
  private readonly startup = new StartupLog();
  // The authentication runtime inside the Durable Object: it alone has the storage passkeys live in.
  // Kept on the instance, not per environment: its storage is this instance's alone (activeAuthRuntime.ts).
  private authRuntime: AuthRuntime | undefined;
  private runtime(): AuthRuntime {
    this.authRuntime ??= activeAuthRuntime(this.env, { storage: durableStorage(this.ctx.storage) });
    return this.authRuntime;
  }
  /** Worker to Durable Object: whether a passkey handle may still sign in and use Studio (a lock-out takes effect at once). */
  async passkeyHandleActive(handle: string): Promise<boolean> {
    return passkeyStoreFor(durableStorage(this.ctx.storage)).handleActive(handle, Date.now());
  }
  /** Worker to Durable Object: an admin command for passkeys. The Worker has already checked the session, origin and `canManage`. */
  async passkeyAdmin(
    actor: string,
    input: unknown,
  ): Promise<{ readonly ok: true; readonly result: PasskeyAdminResult } | { readonly ok: false; readonly error: PasskeyAdminFailure }> {
    const command = parsePasskeyAdminCommand(input);
    if (!command.ok) {
      return { ok: false, error: command.error };
    }
    const store = passkeyStoreFor(durableStorage(this.ctx.storage));
    const outcome = await runPasskeyAdmin(store, command.value, { origin: this.env.STUDIO_ORIGIN, actor, nowMs: Date.now() });
    return outcome.ok ? { ok: true, result: outcome.value } : { ok: false, error: outcome.error };
  }
  override defaultPort = 4350;
  override sleepAfter = CONTAINER_SLEEP_AFTER;
  // Port probes only need an HTTP response; the protected API rejects this
  // unauthenticated probe cheaply instead of rendering the Astro homepage.
  override pingEndpoint = 'localhost/studio/api/status';
  override async fetch(request: Request): Promise<Response> {
    // OAuth coordination uses the existing Durable Object without starting the preview Container.
    const auth = await authRoutes(request, this.runtime(), this.loginAttempts);
    if (auth) {
      return auth;
    }
    // The start report and its readout are answered here, never by waiting for the container: the
    // boot screen must be able to say what the container is doing while it is not answering yet.
    const startup = await this.startupRoute(request);
    if (startup) {
      return startup;
    }
    const pushed = this.githubPushRoute(request);
    if (pushed) {
      return pushed;
    }
    if ((await this.getState()).status !== 'healthy') {
      await this.startAndWaitForPorts(4350, { portReadyTimeoutMS: 600_000 });
    }
    return releaseAbandonedResponse(request.signal, await super.fetch(request));
  }
  private async startupRoute(request: Request): Promise<Response | undefined> {
    const { pathname } = new URL(request.url);
    if (pathname === '/studio/internal/startup' && request.method === 'POST') {
      const body = await request.text();
      if (body.length > STARTUP_LIMITS.reportBytesMax) {
        return new Response('Report too large', { status: 413 });
      }
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        return new Response('Invalid report', { status: 400 });
      }
      const report = parseStartupReport(input);
      if (!report.ok) {
        return new Response(report.error, { status: 400 });
      }
      this.startup.record(report.value);
      return new Response(null, { status: 204 });
    }
    if (pathname === '/studio/api/startup' && request.method === 'GET') {
      const phase = await this.phase();
      if (phase === 'stopped') {
        // The editor asking is as good a reason to wake the container as the page load that came first.
        this.ctx.waitUntil(
          this.startAndWaitForPorts(4350, { portReadyTimeoutMS: 600_000 }).catch((error: unknown) => console.error('Studio start failed', String(error))),
        );
      }
      return Response.json(this.startup.view(phase), { headers: { 'Cache-Control': 'no-store' } });
    }
    return undefined;
  }
  // The Worker's word that GitHub's published branch moved. One follow runs at a time;
  // pushes that arrive meanwhile make it run once more rather than queue, so a burst of pushes costs two follows.
  private githubFollow: 'idle' | 'running' | 'again' = 'idle';
  private githubPushRoute(request: Request): Response | undefined {
    const { pathname } = new URL(request.url);
    if (pathname !== GITHUB_PUSH_INTERNAL_PATH) {
      return undefined;
    }
    if (request.method !== 'POST' || request.headers.get('x-studio-token') !== this.env.CONTAINER_TOKEN) {
      return new Response('Forbidden', { status: 403 });
    }
    if (this.githubFollow === 'idle') {
      this.githubFollow = 'running';
      this.ctx.waitUntil(this.followGitHubPushes());
    } else {
      this.githubFollow = 'again';
    }
    return new Response(null, { status: 202 });
  }
  private async followGitHubPushes(): Promise<void> {
    try {
      for (let round = 0; round < GITHUB_FOLLOW_ROUNDS_MAX; round++) {
        assert(this.githubFollow !== 'idle', 'A follow runs only while one is asked for');
        this.githubFollow = 'running';
        await this.followGitHubOnce();
        if (this.githubFollow === 'running') {
          return;
        }
      }
    } catch (error: unknown) {
      console.error('Studio could not follow GitHub', String(error));
    } finally {
      this.githubFollow = 'idle';
    }
  }
  private async followGitHubOnce(): Promise<void> {
    // A sleeping container is woken: it takes the push in and keeps its stored copy current for the next editor.
    if ((await this.getState()).status !== 'healthy') {
      await this.startAndWaitForPorts(4350, { portReadyTimeoutMS: 600_000 });
    }
    const response = await this.containerFetch(
      new Request('http://localhost' + GITHUB_PUSH_PATH, {
        method: 'POST',
        headers: { 'x-studio-token': this.env.CONTAINER_TOKEN },
        signal: AbortSignal.timeout(300_000),
      }),
      4350,
    );
    const answer = (await response.text()).slice(0, 300);
    console.info('Studio followed GitHub', JSON.stringify({ status: response.status, answer }));
  }
  private async phase(): Promise<ContainerPhase> {
    const { status } = await this.getState();
    if (status === 'healthy') {
      return 'serving';
    }
    return status === 'running' ? 'starting' : 'stopped';
  }
  override async onActivityExpired(): Promise<void> {
    await this.publishIdle.expire({
      read: () =>
        this.containerFetch(
          new Request('http://localhost/studio/api/publish', {
            headers: { 'x-studio-token': this.env.CONTAINER_TOKEN },
            signal: AbortSignal.timeout(10_000),
          }),
          4350,
        ),
      renew: () => this.renewActivityTimeout(),
      stop: () => this.stop(),
    });
  }
  override onStart() {
    console.info('Studio container ready');
  }
  override onStop({ exitCode, reason }: { exitCode: number; reason: string }) {
    this.startup.reset();
    console.info('Studio container stopped', { exitCode, reason });
  }
  override envVars = {
    STUDIO_CONTAINER_TOKEN: this.env.CONTAINER_TOKEN,
    STUDIO_BACKEND_URL: this.env.STUDIO_ORIGIN,
    GITHUB_REPOSITORY: this.env.GITHUB_REPOSITORY,
    STUDIO_PARENT_ORIGIN: this.env.STUDIO_ORIGIN,
    STUDIO_PREVIEW_ORIGIN: this.env.PREVIEW_ORIGIN,
    STUDIO_DEPLOYMENT_URL: this.env.SITE_DEPLOYMENT_URL ?? '',
    STUDIO_GITHUB_DEPLOY_WORKER: this.env.GITHUB_DEPLOY_WORKER ?? '',
    STUDIO_GITHUB_DEPLOY_ACCOUNT: this.env.GITHUB_DEPLOY_ACCOUNT ?? '',
    CLOUDFLARE_API_TOKEN: this.env.PUBLISH_CLOUDFLARE_API_TOKEN ?? '',
    VERCEL_TOKEN: this.env.PUBLISH_VERCEL_TOKEN ?? '',
    NETLIFY_AUTH_TOKEN: this.env.PUBLISH_NETLIFY_TOKEN ?? '',
    PORT: '4350',
  };
}
export default {
  async fetch(request: Request, environment: Environment, context: ExecutionContext): Promise<Response> {
    try {
      const response = await route(request, environment, context);
      logPreviewHost(request, environment, response);
      return response;
    } catch (error) {
      console.error('Studio request failed', error instanceof Error ? error.message : 'Unknown');
      return studioError(request, 'Studio is restarting or temporarily unavailable. Please retry shortly.', 503);
    }
  },
};
// `wrangler tail` shows a request as Ok even when the answer is a 401 or 403, so what the preview
// host answered for its page and entry is logged with its status. Paths only: no query, no token.
// Each (path, status) is logged at most once per window, so a flood of probes or a retrying page
// cannot fill the log; the table is bounded because the paths a visitor asks for are not.
const PREVIEW_LOG_WINDOW_MS = 10_000;
const PREVIEW_LOG_KEYS_MAX = 64;
const previewLogged = new Map<string, number>();
function logPreviewHost(request: Request, environment: Environment, response: Response) {
  const url = new URL(request.url);
  if (url.origin !== environment.PREVIEW_ORIGIN) {
    return;
  }
  if (!(response.status >= 400 || url.pathname === '/__studio-entry' || url.pathname === '/' || url.pathname === '/studio/preview.js')) {
    return;
  }
  const key = `${request.method} ${url.pathname} ${response.status}`;
  const now = Date.now();
  const last = previewLogged.get(key);
  if (last !== undefined && now - last < PREVIEW_LOG_WINDOW_MS) {
    return;
  }
  if (previewLogged.size >= PREVIEW_LOG_KEYS_MAX) {
    previewLogged.clear();
  }
  previewLogged.set(key, now);
  console.log(
    'preview-host',
    JSON.stringify({
      path: url.pathname,
      status: response.status,
      method: request.method,
    }),
  );
}

async function route(request: Request, environment: Environment, context: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/studio/internal/')) {
    return internal(request, environment);
  }
  const previewHost = url.origin === environment.PREVIEW_ORIGIN;
  if (!previewHost && url.origin !== environment.STUDIO_ORIGIN) {
    return new Response('Unknown studio host', { status: 404 });
  }
  // GitHub's push delivery carries no session; its signature is its proof (gitWorkspaceRoutes.ts).
  if (!previewHost && url.pathname === GITHUB_WEBHOOK_PATH) {
    return githubWebhookRoute(request, environment);
  }
  if (previewHost && url.pathname === '/__studio-entry') {
    return previewEntry(url, environment);
  }
  // Before the session check: an app frame's own loads carry no cookie (appFileLinks.ts).
  const linked = previewHost ? undefined : await appFileLinkRoute(request, url, environment);
  if (linked) {
    return linked;
  }
  if (!previewHost) {
    const auth = routeLogin(request, (forwarded) => environment.PREVIEW.getByName('project').fetch(forwarded));
    if (auth) {
      return auth;
    }
  }
  const identity = await studioIdentity(request, environment, previewHost);
  if (identity instanceof Response) {
    return identity;
  }
  if (
    request.method !== 'GET' &&
    request.method !== 'HEAD' &&
    request.headers.get('Origin') !== (previewHost ? environment.PREVIEW_ORIGIN : environment.STUDIO_ORIGIN)
  ) {
    return studioError(request, 'Invalid request origin', 403);
  }
  const answered = !previewHost && (await workerRoute(request, url, environment, identity));
  if (answered) {
    return answered;
  }
  const asset = !previewHost && (await studioAsset(request, environment));
  if (asset) {
    warmPreview(request, environment, identity, context);
    return asset;
  }
  if (previewHost && url.pathname.startsWith('/studio/') && !['/studio/preview.js', '/studio/morph.js'].includes(url.pathname)) {
    return new Response('Unavailable on preview host', { status: 403 });
  }
  if (request.headers.get('Upgrade') === 'websocket' && request.headers.get('Origin') !== environment.STUDIO_ORIGIN && !previewHost) {
    return new Response('Invalid socket origin', { status: 403 });
  }
  return forward(request, url, environment, identity, previewHost);
}

// The Studio host's requests the Worker answers itself, without the container.
async function workerRoute(request: Request, url: URL, environment: Environment, identity: Principal): Promise<Response | undefined> {
  if (url.pathname === '/studio/api/updates') {
    return authorizedUpdate(request, environment, identity);
  }
  if (url.pathname === '/studio/api/session') {
    return Response.json(sessionView(identity, memberAliases(activeAuthRuntime(environment), identity)), { headers: { 'Cache-Control': 'no-store' } });
  }
  const authApi = await passkeyAdminRoute(request, url, environment, identity);
  if (authApi) {
    return authApi;
  }
  if (url.pathname === '/studio/api/preview-url') {
    return previewURL(url, environment, identity);
  }
  if (url.pathname === '/studio/api/client-diagnostics') {
    return clientDiagnosticsRoute(request, environment.DRAFTS, () => new Date().toISOString());
  }
  if (url.pathname === '/studio/api/startup' && request.method === 'GET') {
    // Answered by the Durable Object itself, so reading it never waits for the container.
    return environment.PREVIEW.getByName('project').fetch(request);
  }
  const appFile = await appFileRedirect(request, url, environment, identity);
  if (appFile) {
    return appFile;
  }
  // CMS and media hosting connections are kept here, never by the container
  // (cmsConnectionRoutes.ts, mediaConnectionRoutes.ts).
  return (await cmsConnectionRoute(request, url, environment, identity)) ?? mediaConnectionRoute(request, url, environment, identity);
}

// To the container: never with a client's CMS target, and with ours for a CMS
// call (cmsConnectionRoutes.ts). A connection that cannot be used is answered here.
async function forward(request: Request, url: URL, environment: Environment, identity: Principal, previewHost: boolean): Promise<Response> {
  let forwarded: Request;
  try {
    forwarded = await mediaForwarded(await cmsForwarded(request, url, cmsVault(environment)), url, cmsVault(environment));
  } catch (error) {
    if (error instanceof CmsUnavailable) {
      return Response.json({ ok: false, message: error.message });
    }
    throw error;
  }
  return proxy(forwarded, environment, identity, previewHost);
}

function warmPreview(request: Request, environment: Environment, identity: Principal, context: ExecutionContext) {
  const warmup = warmupRequest(request, environment.PREVIEW_ORIGIN);
  if (!warmup) {
    return;
  }
  // Restore the workspace while the editor loads; only visible previews render.
  context.waitUntil(
    proxy(warmup, environment, identity, false)
      .then((response) => response.body?.cancel())
      .catch(() => {}),
  );
}

async function studioIdentity(request: Request, environment: Environment, previewHost: boolean): Promise<Principal | Response> {
  const runtime = activeAuthRuntime(environment);
  const identity = await readPrincipal(runtime, request, previewHost ? 'preview' : 'studio');
  const provider = installedProviderName(runtime);
  if (!identity) {
    return isStudioAPI(request) || previewHost
      ? studioError(request, 'Your Studio session expired. Sign in again.', 401)
      : loginPage(undefined, 200, '', 0, undefined, provider);
  }
  if (!(await mayEdit(runtime, identity, 'cached'))) {
    return isStudioAPI(request) || previewHost
      ? studioError(request, 'Repository editing access is required.', 403)
      : loginPage('access', 403, '', 0, undefined, provider);
  }
  return identity;
}

async function previewEntry(url: URL, environment: Environment): Promise<Response> {
  const runtime = activeAuthRuntime(environment);
  const token = url.searchParams.get('token') ?? '';
  const identity = await principalFromToken(runtime, token, 'preview');
  if (!identity || !(await mayEdit(runtime, identity, 'cached'))) {
    return new Response('Preview sign-in expired', { status: 403 });
  }
  const session = await mintSession(runtime, identity, 'preview', Date.now() + SESSION_LIFETIME_MS);
  const page = url.searchParams.get('page') ?? '/';
  if (!page.startsWith('/') || page.startsWith('//') || page.includes('\\')) {
    return new Response('Invalid preview path', { status: 400 });
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: page + (url.searchParams.get('mode') === 'interactive' ? '#avb-preview' : '#avb-design'),
      'Set-Cookie': previewSessionCookie(SESSION_COOKIES.preview, session, SESSION_LIFETIME_SECONDS),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function proxy(request: Request, environment: Environment, identity: Principal, previewHost: boolean): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.set('x-studio-token', environment.CONTAINER_TOKEN);
  identityHeaders(headers, environment, identity);
  headers.set('x-studio-session', cookie(request, previewHost ? SESSION_COOKIES.preview : SESSION_COOKIES.studio));
  headers.delete('Cookie');
  const response = await environment.PREVIEW.getByName('project').fetch(new Request(request, { headers }));
  if (response.status === 101) {
    return response;
  }
  const outgoing = new Response(response.body, response);
  outgoing.headers.set('Cache-Control', 'no-store');
  if (previewHost) {
    outgoing.headers.set('Content-Security-Policy', `frame-ancestors ${environment.STUDIO_ORIGIN}`);
  }
  return outgoing;
}

async function previewURL(url: URL, environment: Environment, identity: Principal) {
  const token = await mintSession(activeAuthRuntime(environment), identity, 'preview', Date.now() + 30_000);
  const preview = new URL('/__studio-entry', environment.PREVIEW_ORIGIN);
  preview.searchParams.set('token', token);
  preview.searchParams.set('page', url.searchParams.get('page') ?? '/');
  if (url.searchParams.get('mode') === 'interactive') {
    preview.searchParams.set('mode', 'interactive');
  }
  return Response.json({ url: preview.href, origin: environment.PREVIEW_ORIGIN }, { headers: { 'Cache-Control': 'no-store' } });
}

async function studioAsset(request: Request, environment: Environment) {
  const asset = new URL(request.url);
  const chunk = parseStudioChunkPath(asset.pathname);
  if (chunk !== undefined) {
    // The session check already ran, as for every other asset; only a name the build can have written gets this far.
    asset.pathname = asset.pathname.slice('/studio'.length);
    const found = await environment.ASSETS.fetch(new Request(asset, request));
    if (found.status !== 200) {
      // A missing chunk must not be cached, and must not be answered with the page a browser would run as script.
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const headers = new Headers(found.headers);
    headers.set('Content-Type', studioChunkContentType(chunk));
    headers.set('Cache-Control', STUDIO_CHUNK_CACHE_CONTROL);
    return new Response(found.body, { status: 200, headers });
  }
  if (!['/studio', '/studio/', '/studio/studio.js', '/studio/studio.css'].includes(asset.pathname)) {
    return undefined;
  }
  asset.pathname = asset.pathname === '/studio' || asset.pathname === '/studio/' ? '/' : asset.pathname.slice('/studio'.length);
  return environment.ASSETS.fetch(new Request(asset, request));
}

async function authorizedUpdate(request: Request, environment: Environment, identity: Principal) {
  if (!(await mayManage(activeAuthRuntime(environment), identity))) {
    return new Response('Repository write access is required to manage Studio updates', {
      status: 403,
    });
  }
  return updateRoutes(request, environment);
}

// Who the container is told is asking. Every header here is set by the Worker, never copied from the client: the
// container trusts them only together with `x-studio-token`. A GitHub person keeps the headers the container has always
// read; every person also carries `x-studio-identity`, the provider-qualified identity roles.json members are matched on.
function identityHeaders(headers: Headers, environment: Environment, identity: Principal): void {
  headers.set('x-studio-identity', identity.identity);
  headers.set('x-studio-name', encodeURIComponent(identity.name));
  const aliases = memberAliases(activeAuthRuntime(environment), identity);
  if (aliases.length > 0) {
    headers.set('x-studio-aliases', aliases.join(','));
  } else {
    headers.delete('x-studio-aliases');
  }
  if (identity.github) {
    headers.set('x-studio-user', identity.github.login);
    headers.set('x-studio-user-id', String(identity.github.id));
  } else {
    // A forged GitHub login must not survive in front of a non-GitHub person.
    headers.delete('x-studio-user');
    headers.delete('x-studio-user-id');
  }
}

// The editor's view of who is signed in (`/studio/api/session`).
function sessionView(identity: Principal, aliases: readonly string[]) {
  if (identity.github) {
    return { kind: 'github', id: identity.github.id, login: identity.github.login };
  }
  return {
    kind: 'account',
    identity: identity.identity,
    aliases,
    name: identity.name,
    ...(identity.email === undefined ? {} : { email: identity.email }),
    ...(identity.avatarUrl === undefined ? {} : { avatarUrl: identity.avatarUrl }),
  };
}
