// Desktop's side of the Page settings dialog's Rendering section: the mode and the adapter written by main as one
// planned step with one undo token (page:setRendering, page:addAdapter), recorded on the same history Cmd+Z reads,
// then the scan read again so the Pages panel's mark and the dialog follow. The adapter review draws each file with
// the AI panel's diff, as every other change Stacki shows before writing.
import { useMemo } from 'react';
import { ok, type Result } from '../../../shared/core/result';
import { ADAPTER_PACKAGES, type RenderingAdapter, type RenderingMode } from '../../../shared/properties/pageRendering';
import type { AdapterPlanFile } from '../../../shared/properties/adapterPlan';
import { messageRef, type TypedMessageRef } from '../../../shared/properties/i18n/messageRef';
import type { PageSettingsApplied } from '../../../shared/properties/pageSettings';
import type { ScanPage } from '../../../shared/properties/projectScan';
import { DiffView } from '../../features/ai/transcript/DiffView';
import type { PageRenderingHost } from '../../features/pages/rendering/renderingHost';
import { addRenderingAdapter, planRenderingAdapter, setPageRendering } from '../../ipc/pageRenderingBridge';
import { revertPageSettings } from '../../ipc/pageSettingsBridge';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { pageDisplayLabel } from '../../lib/pageName';
import type { ShellView } from '../App';

/** Undefined for a scan from an older host, which says nothing about rendering: the section is left out. */
export function useDesktopRenderingHost(app: ShellView, page: ScanPage): PageRenderingHost | undefined {
  const translate = useTranslate();
  const projectPath = app.project.path;
  const project = app.scan.rendering;
  return useMemo(() => {
    if (project === undefined) {
      return undefined;
    }
    const name = pageDisplayLabel(page, translate);
    // Writes are made after the editor's own pending save, so the page file main reads is the one on screen.
    const recorded = async (said: { readonly done: string; readonly label: TypedMessageRef }, write: () => Promise<Result<PageSettingsApplied>>) => {
      await app.flushSave();
      const applied = await write();
      if (!applied.ok) {
        return applied;
      }
      await app.rescan(projectPath);
      app.showToast(said.done, 'success');
      const token = applied.value.undo;
      const step = async (direction: 'undo' | 'redo'): Promise<void> => {
        const moved = await revertPageSettings(token, direction);
        if (!moved.ok) {
          app.reportFailure(new Error(moved.error.message));
          return;
        }
        await app.rescan(projectPath);
      };
      app.pushCommand({ labelRef: said.label, undo: () => step('undo'), redo: () => step('redo') });
      return ok(undefined);
    };
    const host: PageRenderingHost = {
      project,
      adapterUnavailable: undefined,
      set: (mode: RenderingMode) =>
        recorded(
          mode === 'static'
            ? { done: translate('pages.rendering.done.static', { name }), label: messageRef('pages.rendering.undo.static', { name }) }
            : { done: translate('pages.rendering.done.server', { name }), label: messageRef('pages.rendering.undo.server', { name }) },
          () => setPageRendering(projectPath, page.name, mode),
        ),
      planAdapter: (adapter: RenderingAdapter | undefined) => planRenderingAdapter(projectPath, page.name, adapter),
      addAdapter: (adapter: RenderingAdapter) =>
        recorded(
          {
            done: translate('pages.rendering.done.adapter', { adapter: ADAPTER_PACKAGES[adapter].packageName, name }),
            label: messageRef('pages.rendering.undo.adapter', { name }),
          },
          () => addRenderingAdapter(projectPath, page.name, adapter),
        ),
      drawDiff: (file: AdapterPlanFile) => <DiffView diff={{ path: file.file, oldText: file.before, newText: file.after }} projectPath="" size="compact" />,
    };
    return host;
  }, [app, page, project, projectPath, translate]);
}
