// Desktop's door for the robots.txt and sitemap editors: each request is checked before it leaves and each
// reply parsed before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseSeoChanged, parseSeoResult, parseSeoSourceText, parseSeoState } from '../../shared/properties/seo/seoContract';
import type { SeoHost, SeoUndo } from '../lib/seoHost';
import { requestConfigGroup } from '../lib/configFocus';
import { requestSettingsSection } from '../lib/settingsSections';
import { onWindowReturn } from '../lib/windowReturn';
import { parseGeneratedReply } from '../../shared/properties/seo/seoGenerated';
import { onFilesChanged } from './appBridge';

// Saves come in bursts (a formatter after an editor's write); the editors read the project once the burst is over.
const FILES_SETTLE_MS = 400;

function watchProject(changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopReturn = onWindowReturn(changed);
  const stopFiles = onFilesChanged(() => {
    clearTimeout(timer);
    timer = setTimeout(changed, FILES_SETTLE_MS);
  });
  return () => {
    clearTimeout(timer);
    stopReturn();
    stopFiles();
  };
}

export function desktopSeoHost(options: {
  readonly projectPath: string;
  readonly write: boolean;
  readonly code: boolean;
  readonly record: (step: SeoUndo) => void;
  /** Changes when the project's preview starts, stops or restarts; undefined while none runs. */
  readonly previewKey: string;
  readonly startPreview: (() => void) | undefined;
  readonly openFile: ((file: string) => void) | undefined;
  readonly openCode: ((file: string, line: number | undefined) => void) | undefined;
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
    generated: async (request) => parseGeneratedReply(await window.avb.readSeoGenerated(parseIpcPayload('seo:generated', { projectPath, request }))),
    build: async (request) => parseGeneratedReply(await window.avb.buildSeo(parseIpcPayload('seo:build', { projectPath, request }))),
    cancelBuild: async () => {
      await window.avb.cancelSeoBuild(parseIpcPayload('seo:cancelBuild', { projectPath }));
    },
    preview: { key: options.previewKey, start: options.startPreview },
    openFile: options.openFile,
    openCode: options.openCode,
    openSitemapSettings: () => requestSettingsSection('sitemap'),
    openWebAddress: () => requestConfigGroup('site'),
    openRobotsSettings: () => requestSettingsSection('robots'),
    // Files edited in the app, and outside it once its window is focused again.
    watch: watchProject,
  };
}
