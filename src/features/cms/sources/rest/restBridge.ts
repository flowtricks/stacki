// The panel's calls on a REST API source's channel (shared/properties/cmsSources/rest/restSourceContract.ts): each
// request is checked before it leaves, each answer parsed before use. Where there is no channel (Studio, or a window
// whose preload predates it) every call answers "works in Stacki Desktop" in the person's language.
import { parseIpcPayload } from '../../../../../shared/ipc/ipcPayloads';
import { parseRemoteResult, type RemoteResult } from '../../../../../shared/properties/cmsRemote';
import type { SecretsIgnore } from '../../../../../shared/properties/secrets';
import {
  parseIgnoreAnswer,
  parseRestConnection,
  parseRestPreview,
  parseRestRefreshed,
  parseRestStart,
  parseRestWritten,
  type RestConnection,
  type RestPreview,
  type RestPreviewRequest,
  type RestRefreshed,
  type RestRequest,
  type RestSourceSpec,
  type RestStart,
  type RestWritten,
} from '../../../../../shared/properties/cmsSources/rest/restSourceContract';
import type { SourceStep } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { parseSourceStep } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { described } from '../../../../../shared/properties/i18n/messageRef';
import { restSourceTransport } from '../../../../ipc/editorEnvironment';

/** The channel as this host gives it: Desktop's preload, or nothing (Studio's adapter exports undefined). */
interface RestTransport {
  readonly request: (payload: { readonly projectPath: string; readonly request: RestRequest }) => Promise<unknown>;
  readonly available: () => boolean;
}

function transportOf(): RestTransport | undefined {
  return restSourceTransport;
}

/** Whether this window can add, edit or refresh REST sources: Desktop, with a preload that has the channel. */
export function restSourcesAvailable(): boolean {
  const transport = transportOf();
  return transport !== undefined && transport.available();
}

export const restStart = (projectPath: string): Promise<RemoteResult<RestStart>> => call(projectPath, { operation: 'start' }, parseRestStart);

/** A sample fetch; a typed key's value crosses to main here, once, and is never sent back. */
export const restPreview = (projectPath: string, preview: RestPreviewRequest): Promise<RemoteResult<RestPreview>> =>
  call(projectPath, { operation: 'preview', preview }, parseRestPreview);

export const restConnection = (projectPath: string, collection: string): Promise<RemoteResult<RestConnection>> =>
  call(projectPath, { operation: 'connection', collection }, parseRestConnection);

export const addRestSource = (projectPath: string, spec: RestSourceSpec, revision: string, keyValue: string | undefined): Promise<RemoteResult<RestWritten>> =>
  call(projectPath, { operation: 'add', spec, revision, keyValue }, parseRestWritten);

export const editRestSource = (
  projectPath: string,
  collection: string,
  spec: RestSourceSpec,
  revision: string,
  keyValue: string | undefined,
): Promise<RemoteResult<RestWritten>> => call(projectPath, { operation: 'edit', collection, spec, revision, keyValue }, parseRestWritten);

export const removeRestSource = (
  projectPath: string,
  collection: string,
  revision: string,
  choices: { readonly snapshot: 'keep' | 'delete'; readonly key: 'keep' | 'delete' },
): Promise<RemoteResult<SourceStep>> => call(projectPath, { operation: 'remove', collection, revision, ...choices }, parseSourceStep);

export const refreshRestSource = (projectPath: string, collection: string): Promise<RemoteResult<RestRefreshed>> =>
  call(projectPath, { operation: 'refresh', collection }, parseRestRefreshed);

export const ignoreEnvFile = (projectPath: string): Promise<RemoteResult<SecretsIgnore>> => call(projectPath, { operation: 'ignoreEnv' }, parseIgnoreAnswer);

async function call<T>(projectPath: string, request: RestRequest, parse: (value: unknown) => T): Promise<RemoteResult<T>> {
  const transport = transportOf();

  if (transport === undefined || !restSourcesAvailable()) {
    return { ok: false, ...described('cmsSources.web.desktopOnly') };
  }
  try {
    const payload = parseIpcPayload('cmsRest:request', { projectPath, request });
    return parseRemoteResult(await transport.request(payload), parse);
  } catch {
    // Not the thrown text: a refused request's words could quote what it carried, and it can carry a key.
    return { ok: false, ...described('error.bridge.contentRequestFailed') };
  }
}
