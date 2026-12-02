// Desktop's door for the Fonts screen: each request is checked before it leaves and each reply parsed before
// use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseFontInspection, parseFontPlan, parseFontsChanged, parseFontsResult, parseFontsState } from '../../shared/properties/fonts/fontsReplies';
import type { FontsAccess, FontsHost, FontsUndo } from '../lib/fontsHost';
import { forgetSiteFonts, type SiteFont } from '../lib/siteFonts';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopFontsHost(options: {
  readonly projectPath: string;
  readonly access: FontsAccess;
  readonly record: (step: FontsUndo) => void;
}): FontsHost {
  const { projectPath, access, record } = options;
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
