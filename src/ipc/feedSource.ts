// The CMS panel's calls for RSS and Atom feed sources (shared/properties/cmsSources/feedSourceContract.ts): the feed
// step's preview of a pasted link, adding the source and replacing its link as their reviewed plans said, and
// Refresh. They ride the content collections' calls like every other source change (remoteSource.ts), so Desktop's
// handlers and Studio's server answer them the same way; only Desktop can fetch.
import { parseOkResult } from '../../shared/ipc/smallResults';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import type { RemoteResult } from '../../shared/properties/cmsRemote';
import { parseSourceStep, type SourceStep } from '../../shared/properties/cmsSources/csvSourceContract';
import {
  parseFeedPreview,
  parseFeedRefreshAnswer,
  type FeedPreview,
  type FeedPreviewRequest,
  type FeedRefreshAnswer,
  type FeedSourceSpec,
} from '../../shared/properties/cmsSources/feedSourceContract';
import { edit, read } from './remoteSource';

/** A pasted link read as a feed, or the feeds the web page at it names. */
export function feedPreview(projectPath: string, preview: FeedPreviewRequest): Promise<RemoteResult<FeedPreview>> {
  return read(projectPath, { operation: 'feed', request: { kind: 'preview', preview } }, parseFeedPreview);
}

/** Adds a feed source exactly as the reviewed plan (`revision`) said; one undo step. */
export function addFeedSource(projectPath: string, spec: FeedSourceSpec, revision: string): Promise<RemoteResult<SourceStep>> {
  return edit(projectPath, { operation: 'feed', request: { kind: 'add', spec, revision } }, parseSourceStep);
}

/** Points a feed source at a new link, as its reviewed plan said; one undo step. */
export function replaceFeedLink(projectPath: string, collection: string, url: string, revision: string): Promise<RemoteResult<SourceStep>> {
  return edit(projectPath, { operation: 'feed', request: { kind: 'replace', collection, url, revision } }, parseSourceStep);
}

/** Fetches a feed source's posts again (Desktop only). */
export function refreshFeedSource(projectPath: string, collection: string): Promise<RemoteResult<FeedRefreshAnswer>> {
  return edit(projectPath, { operation: 'feed', request: { kind: 'refresh', collection } }, parseFeedRefreshAnswer);
}

/** Opens a feed source's https address in the person's own browser (the host's safe external opener). */
export async function openFeedInBrowser(url: string): Promise<void> {
  parseOkResult(await window.avb.openExternal(parseIpcPayload('shell:openExternal', url)));
}
