// The Site settings screen's Hosting channels on Desktop: what the site publishes to (for the adapter it starts on),
// the review of a hosting change, and its write. The plan is ../project/rendering/siteHosting.ts; the write is the
// one the Page settings dialog's adapter step uses: the adapter package installed first with the project's own
// package manager through the safe installer (pageRenderingHandlers.ts `desktopInstall`), then astro.config written
// through the page settings store as one undo step (`page:revertSettings`). Undo puts the config back and leaves the
// installed package. A package the person asked to remove goes last, after the config no longer imports it.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { described } from '../../shared/properties/i18n/messageRef';
import type { RenderingAdapter } from '../../shared/properties/pageRendering';
import type { HostingApplied, HostingApplyRequest, HostingPlan } from '../../shared/properties/siteHosting';
import { ensureToolPath } from '../lib/nodeTools';
import { desktopRenameWriter } from '../project/pageRenameDesktop';
import { applyRelocationStep, type RelocationStore } from '../project/pageRelocationWrite';
import { stepOf } from '../project/rendering/renderingSteps';
import { planHosting } from '../project/rendering/siteHosting';
import { trackInstall } from '../preview/installActivity';
import { setupInstallMessage, type SetupInstallProblem } from '../project/packages/testedInstall';
import { removePackage } from '../project/seo/seoInstall';
import { runCreateCommand } from '../project/starter';
import { desktopInstall, hostAdapterOf } from './pageRenderingHandlers';
import type { MainHost } from './mainHost';

/** Removes one adapter package. Tests pass a stand-in. */
export type PackageStep = (root: string, packageName: string) => Promise<Result<void, string>>;

export interface HostingPackages {
  readonly install: (root: string, packageName: string) => Promise<Result<void, SetupInstallProblem>>;
  readonly remove: PackageStep;
}

/** What a confirmed change wrote: what the writer returned (Desktop's undo token) and whether the package was removed. */
export interface HostingWritten<T> {
  readonly written: T;
  readonly packageRemoved: boolean;
}

export function registerSiteHostingHandlers({ ipcMain, noteAppWrite }: Pick<MainHost, 'ipcMain' | 'noteAppWrite'>, store: RelocationStore): void {
  const packages: HostingPackages = { install: desktopInstall, remove: desktopRemove };
  ipcMain.handle('site:readHosting', (_event, { projectPath }) => ok({ hostAdapter: hostAdapterOf(rootOf(projectPath)) }));
  ipcMain.handle('site:planHosting', (_event, { projectPath, change }) => {
    const root = rootOf(projectPath);
    return planHosting(root, change, hostAdapterOf(root));
  });
  ipcMain.handle('site:applyHosting', async (_event, { projectPath, request }): Promise<Result<HostingApplied>> => {
    const root = rootOf(projectPath);
    const written = await applyHosting(root, request, hostAdapterOf(root), packages, (plan): Result<string> => {
      noteAppWrite();
      const step = stepOf(root, plan.files);
      const applied = applyRelocationStep(step, desktopRenameWriter());
      noteAppWrite();
      return applied.ok ? ok(store.record(step)) : applied;
    });
    return written.ok ? ok({ undo: written.value.written, packageRemoved: written.value.packageRemoved }) : written;
  });
}

/**
 * Plans the change again from disk (refused when the config changed since the review), installs the adapter it
 * adds, writes the config, then removes the freed package when asked. Nothing is written when the install fails.
 */
export async function applyHosting<T>(
  root: string,
  request: HostingApplyRequest,
  hostAdapter: RenderingAdapter | undefined,
  packages: HostingPackages,
  write: (plan: HostingPlan) => Result<T>,
): Promise<Result<HostingWritten<T>>> {
  const planned = planHosting(root, request.change, hostAdapter);
  if (!planned.ok) {
    return planned;
  }
  const plan = planned.value;
  if (plan.revision !== request.revision) {
    return err({ code: 'changed', ...described('siteHosting.error.changed') });
  }
  if (plan.install !== undefined) {
    const installed = await packages.install(root, plan.install);
    if (!installed.ok) {
      console.warn('Installing an adapter failed.', installed.error);
      return err({ code: 'install-failed', ...setupInstallMessage(installed.error, described('siteHosting.error.install', { package: plan.install })) });
    }
  }
  const applied = write(plan);
  if (!applied.ok) {
    return err({ code: 'write-failed', ...described('siteHosting.error.write') });
  }
  if (!request.removePackage || plan.removable === undefined) {
    return ok({ written: applied.value, packageRemoved: false });
  }
  const removed = await packages.remove(root, plan.removable);
  if (!removed.ok) {
    // The config no longer imports it, so a package left behind breaks nothing: the screen says it stayed.
    console.warn('Removing an adapter package failed.', removed.error);
  }
  return ok({ written: applied.value, packageRemoved: removed.ok });
}

// The canonical project root the renderer named.
function rootOf(projectPath: string): string {
  const root = fs.realpathSync(projectPath);
  assert(path.isAbsolute(root), 'A project root is absolute');
  assert(fs.existsSync(path.join(root, 'package.json')), 'A hosting change is made in a project');
  return root;
}

/** Removes one package with the project's own manager, tracked so the preview restarts once it ends. */
export function desktopRemove(root: string, packageName: string): Promise<Result<void, string>> {
  return trackInstall(() =>
    removePackage(root, packageName, (program, args, cwd, onLog, options) => {
      ensureToolPath();
      return runCreateCommand(program, args, cwd, onLog, options);
    }),
  );
}
