// Desktop's door for the Fonts screen: each request is checked before it leaves and each reply parsed before
// use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseCatalogReply } from '../../shared/properties/fonts/fontCatalog';
import { parsePackageFonts } from '../../shared/properties/fonts/fontProviderRequests';
import { parseFontCapabilities } from '../../shared/properties/fonts/fontCapabilities';
import { parseFontSample, parseOnlinePreview } from '../../shared/properties/fonts/fontChanges';
import { parseFontInspection, parseFontPlan, parseFontsChanged, parseFontsResult, parseFontsState } from '../../shared/properties/fonts/fontsReplies';
import type { FontsAccess, FontsHost, FontsUndo } from '../lib/fontsHost';
import { forgetSiteFonts, type SiteFont } from '../lib/siteFonts';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopFontsHost(options: {
  readonly projectPath: string;
  readonly access: FontsAccess;
  readonly record: (step: FontsUndo) => void;
  readonly openFile: ((file: string) => void) | undefined;
  readonly openPackages: (() => void) | undefined;
}): FontsHost {
  const { projectPath, access, record, openFile, openPackages } = options;
  return {
    project: projectPath,
    access,
    record: (step) => {
      forgetSiteFonts();
      record(step);
    },
    read: async () => parseFontsResult(await window.avb.readFonts(parseIpcPayload('fonts:read', { projectPath })), parseFontsState),
    inspect: async (request) =>
      parseFontsResult(await window.avb.inspectFonts(parseIpcPayload('fonts:inspect', { projectPath, request })), parseFontInspection),
    choose: async () => parseFontsResult(await window.avb.chooseFonts(parseIpcPayload('fonts:choose', { projectPath })), parseFontInspection),
    pathOf: (file) => window.avb.getFilePath(file),
    preview: async (request) => parseFontsResult(await window.avb.previewFontSetup(parseIpcPayload('fonts:preview', { projectPath, request })), parseFontPlan),
    setUp: async (request) => parseFontsResult(await window.avb.setUpFont(parseIpcPayload('fonts:setUp', { projectPath, request })), parseFontsChanged),
    revert: async (request) => {
      forgetSiteFonts();
      return parseFontsResult(await window.avb.revertFonts(parseIpcPayload('fonts:revert', { projectPath, request })), parseFontsChanged);
    },
    previewChange: async (request) =>
      parseFontsResult(await window.avb.previewFontChange(parseIpcPayload('fonts:previewChange', { projectPath, request })), parseFontPlan),
    change: async (request) => {
      forgetSiteFonts();
      return parseFontsResult(await window.avb.changeFont(parseIpcPayload('fonts:change', { projectPath, request })), parseFontsChanged);
    },
    recover: async (request) => {
      forgetSiteFonts();
      return parseFontsResult(await window.avb.recoverFonts(parseIpcPayload('fonts:recover', { projectPath, request })), parseFontsChanged);
    },
    catalog: async (request) => parseFontsResult(await window.avb.fontCatalog(parseIpcPayload('fonts:catalog', { projectPath, request })), parseCatalogReply),
    packageFonts: async () => parseFontsResult(await window.avb.fontPackages(parseIpcPayload('fonts:packageFonts', { projectPath })), parsePackageFonts),
    onlinePreview: async (request) =>
      parseFontsResult(await window.avb.previewOnlineFont(parseIpcPayload('fonts:onlinePreview', { projectPath, request })), parseOnlinePreview),
    capabilities: async (request) =>
      parseFontsResult(await window.avb.fontCapabilities(parseIpcPayload('fonts:capabilities', { projectPath, request })), parseFontCapabilities),
    sample: async (request) => parseFontsResult(await window.avb.fontSample(parseIpcPayload('fonts:sample', { projectPath, request })), parseFontSample),
    fileSample: async (request) =>
      parseFontsResult(await window.avb.fontFileSample(parseIpcPayload('fonts:fileSample', { projectPath, request })), parseFontSample),
    openFile: openFile === undefined ? undefined : (file) => openFile(file),
    openPackages,
    // Files edited outside the app show when its window is focused again.
    watch: onWindowReturn,
  };
}

/** The fonts astro.config sets up, by name and variable, for the style panel's picker (src/lib/siteFonts.ts). */
export async function desktopSiteFonts(projectPath: string): Promise<readonly SiteFont[]> {
  const result = parseFontsResult(await window.avb.readFonts(parseIpcPayload('fonts:read', { projectPath })), parseFontsState);
  if (!result.ok) {
    return [];
  }
  return result.value.families.flatMap((family) => (family.kind === 'family' ? [{ name: family.name, cssVariable: family.cssVariable }] : []));
}
