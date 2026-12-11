// A page built from CMS sections, as the editor shows it (src/features/dynamicBlocks/): the Navigator lists the one
// `<Block>` tag the loop writes, as any tag in the source; the canvas names each copy's box by the component its item
// renders, a double click opens that component as the instance it is, and Settings shows that component's fields bound
// to the values the tag passes (dynamicSettings.ts), written back to the data file they were read from.
//
// The copy a selection is on is the canvas's own word for it: the occurrence of the node a click named
// (app.canvasCopy). Without one (the Navigator's row), the first copy drawn.

import { useEffect, useRef, useState } from 'react';
import type { ShellView } from '../App';
import { runtimePick, selectedCopy, type RuntimePick } from '../../features/dynamicBlocks/dynamicCopies';
import type { RenderedMark } from '../../features/preview/PreviewOverlays';
import { readPage } from '../../ipc/bridge';
import { nodeAtPath } from '../../editor/editorTree';
import { trailOf } from '../model/pageGestures';
import type { DynamicComponentRef, DynamicCopy, DynamicTag } from '../../../shared/page/dynamicComponents';
import type { ScanComponent } from '../../../shared/properties/projectScan';

/** The tag at a canvas or tree path of the open file, when main read one there. */
export function dynamicTagAt(app: Pick<ShellView, 'dynamicTags'>, path: string | undefined): DynamicTag | undefined {
  if (path === undefined) {
    return undefined;
  }
  return app.dynamicTags.get(path.split('|').pop() ?? path);
}

/** The copy of the tag at `path` that `occurrence` names, or the selection's copy when it is the selected node. */
export function dynamicCopyAt(
  app: Pick<ShellView, 'dynamicTags'>,
  path: string | undefined,
  occurrence: number | undefined,
): { readonly tag: DynamicTag; readonly copy: DynamicCopy; readonly occurrence: number } | undefined {
  const tag = dynamicTagAt(app, path);
  if (tag === undefined) {
    return undefined;
  }
  const picked = selectedCopy(tag, occurrence);
  return picked === undefined ? undefined : { tag, ...picked };
}

/** The copy the selection is on, when the selected node is a dynamic tag. */
export function selectedDynamicCopy(app: Pick<ShellView, 'dynamicTags' | 'selectedId' | 'canvasCopy' | 'pathFor'>) {
  const id = app.selectedId;
  if (id === undefined) {
    return undefined;
  }
  const occurrence = app.canvasCopy?.nodeId === id ? app.canvasCopy.occurrence : undefined;
  return dynamicCopyAt(app, app.pathFor(id), occurrence);
}

/** The scanned component a copy resolved to, found by its file. */
export function scannedComponentOf(app: Pick<ShellView, 'scan'>, component: DynamicComponentRef): ScanComponent | undefined {
  return app.scan.components.find((entry) => entry.path.replaceAll('\\', '/').endsWith('/' + component.file));
}

/**
 * Opens the component a dynamic tag's copy renders, as that instance: the canvas keeps the page and focuses the copy,
 * as a double click on any instance does. False when the copy is not a component the project has.
 */
export function openDynamicCopy(app: ShellView, path: string, occurrence: number): boolean {
  const found = dynamicCopyAt(app, path, occurrence);
  if (found?.copy.outcome.kind !== 'component') {
    return false;
  }
  const component = found.copy.outcome.component;
  const scanned = scannedComponentOf(app, component);
  // An entry's Content is its Markdown, not a component file the editor opens.
  if (scanned === undefined && !component.file.toLowerCase().endsWith('.astro')) {
    return false;
  }
  void app.openComponent(component.name, path, occurrence, scanned?.path).catch(app.reportFailure);
  return true;
}

/**
 * The component the last canvas click landed on inside the selection, when a block renderer picked it at run time
 * (a Sanity page's `<Block>` drawing `Heading`): the canvas outlines it with its own open button. Opening it goes
 * through the renderer, so back returns there and then to the page.
 */
export function useRenderedPick(app: ShellView): RenderedMark | undefined {
  const copy = app.canvasCopy !== undefined && app.canvasCopy.nodeId === app.selectedId ? app.canvasCopy : undefined;
  const [found, setFound] = useState<{ readonly of: typeof copy; readonly pick: RuntimePick } | undefined>(undefined);
  // The view is a new object every render; the effect reads the latest and runs once per click.
  const view = useRef(app);
  view.current = app;
  useEffect(() => {
    let dropped = false;
    void findRenderedPick(view.current, copy).then((pick) => {
      if (!dropped) {
        setFound(pick === undefined ? undefined : { of: copy, pick });
      }
    }, view.current.reportFailure);
    return () => {
      dropped = true;
    };
  }, [copy]);
  const hostPath = app.pathFor(app.selectedId);
  if (copy === undefined || found?.of !== copy || hostPath === undefined) {
    return undefined;
  }
  const { host, target } = found.pick;
  return {
    hostPath,
    path: target.path,
    occurrence: target.occurrence,
    label: target.name,
    onOpen: () => {
      const instance = { hostPath, occurrence: copy.occurrence };
      const levels =
        host === undefined
          ? [{ name: target.name, file: target.file, ...instance }]
          : [
              { name: host.name, file: host.file, ...instance },
              { name: target.name, file: target.file, hostPath: undefined, occurrence: target.occurrence },
            ];
      void app.openRenderedComponent(levels).catch(app.reportFailure);
    },
  };
}

async function findRenderedPick(app: ShellView, copy: ShellView['canvasCopy']): Promise<RuntimePick | undefined> {
  const projectPath = app.project?.path;
  const file = app.openEditableFile?.path;
  const path = app.pathFor(copy?.nodeId);
  const node = path === undefined || app.model === undefined ? undefined : nodeAtPath(app.model.nodes, trailOf(path));
  if (copy?.components === undefined || projectPath === undefined || file === undefined || node === undefined) {
    return undefined;
  }
  // A loop over a data file is already named and opened by its copy (openDynamicCopy).
  if (dynamicTagAt(app, path) !== undefined) {
    return undefined;
  }
  // A file that cannot be read names nothing to open: the walk stops there.
  const sourceOf = (relative: string) =>
    readPage(`${projectPath}/${relative}`).then(
      (read) => read.source,
      () => undefined,
    );
  const open = await readPage(file);
  return runtimePick({
    file: file.slice(projectPath.length + 1).replaceAll('\\', '/'),
    source: open.source,
    // A renderer's own loop or condition is selected where it renders itself (`Astro.self`): no tag of its own.
    tag: node.kind === 'component' ? node.name : undefined,
    roots: copy.components,
    sourceOf,
  });
}
