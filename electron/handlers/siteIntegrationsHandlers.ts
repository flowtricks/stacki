// Settings > Site's Add-ons channels on Desktop: the `integrations` array read statically
// (../project/siteSettings/integrationOptions.ts, its code values followed by the shared setting trace through the
// project's files), the review of one edit (an option's literal, or an entry taken out), and its write. The write goes through the page settings store as one undo step (`page:revertSettings`), as the
// Hosting rows' does (siteHostingHandlers.ts). A package the person asked to remove goes last, after the config no
// longer imports it, and only when it is one of the project's dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { described } from '../../shared/properties/i18n/messageRef';
import type { IntegrationApplied, IntegrationApplyRequest, IntegrationEdit, IntegrationPlan, IntegrationsView } from '../../shared/properties/siteIntegrations';
import { desktopRenameWriter } from '../project/pageRenameDesktop';
import { applyRelocationStep, type RelocationStore } from '../project/pageRelocationWrite';
import { readRenderingConfig, stepOf } from '../project/rendering/renderingSteps';
import { projectText, textDigest } from '../project/seo/seoFiles';
import { projectTraceFiles } from '../project/settingTrace/settingTraceService';
import { editIntegrations, readIntegrations } from '../project/siteSettings/integrationOptions';
import type { MainHost } from './mainHost';
import { desktopRemove, type PackageStep } from './siteHostingHandlers';

export function registerSiteIntegrationsHandlers({ ipcMain, noteAppWrite }: Pick<MainHost, 'ipcMain' | 'noteAppWrite'>, store: RelocationStore): void {
  ipcMain.handle('site:readIntegrations', (_event, { projectPath }) => ok(readIntegrationsView(rootOf(projectPath))));
  ipcMain.handle('site:planIntegration', (_event, { projectPath, edit }) => planIntegration(rootOf(projectPath), edit));
  ipcMain.handle('site:applyIntegration', async (_event, { projectPath, request }): Promise<Result<IntegrationApplied>> => {
    const root = rootOf(projectPath);
    const written = await applyIntegration(root, request, desktopRemove, (plan): Result<string> => {
      noteAppWrite();
      const step = stepOf(root, plan.files);
      const applied = applyRelocationStep(step, desktopRenameWriter());
      noteAppWrite();
      return applied.ok ? ok(store.record(step)) : applied;
    });
    return written.ok ? ok({ undo: written.value.written, packageRemoved: written.value.packageRemoved }) : written;
  });
}

export function readIntegrationsView(root: string): IntegrationsView {
  assert(path.isAbsolute(root), 'Add-ons are read under an absolute project root');
  const config = readRenderingConfig(root);
  if (config === undefined) {
    return { revision: textDigest(''), file: undefined, entries: [], more: 0 };
  }
  const read = readIntegrations(config, projectTraceFiles(root));
  return { revision: textDigest(config.text), file: config.file, entries: read.entries, more: read.more };
}

export function planIntegration(root: string, edit: IntegrationEdit): Result<IntegrationPlan> {
  assert(path.isAbsolute(root), 'An add-on edit is planned under an absolute project root');
  const config = readRenderingConfig(root);
  if (config === undefined) {
    return err({ code: 'no-config', ...described('siteHosting.error.noConfig') });
  }
  const entry = readIntegrations(config, projectTraceFiles(root)).entries.find((each) => each.index === edit.index);
  if (entry === undefined || !entry.direct) {
    return err({ code: 'not-direct', ...described('siteIntegrations.error.code') });
  }
  const after = editIntegrations(config.text, edit);
  if (after === undefined) {
    return err({ code: 'config-code', ...described('siteIntegrations.error.code') });
  }
  if (after === config.text) {
    return err({ code: 'unchanged', ...described('siteHosting.error.unchanged') });
  }
  const removable = edit.kind === 'remove' && entry.packageName !== undefined && dependenciesOf(root).has(entry.packageName) ? entry.packageName : undefined;
  return ok({ edit, revision: textDigest(config.text), files: [{ file: config.file, before: config.text, after }], removable });
}

/** Plans again from disk (refused when the config changed since the review), writes, then removes the package when asked. */
export async function applyIntegration<T>(
  root: string,
  request: IntegrationApplyRequest,
  remove: PackageStep,
  write: (plan: IntegrationPlan) => Result<T>,
): Promise<Result<{ readonly written: T; readonly packageRemoved: boolean }>> {
  const planned = planIntegration(root, request.edit);
  if (!planned.ok) {
    return planned;
  }
  if (planned.value.revision !== request.revision) {
    return err({ code: 'changed', ...described('siteHosting.error.changed') });
  }
  const applied = write(planned.value);
  if (!applied.ok) {
    return err({ code: 'write-failed', ...described('siteHosting.error.write') });
  }
  const removable = planned.value.removable;
  if (!request.removePackage || removable === undefined) {
    return ok({ written: applied.value, packageRemoved: false });
  }
  const removed = await remove(root, removable);
  if (!removed.ok) {
    console.warn('Removing an add-on package failed.', removed.error);
  }
  return ok({ written: applied.value, packageRemoved: removed.ok });
}

// The names package.json lists, read as data; empty when it cannot be read.
function dependenciesOf(root: string): ReadonlySet<string> {
  const text = projectText(root, 'package.json');
  if (text === undefined) {
    return new Set();
  }
  try {
    const manifest: unknown = JSON.parse(text);
    const names = new Set<string>();
    for (const field of ['dependencies', 'devDependencies']) {
      const section: unknown = typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, field) : undefined;
      if (typeof section === 'object' && section !== null) {
        Object.keys(section).forEach((name) => names.add(name));
      }
    }
    return names;
  } catch {
    return new Set();
  }
}

function rootOf(projectPath: string): string {
  const root = fs.realpathSync(projectPath);
  assert(path.isAbsolute(root), 'A project root is absolute');
  assert(fs.existsSync(path.join(root, 'package.json')), 'An add-on edit is made in a project');
  return root;
}
