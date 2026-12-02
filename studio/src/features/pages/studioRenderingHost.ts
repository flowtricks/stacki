// Studio's side of the Page settings dialog's Rendering section. The page's mode is one edit to the open page's
// shared document, so it is collaborators' live text and one step of the editor's own Undo, exactly as any other
// edit in Studio; the edit is the same one Desktop writes (vendor/stacki/electron/project/rendering/pagePrerender.ts).
// Studio installs no packages (as its SEO setup does not), so adding an adapter says it is done in Stacki Desktop.
import { err, ok, type Result } from '../../../vendor/stacki/shared/core/result';
import type { ProjectRendering, RenderingMode } from '../../../vendor/stacki/shared/properties/pageRendering';
import { described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';
import type { ScanPage } from '../../../vendor/stacki/shared/properties/projectScan';
import { hasStaticPaths, setPrerender } from '../../../vendor/stacki/electron/project/rendering/pagePrerender';
import type { PageRenderingHost } from '../../../vendor/stacki/src/features/pages/rendering/renderingHost';
import type { SharedDocument } from '../collaboration/useDocument';

export function studioRenderingHost(
  rendering: ProjectRendering | undefined,
  page: ScanPage,
  document: SharedDocument | undefined,
  refresh: () => void,
): PageRenderingHost | undefined {
  if (rendering === undefined) {
    return undefined;
  }
  const unavailable = described('pages.rendering.adapter.desktopOnly');
  return {
    project: rendering,
    adapterUnavailable: unavailable,
    planAdapter: undefined,
    addAdapter: () => Promise.resolve(err({ code: 'unavailable', ...unavailable })),
    set: (mode) => setInDocument(rendering, page, document, mode, refresh),
    // Studio offers no adapter review (planAdapter is undefined), so there is never a file to draw.
    drawDiff: () => undefined,
  };
}

async function setInDocument(
  rendering: ProjectRendering,
  page: ScanPage,
  document: SharedDocument | undefined,
  mode: RenderingMode,
  refresh: () => void,
): Promise<Result<void>> {
  if (document === undefined || document.file !== page.path || !document.ready) {
    return err({ code: 'not-open', ...described('pages.rendering.error.notOpen') });
  }
  const before = document.text.toString();
  if (mode === 'static' && page.name.includes('[') && !hasStaticPaths(before)) {
    return err({ code: 'needs-paths', ...described('pages.rendering.error.needsPaths') });
  }
  if (mode === 'server' && rendering.adapter !== 'present') {
    return err({ code: 'needs-adapter', ...described('pages.rendering.error.needsAdapter') });
  }
  const next = setPrerender(before, mode, rendering);
  if (!next.ok) {
    return err({ code: 'code', ...described('pages.rendering.error.code') });
  }
  if (next.value === before) {
    return err({ code: 'unchanged', ...described('pages.rendering.error.unchanged') });
  }
  // Its own undo step: typing just before or after is not merged into it.
  document.undo.stopCapturing();
  document.replaceSource(next.value);
  document.undo.stopCapturing();
  if (document.text.toString() === before) {
    // The document refused the edit (the person's role, or a collaborator's lock on the page).
    return err({ code: 'refused', ...described('pages.rendering.error.locked') });
  }
  await document.whenSaved();
  refresh();
  return ok(undefined);
}
