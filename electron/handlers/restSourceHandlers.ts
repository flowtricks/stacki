// The REST API source's channel (`cmsRest:request`, shared/properties/cmsSources/rest/restSourceContract.ts):
// Desktop only, so a typed key travels renderer → main and nowhere else, never through Studio's server. The work is
// electron/content/sources/rest/restSourceService.ts; this resolves the project, answers as the content calls do
// (an expected failure is a RemoteResult the panel shows as a toast), and tells the panel its rows changed.
//
// Nothing here logs: a request may carry a key's value, and no failure text is built from a request.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { assert } from '../../shared/core/assert';
import type { RestRequest } from '../../shared/properties/cmsSources/rest/restSourceContract';
import { SOURCE_LOADER_NAMES } from '../../shared/properties/cmsSources/sourceKinds';
import type { RemoteResult } from '../../shared/properties/cmsRemote';
import { DescribedError } from '../../shared/properties/describedError';
import { described } from '../../shared/properties/i18n/messageRef';
import { parseContentConfig } from '../app/mainValidation';
import { readContentConfig } from '../content/contentConfig';
import { ignoreEnvFile } from '../content/envSecrets';
import { restSourceService, type RestSourceService } from '../content/sources/rest/restSourceService';
import { safeFetch } from '../lib/safeFetch/safeFetch';
import { git } from '../lib/nodeTools';
import type { MainHost } from './mainHost';

/** The dev server showing `projectPath`, when one runs: Refresh asks it to load this kind's collections again. */
export type DevUrlOf = (projectPath: string) => string | undefined;

const DEV_REFRESH_TIMEOUT_MS = 30_000;

export function registerRestSourceHandlers(host: Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite' | 'send'>, devUrlOf: DevUrlOf): void {
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('cmsRest:request', async (_event, input) => {
    const projectPath = root(input.projectPath);
    const service = restSourceService(projectPath, {
      collections: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })).collections ?? [],
      fetcher: safeFetch,
      git,
      now: Date.now,
      devRefresh: devRefreshOf(devUrlOf(input.projectPath) ?? devUrlOf(projectPath)),
    });
    const result = await answered(() => run(projectPath, service, input.request));
    if (writes(input.request)) {
      host.noteAppWrite();
      host.send('cms:changed', {});
    }
    return result;
  });
}

function run(projectPath: string, service: RestSourceService, request: RestRequest): Promise<unknown> {
  switch (request.operation) {
    case 'start':
      return service.start();
    case 'preview':
      return service.preview(request.preview);
    case 'connection':
      return service.connection(request.collection);
    case 'add':
      return service.add(request.spec, request.revision, request.keyValue);
    case 'edit':
      return service.edit(request.collection, request.spec, request.revision, request.keyValue);
    case 'remove':
      return service.remove(request.collection, request.revision, { snapshot: request.snapshot, key: request.key });
    case 'refresh':
      return service.refresh(request.collection);
    case 'ignoreEnv':
      return ignored(projectPath);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

function writes(request: RestRequest): boolean {
  return request.operation === 'add' || request.operation === 'edit' || request.operation === 'remove' || request.operation === 'refresh';
}

// `.env` added to `.gitignore` through the Secrets tab's own flow, answering where it stands now.
async function ignored(projectPath: string): Promise<string> {
  const listing = await ignoreEnvFile(projectPath, '.env', git);
  if (!listing.ok) {
    throw new DescribedError(described('cmsRest.problem.envFailed'));
  }
  return listing.value.ignore;
}

// Only this kind's collections are loaded again (facts §3: `refreshContent({ loaders })`), so a refresh of one API
// source does not fetch every other source.
function devRefreshOf(devUrl: string | undefined): (() => Promise<void>) | undefined {
  if (devUrl === undefined) {
    return undefined;
  }
  return async () => {
    await fetch(`${devUrl}/__avb/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ loaders: [SOURCE_LOADER_NAMES['rest-api']] }),
      signal: AbortSignal.timeout(DEV_REFRESH_TIMEOUT_MS),
    });
  };
}

async function answered<T>(work: () => Promise<T>): Promise<RemoteResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error: unknown) {
    if (error instanceof DescribedError) {
      return {
        ok: false,
        message: error.problem.message.slice(0, 900),
        ...(error.problem.messageRef === undefined ? {} : { messageRef: error.problem.messageRef }),
      };
    }
    // A broken invariant is a programmer error: it crashes the call loudly, never becomes an answer (AGENTS.md §3).
    if (error instanceof Error && error.message.startsWith('Assertion failed')) {
      throw error;
    }
    // Not the thrown text: an unexpected failure's message could quote a request, and requests can carry a key.
    return { ok: false, ...described('cmsBackend.content.unreadable') };
  }
}
