// A page built from CMS sections, as the editor shows it (src/features/dynamicBlocks/): the Navigator lists each
// loop item's `<Block>` as the component it renders, the canvas names its box by that component, a double click
// opens that component as the instance it is, and Settings shows the props the item passes, written back to the
// data file they were read from.
//
// The copy a selection is on is the canvas's own word for it: the occurrence of the node a click named
// (app.canvasCopy), or the one a Navigator row set. With neither, the first copy drawn.

import type { ShellView } from '../App';
import { nodeAtPath } from '../../editor/editorTree';
import { trailOf } from '../model/pageGestures';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { NavigatorItemRow } from '../../features/structure/ItemRows';
import { dynamicRowsOf, selectedCopy, type DynamicRow } from '../../features/dynamicBlocks/dynamicCopies';
import { renderedCopies, type DynamicComponentRef, type DynamicCopy, type DynamicTag } from '../../../shared/page/dynamicComponents';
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

/** The Navigator's rows for each dynamic tag whose copies are known, by node id. Undefined when the page has none. */
export function dynamicItemRows(
  app: Pick<ShellView, 'dynamicTags' | 'model' | 'selectedId' | 'canvasCopy'>,
  translate: Translator,
): ReadonlyMap<string, readonly NavigatorItemRow[]> | undefined {
  if (app.dynamicTags.size === 0 || app.model === undefined) {
    return undefined;
  }
  const byId = new Map<string, readonly NavigatorItemRow[]>();
  for (const tag of app.dynamicTags.values()) {
    const node = nodeAtPath(app.model.nodes, trailOf(tag.path));
    const rows = dynamicRowsOf(tag);
    if (node === undefined || rows === undefined || rows.length === 0) {
      continue;
    }
    const selected = app.selectedId === node.id ? (app.canvasCopy?.nodeId === node.id ? app.canvasCopy.occurrence : 0) : undefined;
    byId.set(
      node.id,
      rows.map((row) => navigatorRowOf(tag, row, selected, translate)),
    );
  }
  return byId.size === 0 ? undefined : byId;
}

function navigatorRowOf(tag: DynamicTag, row: DynamicRow, selected: number | undefined, translate: Translator): NavigatorItemRow {
  const { copy } = row;
  const key = copy.key;
  const isSelected = selected !== undefined && row.occurrence === selected;
  if (copy.outcome.kind === 'component') {
    const component = copy.outcome.component.name;
    return {
      key: row.key,
      label: component,
      kind: 'component',
      hint: key,
      tooltip: key === undefined ? undefined : translate('structure.item.component', { component, key }),
      occurrence: row.occurrence,
      selected: isSelected,
    };
  }
  const reason = copy.outcome.reason;
  const tooltip =
    key === undefined
      ? translate('structure.item.unknownItem')
      : reason === 'missing-key'
        ? translate('structure.item.missingKey', { key })
        : translate('structure.item.unreadableLookup', { key });
  return { key: row.key, label: tag.name, kind: 'unresolved', hint: key, tooltip, occurrence: row.occurrence, selected: isSelected };
}

/** Selects the dynamic tag `id` as its copy `occurrence`: the canvas outlines that copy and Settings shows its props. */
export function selectDynamicCopy(
  app: Pick<ShellView, 'setSelectedId' | 'setCanvasCopy' | 'dynamicTags' | 'pathFor'>,
  id: string,
  occurrence: number | undefined,
): void {
  app.setSelectedId(id);
  const tag = dynamicTagAt(app, app.pathFor(id));
  const copies = tag === undefined ? undefined : renderedCopies(tag)?.length;
  app.setCanvasCopy(occurrence === undefined ? undefined : { nodeId: id, occurrence, copies, iterations: undefined });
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
