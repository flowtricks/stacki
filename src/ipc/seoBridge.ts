// Desktop's door for the robots.txt and sitemap editors: each request is checked before it leaves and each
// reply parsed before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseSeoChanged, parseSeoResult, parseSeoSourceText, parseSeoState } from '../../shared/properties/seo/seoContract';
import type { SeoHost, SeoUndo } from '../lib/seoHost';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopSeoHost(options: {
  readonly projectPath: string;
  readonly write: boolean;
  readonly code: boolean;
  readonly record: (step: SeoUndo) => void;
}): SeoHost {
  const { projectPath, write, code, record } = options;
  return {
    project: projectPath,
    write,
    code,
    record,
    read: async (request) => parseSeoState(await window.avb.readSeo(parseIpcPayload('seo:read', { projectPath, request }))),
    change: async (request) => parseSeoResult(await window.avb.changeSeo(parseIpcPayload('seo:change', { projectPath, request })), parseSeoChanged),
    setUp: async (request) => parseSeoResult(await window.avb.setUpSeo(parseIpcPayload('seo:setUp', { projectPath, request })), parseSeoChanged),
    revert: async (request) => parseSeoResult(await window.avb.revertSeo(parseIpcPayload('seo:revert', { projectPath, request })), parseSeoChanged),
    readSource: async (request) =>
      parseSeoResult(await window.avb.readSeoSource(parseIpcPayload('seo:readSource', { projectPath, request })), parseSeoSourceText),
    saveSource: async (request) => parseSeoResult(await window.avb.saveSeoSource(parseIpcPayload('seo:saveSource', { projectPath, request })), parseSeoChanged),
    // Files edited outside the app show when its window is focused again.
    watch: onWindowReturn,
  };
}
