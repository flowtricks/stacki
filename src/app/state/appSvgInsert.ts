// Inserting a project SVG file the quick insert search picked (src/features/palette/svgFiles.ts): what the page already
// imports is resolved first, so a file it has under any path is used again, then the import and the node go in as one
// gesture (src/app/model/svgFileInsert.ts). The file itself is only read by Astro; nothing here writes it.
import { useCallback } from 'react';
import type { ImportDecl } from '../../../shared/page/pageNode';
import { showInsertOnCanvas } from '../../editor/canvasInsertShow';
import { insertTargetFor } from '../../editor/insertTarget';
import { documentOfPath, placementNodeOfItem } from '../../editor/placementCheck';
import { findImportPath, resolveProjectImport } from '../../ipc/appBridge';
import { editingOffFor } from '../../lib/editorGate';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { newId } from '../model/nodeFactory';
import { gatePlacement, placementNotice } from '../model/placementGate';
import { svgFileGesture, svgFileImport, svgFileNode, svgImportsOf } from '../model/svgFileInsert';
import type { useCoreState } from './appLifecycle';
import type { useLifecycle } from './appNavigation';
import type { useHistory, useInsertPalette } from './appNodeEdits';

export function useSvgInsert(
  coreState: ReturnType<typeof useCoreState>,
  lifecycle: ReturnType<typeof useLifecycle>,
  history: ReturnType<typeof useHistory>,
  insertPalette: Pick<ReturnType<typeof useInsertPalette>, 'setInsertOpen'>,
) {
  const { canvasPathForRef, insertables, pageStateRef, projectRef, selectedIdRef, setSelectedId } = coreState;
  const { reportFailure, showToast } = lifecycle;
  const { commitEdit } = history;
  const { setInsertOpen } = insertPalette;
  const translate = useTranslate();

  const addSvgFile = useCallback(
    async (file: string): Promise<void> => {
      const pagePath = pageStateRef.current.currentPage?.path;
      const projectPath = projectRef.current?.path;
      const before = pageStateRef.current.pageState;
      if (pagePath === undefined || projectPath === undefined || before?.editable !== true) {
        return;
      }
      const absolute = `${projectPath}/${file}`;
      const [paths, sameFile] = await Promise.all([
        findImportPath(projectPath, pagePath, absolute),
        importsOfFile(svgImportsOf(before.model.imports), absolute, (specifier) => resolveProjectImport(projectPath, pagePath, specifier)),
      ]);
      // Never apply a pending insert to a page or project opened while those reads ran.
      if (pageStateRef.current.currentPage?.path !== pagePath || projectRef.current?.path !== projectPath) {
        return;
      }
      const state = pageStateRef.current.pageState;
      if (state?.editable !== true) {
        return;
      }
      const { model } = state;
      const item = { type: 'svgFile' };
      const context = { insertables, pagePath };
      const subject = placementNodeOfItem(item, { insertables, document: documentOfPath(pagePath) });
      const aimed = insertTargetFor(model, selectedIdRef.current, item, insertables);
      // The one placement rule: a refusal writes nothing, and the nearest valid place is used, with a note saying so.
      const gate = subject === undefined ? undefined : gatePlacement(model, { kind: 'new', node: subject }, aimed, context);
      const notice = gate === undefined ? undefined : placementNotice(gate, translate);
      if (notice !== undefined) {
        showToast(notice.text, notice.tone);
      }
      if (gate?.kind === 'stop') {
        return;
      }
      const target = gate === undefined ? aimed : gate.target;
      const imported = svgFileImport(model, file, {
        // An import removed while the reads ran is no longer there to use.
        sameFile: sameFile.filter((entry) => model.imports.some((held) => held.name === entry.name && held.path === entry.path)),
        paths,
        componentNames: insertables.map((component) => component.name),
      });
      const node = svgFileNode(newId(), imported.name);
      if (commitEdit(svgFileGesture(model, imported, node, target))) {
        showInsertOnCanvas(model, target, node, (nodeId) => canvasPathForRef.current(nodeId));
      }
      setSelectedId(node.id);
    },
    [canvasPathForRef, commitEdit, insertables, pageStateRef, projectRef, selectedIdRef, setSelectedId, showToast, translate],
  );

  const insertSvgFile = useCallback(
    (file: string): void => {
      setInsertOpen(false);
      const refusedFor = editingOffFor('insert');
      if (refusedFor !== undefined) {
        showToast(translate('studio.collab.roleCannot', { role: refusedFor }), 'error');
        return;
      }
      void addSvgFile(file).catch(reportFailure);
    },
    [addSvgFile, reportFailure, setInsertOpen, showToast, translate],
  );
  return { insertSvgFile };
}

/** The imports among `candidates` that resolve to the file at `absolute`. */
async function importsOfFile(
  candidates: readonly ImportDecl[],
  absolute: string,
  resolve: (specifier: string) => Promise<string | undefined>,
): Promise<readonly ImportDecl[]> {
  const wanted = absolute.replaceAll('\\', '/');
  const resolved = await Promise.all(candidates.map((entry) => resolve(entry.path)));
  return candidates.filter((_, index) => resolved[index]?.replaceAll('\\', '/') === wanted);
}
