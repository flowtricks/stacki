// A page built from CMS sections, as the editor shows it (src/features/dynamicBlocks/): the Navigator lists the one
// `<Block>` tag the loop writes, as any tag in the source; the canvas names each copy's box by the component its item
// renders, a double click opens that component as the instance it is, and Settings shows that component's fields bound
// to the values the tag passes (dynamicSettings.ts), written back to the data file they were read from.
//
// The copy a selection is on is the canvas's own word for it: the occurrence of the node a click named
// (app.canvasCopy). Without one (the Navigator's row), the first copy drawn.

import type { ShellView } from '../App';
import { selectedCopy } from '../../features/dynamicBlocks/dynamicCopies';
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
