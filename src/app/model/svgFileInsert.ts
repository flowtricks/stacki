// Inserting one of the project's SVG files as a component: the import and the `<Name />` as one gesture, so one undo
// step. Pure: the page's own imports are resolved, and the file's import path asked for, before this runs
// (src/app/state/appSvgInsert.ts, and Studio's quickInsertPlan.ts).
import { assert } from '../../../shared/core/assert';
import type { NodeId } from '../../../shared/core/brand';
import type { ImportDecl } from '../../../shared/page/pageNode';
import { svgComponentName } from '../../features/palette/svgFiles';
import { namesInScope } from '../../editor/dataSuggest';
import { frontmatterGesture, insertGesture, sequence } from '../../editor/editGestures';
import type { InsertTarget } from '../../editor/insertTarget';
import type { EditGesture } from '../../editor/pageEdits';
import type { EditorModel, EditorNode } from '../../editor/pageView';
import { chooseImportPath, type ImportPaths } from './pageModelGestures';

/** The page's import of an SVG file: the one it has, or the one to add. */
export interface SvgFileImport {
  readonly name: string;
  readonly path: string;
  readonly added: boolean;
}

/** The imports of a page that can stand for a whole SVG file, so the only ones worth resolving. */
export function svgImportsOf(imports: readonly ImportDecl[]): readonly ImportDecl[] {
  return imports.filter((entry) => entry.named !== true && entry.typeOnly !== true && entry.path.endsWith('.svg'));
}

/**
 * The import `file` is used through. `sameFile` are the page's imports that name this very file, whatever their paths
 * look like. One with a capital is used again; a lower-case one (`import logo from …`, read as `logo.src`) cannot be a
 * tag, because Astro would write `<logo>` as an element, so the file gets a second import under a component's name.
 */
export function svgFileImport(
  model: Pick<EditorModel, 'imports' | 'extraFrontmatter'>,
  file: string,
  context: { readonly sameFile: readonly ImportDecl[]; readonly paths: ImportPaths; readonly componentNames: readonly string[] },
): SvgFileImport {
  const usable = context.sameFile.find((entry) => /^[A-Z]/.test(entry.name));
  if (usable !== undefined) {
    return { name: usable.name, path: usable.path, added: false };
  }
  // A project component's name is taken even when the page does not import it: `<Button />` must not mean an icon.
  const taken = new Set([...namesInScope(model.extraFrontmatter ?? '', model.imports), ...model.imports.map((entry) => entry.name), ...context.componentNames]);
  const name = svgComponentName(file, taken);
  assert(!taken.has(name), 'svgFileImport: a new import takes a free name');
  return { name, path: chooseImportPath(model, context.paths), added: true };
}

/** The node an SVG file is inserted as: self-closing, as Astro documents it. */
export function svgFileNode(id: NodeId, name: string): EditorNode {
  return { id, kind: 'component', name, props: {}, children: undefined };
}

/** The import when the page lacks it, then the node: one undo step. */
export function svgFileGesture(model: EditorModel, imported: SvgFileImport, node: EditorNode, target: InsertTarget): EditGesture {
  const insert = insertGesture(model, node, target, { urgency: true });
  if (!imported.added) {
    return insert;
  }
  // The quote every import Stacki adds is written in, unless the path holds one.
  const quote = imported.path.includes("'") ? '"' : "'";
  const withImport = (page: EditorModel): EditorModel => ({ ...page, imports: [...page.imports, { name: imported.name, path: imported.path, quote }] });
  return sequence(frontmatterGesture(model, { coalesceKey: undefined, urgency: true }, withImport), insert);
}
