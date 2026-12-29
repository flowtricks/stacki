// The Page settings dialog's rendering channels on Desktop: a page's mode written as one undoable step, and the
// "Add a server adapter" review and write. Every step is planned from disk (../project/rendering/renderingSteps.ts)
// and written through the page settings store, so Undo and Redo are `page:revertSettings` like the dialog's others.
//
// Adding an adapter installs a package with the project's own package manager through the safe installer the
// sitemap setup uses (../project/seo/seoInstall.ts: a fixed program and argument list, lockfiles put back on
// failure), and only then writes astro.config and the page. Nothing runs until the person confirms the review.
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { described } from '../../shared/properties/i18n/messageRef';
import type { AdapterPlan } from '../../shared/properties/adapterPlan';
import { ADAPTER_PACKAGES, adapterForHost, type RenderingAdapter } from '../../shared/properties/pageRendering';
import type { PageSettingsApplied } from '../../shared/properties/pageSettings';
import { ensureToolPath } from '../lib/nodeTools';
import { safeFetch } from '../lib/safeFetch/safeFetch';
import { desktopRenameWriter } from '../project/pageRenameDesktop';
import { applyRelocationStep, type RelocationStore } from '../project/pageRelocationWrite';
import { readPublishConfig } from '../project/publishConfig';
import { adapterTexts, pageModeStep, stepOf } from '../project/rendering/renderingSteps';
import { trackInstall } from '../preview/installActivity';
import { registryVersions, setupInstallMessage, setupVersion, type SetupInstallProblem } from '../project/packages/testedInstall';
import { installPackage } from '../project/seo/seoInstall';
import { runCreateCommand } from '../project/starter';
import type { MainHost } from './mainHost';

type Install = (root: string, packageName: string) => Promise<Result<void, SetupInstallProblem>>;

export function registerPageRenderingHandlers({ ipcMain, noteAppWrite }: Pick<MainHost, 'ipcMain' | 'noteAppWrite'>, store: RelocationStore): void {
  ipcMain.handle('page:setRendering', (_event, { projectPath, page, mode }) => {
    const step = pageModeStep(projectPath, page, mode);
    if (!step.ok) {
      return step;
    }
    noteAppWrite();
    const applied = applyRelocationStep(step.value, desktopRenameWriter());
    noteAppWrite();
    return applied.ok ? ok(appliedReply(store.record(step.value), page, 1)) : applied;
  });

  ipcMain.handle('page:planAdapter', (_event, { projectPath, page, adapter }) => planAdapter(projectPath, page, adapter, hostAdapterOf(projectPath)));

  ipcMain.handle('page:addAdapter', async (_event, { projectPath, page, adapter }) => {
    const added = await addAdapter(projectPath, page, adapter, desktopInstall);
    if (!added.ok) {
      return added;
    }
    noteAppWrite();
    const step = stepOf(projectPath, added.value);
    const applied = applyRelocationStep(step, desktopRenameWriter());
    noteAppWrite();
    return applied.ok ? ok(appliedReply(store.record(step), page, added.value.length)) : applied;
  });
}

/** The review for `adapter`, or for the site's host when none is named (Node.js when the host is not known). */
export function planAdapter(root: string, page: string, adapter: RenderingAdapter | undefined, host: RenderingAdapter | undefined): Result<AdapterPlan> {
  const chosen = adapter ?? host ?? 'node';
  const texts = adapterTexts(root, page, chosen);
  if (!texts.ok) {
    return texts;
  }
  return ok({ adapter: chosen, fromHost: host === chosen, packageName: ADAPTER_PACKAGES[chosen].packageName, files: texts.value });
}

/** Plans again from disk, then installs: the texts are written by the caller only when the install succeeded. */
export async function addAdapter(root: string, page: string, adapter: RenderingAdapter, install: Install) {
  const texts = adapterTexts(root, page, adapter);
  if (!texts.ok) {
    return texts;
  }
  const installed = await install(root, ADAPTER_PACKAGES[adapter].packageName);
  if (!installed.ok) {
    console.warn('Installing an adapter failed.', installed.error);
    return err({ code: 'install-failed', ...setupInstallMessage(installed.error, described('pages.rendering.error.install')) });
  }
  assert(texts.value.length > 0, 'An adapter step changes the config');
  return texts;
}

// The host the site publishes to, from .stacki/publish.json; undefined when none is set or the file cannot be read.
// Shared with the Site settings screen's Hosting rows (siteHostingHandlers.ts).
export function hostAdapterOf(root: string): RenderingAdapter | undefined {
  try {
    return adapterForHost(readPublishConfig(root).hosting.provider);
  } catch {
    return undefined;
  }
}

export async function desktopInstall(root: string, packageName: string): Promise<Result<void, SetupInstallProblem>> {
  const version = await setupVersion(root, packageName, registryVersions(safeFetch));
  if (!version.ok) {
    return version;
  }
  // The one safe installer the Packages screen uses too, tracked so the preview restarts once it finishes.
  const installed = await trackInstall(() =>
    installPackage(root, { name: packageName, version: version.value }, (program, args, cwd, onLog, options) => {
      // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
      ensureToolPath();
      return runCreateCommand(program, args, cwd, onLog, options);
    }),
  );
  return installed.ok ? installed : err({ kind: 'failed', detail: installed.error });
}

function appliedReply(undo: string, page: string, files: number): PageSettingsApplied {
  return { summary: { files, links: 0, moves: [], reviews: [] }, undo, page };
}
