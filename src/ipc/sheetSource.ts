// The CMS panel's calls for a "Google Sheet or CSV link" source, through the content collections' calls both hosts
// answer (remoteSource.ts): a pasted link's preview, a source's status, adding it, replacing its link, and Refresh.
// Every answer is parsed here (cmsSources/sheet/sheetSourceContract.ts) before anything is drawn.
import { parseOkResult } from '../../shared/ipc/smallResults';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import type { RemoteResult } from '../../shared/properties/cmsRemote';
import { parseSourceStep, type SourceStep } from '../../shared/properties/cmsSources/csvSourceContract';
import { parseSheetLink } from '../../shared/properties/cmsSources/sheet/sheetLink';
import {
  parseSheetPreview,
  parseSheetRefreshed,
  parseSheetStatus,
  type SheetPreview,
  type SheetPreviewRequest,
  type SheetRefreshed,
  type SheetSourceSpec,
  type SheetStatus,
} from '../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { edit, read } from './remoteSource';

/** A pasted link fetched and read the way the generated loader will read it: the first rows and column guesses. */
export function sheetPreview(projectPath: string, preview: SheetPreviewRequest): Promise<RemoteResult<SheetPreview>> {
  return read(projectPath, { operation: 'sheetRead', request: { kind: 'preview', preview } }, parseSheetPreview);
}

/** When a source's rows were last fetched, whether the last attempt failed, and whether this app can fetch. */
export function sheetStatus(projectPath: string, collection: string): Promise<RemoteResult<SheetStatus>> {
  return read(projectPath, { operation: 'sheetRead', request: { kind: 'status', collection } }, parseSheetStatus);
}

/** Adds a sheet source exactly as the reviewed plan (`revision`) said. */
export function addSheetSource(projectPath: string, spec: SheetSourceSpec, revision: string): Promise<RemoteResult<SourceStep>> {
  return edit(projectPath, { operation: 'sheetEdit', request: { kind: 'add', spec, revision } }, parseSourceStep);
}

/** Points a sheet source at another link with the same columns, as its reviewed plan said. */
export function replaceSheetLink(projectPath: string, collection: string, link: string, revision: string): Promise<RemoteResult<SourceStep>> {
  return edit(projectPath, { operation: 'sheetEdit', request: { kind: 'replace-link', collection, link, revision } }, parseSourceStep);
}

/** Fetches a sheet source's rows now (Desktop only; one fetch per source per 30 s). */
export function refreshSheet(projectPath: string, collection: string): Promise<RemoteResult<SheetRefreshed>> {
  return edit(projectPath, { operation: 'sheetEdit', request: { kind: 'refresh', collection } }, parseSheetRefreshed);
}

/**
 * Opens a sheet in the person's browser. Only an https address the sheet link parser accepts is opened, so an answer
 * can never make the app open another scheme, this computer, or a lookalike host.
 */
export async function openSheetInBrowser(url: string): Promise<void> {
  const link = parseSheetLink(url);
  if (!link.ok || !url.startsWith('https://')) {
    throw new Error('Only a public https link is opened.');
  }
  parseOkResult(await window.avb.openExternal(parseIpcPayload('shell:openExternal', url)));
}
