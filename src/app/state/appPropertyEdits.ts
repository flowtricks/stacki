// Editing a node's properties: its comment, classes, asset props, renames,
// kind and tag, text, branches and content (App.tsx).

import { projectRelativePath } from '../../lib/projectPath';
import { namesInScope } from '../../editor/dataScope';
import { assetScopeOf, authoredSourcePaths, noteAddedImports, unusedAddedImports, withAssetImports } from '../../editor/richAssetImports';
import { canAddComponent } from '../../features/palette/componentVisibility';
import { currentRole } from '../../lib/currentRole';
import { useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { ClassOutcome, StyleBlockRequest } from '../../features/style/model/host';
import { fileLayoutOf, styleBlockFileSupported, styleBlockInner, UNSUPPORTED_FILE } from '../../features/style/model/firstStyleBlock';
import { useCallback, useRef } from 'react';
import { labelsNode } from '../../../shared/page/leadingNote';
import type { Attr } from '../../../shared/page/pageNode';
import { findWithParent, noteValue } from '../../editor/treeSelection';
import { assert } from '../../../shared/core/assert';
import { ASTRO_ASSETS } from '../../features/palette/astroAssets';
import { droppedForComponent, droppedForElement, toggledElseBranch, withComponentImport } from '../model/pageModelGestures';
import {
  sequence,
  frontmatterGesture,
  attributeRenameGesture,
  inlineStyleGesture,
  insertGesture,
  loopRenameGesture,
  variableRenameGesture,
  nodeGesture,
  propsGesture,
  removalGesture,
  withChildren,
} from '../../editor/editGestures';
import { readFrontmatter } from '../../../shared/page/frontmatterSource';
import { isAttributeHost } from '../../../shared/engine/intent';
import { hasClass, withClass, type ClassPlacement } from '../../editor/classAttr';
import type { EditGesture } from '../../editor/pageEdits';
import type { PropPlacements } from '../../editor/editGestures';
import { attributeRemoval, classRemoval, type PropRemoval } from '../../editor/selectorRemoval';
import { withAttributes } from '../../editor/attributesBinding';
import { previewAddedClass, previewClassProps, previewRemovedClass } from '../../editor/previewClassPatch';
import { reportActionToast } from '../../ui/errorNotices';
import { attributeCodeRange } from '../../features/code/codePanelModel';
import { cleanError } from '../../lib/cleanError';
import type { AssetReference, PickedAsset } from '../../ui/AssetField';
import type { InlineNode } from '../../features/props/RichContent';
import type { TextPiece } from '../../features/props/textConnect';
import { textPiecesGesture } from '../model/textPieces';
import type { Rename } from '../../features/props/propNodeEditors';
import { renameProblemText } from '../../editor/renameProblems';
import { checkLoopHead, planVariableRename, type VariableRename } from '../../../shared/engine/variableRename';
import type { PropValues } from '../../features/props/propRules';
import { findEditorNodeById as findNodeById } from '../../editor/pageState';
import { type EditorModel, type EditorNode } from '../../editor/pageView';
import { withNode } from '../../editor/insertGestures';
import { diffCodePatch } from '../../../shared/engine/codePatch';
import { LIMITS } from '../../../shared/core/limits';
import { withInnerSource } from '../../features/props/richTextContent';
import { findImportPath } from '../../ipc/appBridge';
import { assetBindingName } from '../../../shared/properties/componentDefaultValues';
import { newId, inlineWithIds, tagChangeGesture, restatedText, statedText, frontmatterOf } from '../model/nodeFactory';
import { withPrunedImports, chooseImportPath, styleTagNode } from '../model/pageGestures';
import { useCoreState } from './appLifecycle';
import { useLifecycle } from './appNavigation';
import { useHistory } from './appNodeEdits';
import { useNodeEdits } from './appShortcuts';

// The note above a node.
export function useComment(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;

  // Write (or clear) that comment. Empty text removes the node entirely, so
  // clearing the field doesn't leave `<!---->` behind.
  const setComment = useCallback(
    (nodeId: string, text: string) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }
      const found = findWithParent(state.model.nodes, nodeId);
      if (!found) {
        return;
      }
      const previous = found.index > 0 ? found.siblings[found.index - 1] : undefined;
      // The label by the Navigator's rule (shared/page/leadingNote.ts), the one a move carries.
      const existing = previous !== undefined && labelsNode(previous.kind, found.node.kind) ? previous : undefined;
      const body = String(text ?? '').trim();
      if (!body) {
        if (existing) {
          // Step 6, remove: clearing the field takes the note out.
          commitEdit(removalGesture([existing.id], { urgency: false }));
        }
        return;
      }
      // The parser keeps the raw text between the delimiters, so it is padded
      // to serialize as `<!-- text -->` the way a hand-written one reads — and
      // a note written as a divider keeps its rule, to the same width, so a
      // column of them stays lined up.
      const value = noteValue(existing?.value, body);
      assert(value !== undefined, 'A nonempty comment produces a serialized value');
      if (!existing) {
        // Step 6, insert: a new note, right above its node.
        const note: EditorNode = { id: newId(), kind: 'comment', value };
        const place = { parentId: found.parent?.id ?? undefined, index: found.index };
        commitEdit(insertGesture(state.model, note, place, { urgency: false }));
        return;
      }
      // Step 9, rewording: the note restated, its new words placed on its bytes.
      const note = findNodeById(state.model.nodes, existing.id);
      if (note?.kind !== 'comment') {
        return;
      }
      const options = { coalesceKey: `comment:${nodeId}`, urgency: false };
      commitEdit(nodeGesture(note.id, { ...note, value }, options));
    },
    [commitEdit, pageStateRef],
  );
  return { setComment };
}

// Classes and props.
export function useClassEdits(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;
  const addClassToNode = useAddClassToNode(coreState, lifecycle, history);
  const addStyleBlock = useAddStyleBlock(coreState, lifecycle, history);
  const { removeClassFromNode, removeAttributeFromNode } = useRemoveFromNode(coreState, lifecycle, history);

  // Step 6, attribute: set or remove one prop, as an edit request when it has
  // an intent form (editGestures.ts), else as a whole-model save.
  const setProp = useCallback(
    (nodeId: string, propName: string, value: Attr | undefined, immediate = false, previewPath?: string, placements?: PropPlacements) => {
      const coalesceKey = `prop:${nodeId}:${propName}`;
      const options = { coalesceKey, urgency: immediate, placements };
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      const previous = propName === 'style' ? node?.props?.['style'] : undefined;
      if (previous?.type === 'string' && value?.type === 'string') {
        // Step 6, inline CSS: one declaration changed is one declaration edited.
        const styles = { before: previous.value, after: value.value };
        commitEdit(inlineStyleGesture(nodeId, styles, options));
        return;
      }
      if (commitEdit(propsGesture(nodeId, { [propName]: value }, options))) {
        previewClassProps(previewPath, node, { [propName]: value });
      }
    },
    [commitEdit, pageStateRef],
  );

  // Several props in one edit, so picking an image and getting its width and
  // height back is a single undo rather than three.
  const setProps = useCallback(
    (nodeId: string, patch: PropValues, immediate = true, previewPath?: string, placements?: PropPlacements) => {
      const coalesceKey = `props:${nodeId}:${Object.keys(patch).join(',')}`;
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (commitEdit(propsGesture(nodeId, patch, { coalesceKey, urgency: immediate, placements }))) {
        previewClassProps(previewPath, node, patch);
      }
    },
    [commitEdit, pageStateRef],
  );
  // An element's whole attribute list, in order: connecting it to an
  // attributes prop puts the defaults before the spread and its own after,
  // which a patch (new names last) cannot say. One node rewrite, one undo.
  const replaceProps = useCallback(
    (nodeId: string, props: Readonly<Record<string, Attr>>) => {
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (node === undefined) {
        return;
      }
      assert(node.id === nodeId, 'replaceProps: the node found is the one named');
      const next = withAttributes(node, props);
      commitEdit(nodeGesture(nodeId, next, { coalesceKey: undefined, urgency: true }));
    },
    [commitEdit, pageStateRef],
  );
  return { addClassToNode, addStyleBlock, removeClassFromNode, removeAttributeFromNode, setProp, setProps, replaceProps };
}

function useAddClassToNode(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>, history: ReturnType<typeof useHistory>) {
  const translate = useTranslate();
  const { pageStateRef } = coreState;
  const { flushSave, showToast } = lifecycle;
  const { commitEdit } = history;
  // Typing a bare class in the style panel's selector box puts it on the
  // element too — a rule for a class the element doesn't carry would never
  // apply. Where it goes depends on how the element's classes are written: a
  // plain `class`, a `class:list`, or a template literal (see classAttr.ts).
  // Other expressions stay intact while class:list adds the new class.
  // Resolves with the page edit's outcome, once it reached disk or was
  // refused: the style panel writes the class's rule only after it applied
  // (step 6, plan §3.3 — outcome-gated, never a fabricated atomicity).
  return useCallback(
    async (nodeId: string, className: string, placement: ClassPlacement, previewPath?: string): Promise<ClassOutcome> => {
      const clean = String(className || '').trim();
      const state = pageStateRef.current.pageState;
      if (!nodeId || !clean || !state?.editable) {
        return { tag: 'refused', message: translate('shell.refusal.noElement') };
      }
      const node = findNodeById(state.model.nodes, nodeId);
      if (!node) {
        return { tag: 'refused', message: translate('shell.refusal.elementGone') };
      }
      const plan = planClassEdit(nodeId, node, clean, placement, translate);
      if (plan.tag === 'present') {
        return { tag: 'applied' };
      }
      if (plan.tag === 'refused') {
        showToast(plan.message, 'error');
        return { tag: 'refused', message: plan.message };
      }
      if (!commitEdit(plan.gesture)) {
        return { tag: 'refused', message: translate('shell.refusal.notQueued') };
      }
      previewAddedClass(previewPath, clean);
      try {
        await flushSave();
        return { tag: 'applied' };
      } catch (error: unknown) {
        return { tag: 'refused', message: cleanError(error) };
      }
    },
    [commitEdit, flushSave, showToast, pageStateRef, translate],
  );
}

type ClassPlan = { readonly tag: 'present' } | { readonly tag: 'refused'; readonly message: string } | { readonly tag: 'edit'; readonly gesture: EditGesture };

// The page edit that puts `clean` on a node, or why it cannot be: shared by the class typed in
// the selector box and the first styles of a page (useAddStyleBlock), so both put a class on
// an element the same way.
function planClassEdit(nodeId: string, node: EditorNode, clean: string, placement: ClassPlacement, translate: Translator): ClassPlan {
  // Bare text has no tag to hold the class. Refused here, so the panel can
  // say why and the page never queues an edit it cannot state.
  if (!isAttributeHost(node.kind)) {
    return { tag: 'refused', message: translate('shell.refusal.plainText') };
  }
  if (hasClass(node.props, clean)) {
    return { tag: 'present' };
  }
  const edit = withClass(node.props, clean, placement);
  if (!edit) {
    return { tag: 'refused', message: translate('shell.refusal.classAdd', { name: clean }) };
  }
  // Step 6, attribute: the class attribute, as its own edit request.
  const patch = { [edit.key]: edit.value, ...(edit.remove ? { class: undefined } : {}) };
  const gesture = propsGesture(nodeId, patch, { coalesceKey: undefined, urgency: true });
  // Migrating class to class:list must be one node rewrite, so a failed
  // second attribute write cannot leave duplicate class attributes.
  return { tag: 'edit', gesture: edit.remove ? { ...gesture, request: () => undefined } : gesture };
}

// The first styles of a page that has no style source (firstStyleBlock.ts), or the tag of its own that
// "Create <style>" stands for (newStyleTarget.ts): a `<style>` block (`is:global` per the project's setting) at the end of the open file and, when the rule needs one, a class on the selected
// element. Both are ONE gesture, so one edit on disk and one undo step: undoing the block
// leaves no class behind that styles nothing, and undoing the class leaves no orphan rule.
function useAddStyleBlock(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>, history: ReturnType<typeof useHistory>) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const { pageStateRef } = coreState;
  const { flushSave } = lifecycle;
  const { commitEdit } = history;
  return useCallback(
    async (nodeId: string, request: StyleBlockRequest, previewPath?: string): Promise<ClassOutcome> => {
      const { currentPage, pageState: state } = pageStateRef.current;
      if (!nodeId || !state?.editable) {
        return { tag: 'refused', message: translate('shell.refusal.noElement') };
      }
      if (!styleBlockFileSupported(currentPage?.path)) {
        return { tag: 'refused', message: translateDescribed(UNSUPPORTED_FILE) };
      }
      const node = findNodeById(state.model.nodes, nodeId);
      if (!node) {
        return { tag: 'refused', message: translate('shell.refusal.elementGone') };
      }
      // The class is planned before anything is queued: a refusal must leave the page as it was.
      const plan =
        request.className === undefined ? ({ tag: 'present' } as const) : planClassEdit(nodeId, node, request.className, request.placement, translate);
      if (plan.tag === 'refused') {
        return { tag: 'refused', message: plan.message };
      }
      const block = styleTagNode(newId(), styleBlockInner(request.css, fileLayoutOf(state.source)), request.attributes);
      const insert = insertGesture(state.model, block, undefined, { urgency: true });
      if (!commitEdit(plan.tag === 'edit' ? sequence(insert, plan.gesture) : insert)) {
        return { tag: 'refused', message: translate('shell.refusal.notQueued') };
      }
      if (request.className !== undefined) {
        previewAddedClass(previewPath, request.className);
      }
      try {
        await flushSave();
        return { tag: 'applied' };
      } catch (error: unknown) {
        return { tag: 'refused', message: cleanError(error) };
      }
    },
    [commitEdit, flushSave, pageStateRef, translate, translateDescribed],
  );
}

// A chip selected in the Style panel's selector field, then Delete: the class or
// attribute comes off the element's tag as written, as one attribute edit (one
// undo step), `class` and `class:list` together when both name it. What decides
// whether that is safe is selectorRemoval.ts; a refusal is shown as a toast and
// nothing is written. A refusal about code (a computed class:list entry) offers
// 'Show in code', which opens the Code panel on that exact piece of code.
function useRemoveFromNode(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>, history: ReturnType<typeof useHistory>) {
  const translate = useTranslate();
  const { pageStateRef, setCodeReveal, setLeftTab, setSelectedId } = coreState;
  const { flushSave, showToast } = lifecycle;
  const { commitEdit } = history;
  const showRefusal = useCallback(
    (nodeId: string, removal: Extract<PropRemoval, { readonly tag: 'refused' }>) => {
      const site = removal.site;
      if (site === undefined) {
        showToast(removal.reason, 'error');
        return;
      }
      reportActionToast(removal.reason, 'error', [
        {
          label: translate('editor.selectorRemoval.showInCode'),
          run: () => {
            const state = pageStateRef.current.pageState;
            const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
            const range = state === undefined || node === undefined ? undefined : attributeCodeRange(state.source, node, site.attribute, site.snippet);
            setSelectedId(nodeId);
            setCodeReveal(range === undefined ? undefined : { nodeId, ...range, code: site.snippet.code });
            setLeftTab('code');
          },
        },
      ]);
    },
    [pageStateRef, setCodeReveal, setLeftTab, setSelectedId, showToast, translate],
  );
  const removeFromNode = useCallback(
    async (
      nodeId: string,
      preview: { readonly path: string | undefined; readonly removedClass: string | undefined },
      plan: (props: Readonly<Record<string, Attr>> | undefined) => PropRemoval,
    ): Promise<ClassOutcome> => {
      const state = pageStateRef.current.pageState;
      if (!nodeId || !state?.editable) {
        return { tag: 'refused', message: translate('shell.refusal.noElement') };
      }
      const node = findNodeById(state.model.nodes, nodeId);
      if (!node) {
        return { tag: 'refused', message: translate('shell.refusal.elementGone') };
      }
      assert(node.id === nodeId, 'removeFromNode: the node found is the one named');
      const removal = plan(node.props);
      if (removal.tag === 'refused') {
        showRefusal(nodeId, removal);
        return { tag: 'refused', message: removal.reason };
      }
      const patch = removal.patch;
      assert(Object.keys(patch).length > 0, 'removeFromNode: an edit names the props it writes');
      if (!commitEdit(propsGesture(nodeId, patch, { coalesceKey: undefined, urgency: true }))) {
        return { tag: 'refused', message: translate('shell.refusal.notQueued') };
      }
      // The canvas drops the class at once rather than after the save's re-render.
      // The static names cover `class="…"` and whole entries; the named class covers
      // the rest (`cond && 'a'`, an object key), which the static read can't see.
      previewClassProps(preview.path, node, patch);
      if (preview.removedClass !== undefined) {
        previewRemovedClass(preview.path, preview.removedClass);
      }
      try {
        await flushSave();
        return { tag: 'applied' };
      } catch (error: unknown) {
        // The write failed, so the canvas gets the class back rather than showing an edit that never landed.
        if (preview.removedClass !== undefined) {
          previewAddedClass(preview.path, preview.removedClass);
        }
        return { tag: 'refused', message: cleanError(error) };
      }
    },
    [commitEdit, flushSave, showRefusal, pageStateRef, translate],
  );
  const removeClassFromNode = useCallback(
    (nodeId: string, className: string, previewPath?: string) =>
      removeFromNode(nodeId, { path: previewPath, removedClass: className }, (props) => classRemoval(props, className, translate)),
    [removeFromNode, translate],
  );
  const removeAttributeFromNode = useCallback(
    (nodeId: string, attributeName: string) =>
      removeFromNode(nodeId, { path: undefined, removedClass: undefined }, (props) => attributeRemoval(props, attributeName, translate)),
    [removeFromNode, translate],
  );
  return { removeClassFromNode, removeAttributeFromNode };
}

// Writing an asset pick into a prop.
export function useAssetProp(coreState: ReturnType<typeof useCoreState>, classEdits: ReturnType<typeof useClassEdits>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef, projectRef } = coreState;
  const { setProp, setProps } = classEdits;
  const { commitEdit } = history;

  // Writes an asset pick into a prop. The root decides the form:
  //
  //   public/  served as-is → a URL string, src="/hero.png"
  //   src/     built and optimised → an ESM import, src={hero}
  //
  // The src/ form is the one Astro wants for <Image>: it carries the file's
  // real dimensions, so nothing has to be typed in and MissingImageDimension
  // can't happen. A plain <img>, or a component prop typed as a string, gets
  // `hero.src` instead: it needs the URL out of the imported object, not the
  // object (assetReferenceFor in elementState.ts decides).
  //
  // `also` are props written in the same edit, so one undo step: the alt text an
  // app's image pick came with (assetPick.ts onPickWithAlt).
  const setAssetProp = useCallback(
    async (
      nodeId: string,
      propName: string,
      picked: PickedAsset & { readonly abs?: string },
      reference: AssetReference,
      also: PropValues = {},
      placements?: PropPlacements,
    ) => {
      assert(also[propName] === undefined, 'setAssetProp: the picked prop is not also written beside itself');
      const { pageState: state, currentPage: page } = pageStateRef.current;
      if (!state?.editable || !page?.path || !picked?.rel) {
        return;
      }
      const withoutRoot = picked.rel.split('/').slice(1).join('/');
      if (picked.root !== 'src') {
        const value: Attr = { type: 'string', value: '/' + withoutRoot };
        if (Object.keys(also).length === 0) {
          setProp(nodeId, propName, value, true, undefined, placements);
        } else {
          setProps(nodeId, { [propName]: value, ...also }, true, undefined, placements);
        }
        return;
      }
      const projectPath = projectRef.current?.path;
      if (!projectPath) {
        return;
      }
      const abs = picked.abs || `${projectPath}/${picked.rel}`;
      const paths = await findImportPath(projectPath, page.path, abs);
      const latest = pageStateRef.current.pageState;
      if (!latest?.editable) {
        return;
      }
      const model = latest.model;
      const node = findNodeById(model.nodes, nodeId);
      if (!node) {
        return;
      }
      const spec = chooseImportPath(model, paths);
      // Reuse the binding if this file is already imported — importing the
      // same asset twice under two names is just noise.
      let local = (model.imports || []).find((i) => !i.named && i.path === spec)?.name;
      const added = local === undefined;
      if (!local) {
        local = assetBindingName(picked.rel, new Set((model.imports || []).map((i) => i.name)));
      }
      const binding = local;
      // Step 6, prop and frontmatter: the prop as a request, then the import
      // it needs and the one a replaced image leaves behind — one undo step.
      const value = { type: 'expr' as const, value: reference === 'url' ? `${binding}.src` : binding };
      const options = { coalesceKey: undefined, urgency: true };
      const prop = propsGesture(nodeId, { [propName]: value, ...also }, { ...options, placements });
      const imported = (current: EditorModel): EditorModel => {
        const entry = { name: binding, path: spec, quote: "'" };
        const imports = added ? [...current.imports, entry] : current.imports;
        // Picking a second image over a first leaves the first one's import
        // behind with nothing pointing at it.
        return withPrunedImports({ ...current, imports });
      };
      const afterProp = prop.apply(model);
      const changed = frontmatterOf(imported(afterProp)) !== frontmatterOf(afterProp);
      commitEdit(changed ? sequence(prop, frontmatterGesture(afterProp, options, imported)) : prop);
    },
    [commitEdit, setProp, setProps, pageStateRef, projectRef],
  );
  return { setAssetProp };
}

// Renaming an attribute.
export function useRenameProp(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;

  // Renames an attribute in place, preserving its value and position (step 9:
  // a rename-attribute request, the name's bytes alone).
  const renameProp = useCallback(
    (nodeId: string, oldName: string, newName: string) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }
      const names = { from: oldName, to: newName };
      const gesture = attributeRenameGesture(state.model, nodeId, names);
      if (gesture) {
        commitEdit(gesture);
      }
    },
    [commitEdit, pageStateRef],
  );
  return { renameProp };
}

// Turning a tag into a component.
export function useNodeKind(coreState: ReturnType<typeof useCoreState>, nodeEdits: ReturnType<typeof useNodeEdits>, history: ReturnType<typeof useHistory>) {
  const { insertables, pageStateRef } = coreState;
  const { resolveImportPath } = nodeEdits;
  const { commitEdit } = history;

  // Switches a plain element's tag. Attributes that belonged to the old
  // tag's built-in schema but aren't valid for the new one are dropped
  // (loading="eager" on img → div); global, data-* and aria-* attributes
  // and anything custom stay.
  // Renaming a node's tag can change what kind of node it is. Astro decides
  // that by case: `<div>` is an element, `<AstroLogo>` is a component — and a
  // component is only real if something in the frontmatter provides it, so a
  // capitalised name is only accepted when it names a project component or an
  // existing import. Typing `div` over a component turns it back.
  const changeNodeKind = useCallback(
    async (nodeId: string, newTag: string) => {
      const name = String(newTag || '').trim();
      if (!/^[A-Z][\w$]*$/.test(name)) {
        return false;
      }
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return false;
      }
      const already = (state.model.imports || []).some((i) => i.name === name);
      const comp = insertables.find((component) => component.name === name);
      const asset = ASTRO_ASSETS.some((entry) => entry.name === name);
      if (!already && !comp && !asset) {
        return false;
      } // nothing provides it
      // A component the role is not offered is not there to change into; one the page already imports is, as for paste.
      if (comp && !already && !canAddComponent(currentRole(), comp)) {
        return false;
      }
      const paths = comp && !already ? await resolveImportPath(comp.path) : undefined;
      const current = pageStateRef.current.pageState;
      const model = current?.editable ? current.model : undefined;
      const node = model ? findNodeById(model.nodes, nodeId) : undefined;
      if (!model || !node) {
        return false;
      }
      if (node.name === name) {
        return true;
      }
      // Attributes that belonged to the old element's tag mean nothing to a
      // component; class, data- and aria- carry over the way they do for a
      // tag change.
      const dropped = droppedForComponent(node);
      const imported = (pageModel: EditorModel): EditorModel => withComponentImport(pageModel, name, { paths, asset });
      const change = { kind: 'component' as const, name, asset, dropped };
      commitEdit(tagChangeGesture(model, node, change, imported));
      return true;
    },
    [insertables, commitEdit, resolveImportPath, pageStateRef],
  );
  return { changeNodeKind };
}

// Changing an element’s tag.
export function useElementTag(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;

  const changeElementTag = useCallback(
    (nodeId: string, newTag: string) => {
      const tag = String(newTag || '')
        .trim()
        .toLowerCase();
      if (!/^[a-z][a-z0-9-]*$/.test(tag)) {
        return;
      }
      const state = pageStateRef.current.pageState;
      const model = state?.editable ? state.model : undefined;
      const node = model ? findNodeById(model.nodes, nodeId) : undefined;
      if (!model || !node || node.name === tag) {
        return;
      }
      // A component becoming a plain tag keeps only what a tag understands:
      // its props were the component's API, and they'd be junk attributes on
      // a <div>.
      const dropped = droppedForElement(node, tag);
      const change = { kind: 'element' as const, name: tag, asset: false, dropped };
      commitEdit(tagChangeGesture(model, node, change, withPrunedImports));
    },
    [commitEdit, pageStateRef],
  );
  return { changeElementTag };
}

// A node’s text, and the frontmatter.
export function useNodeText(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const translate = useTranslate();
  const { pageStateRef } = coreState;
  const { commitEdit, scheduleSave } = history;

  // `renames` (loop editor only) carries the variable names this edit is
  // changing, so references below the node follow along. A rename touches
  // many nodes at once, so it saves immediately and gets its own history
  // entry instead of coalescing with the keystrokes around it.
  // `immediate` skips the typing coalesce for an edit that arrives already committed
  // (the style panel writing a <style> block): waiting 300 ms there just delays the
  // canvas, since the next keystroke it was batching with never comes.
  const setNodeText = useCallback(
    (nodeId: string, value: string, renames: readonly Rename[] | undefined = undefined, immediate: boolean | 'live' = false) => {
      const renaming = (renames || []).some((rename) => rename.from && rename.to && rename.from !== rename.to);
      const state = pageStateRef.current.pageState;
      if (renaming && state?.editable) {
        // Step 6, loop rename (multi-span): the parameters and every reference
        // below, as rename-binding requests, when the head changed nothing else.
        const pairs = (renames || []).flatMap((rename) => (rename.from && rename.to ? [{ from: rename.from, to: rename.to }] : []));
        const change = { head: value, renames: pairs };
        const gesture = loopRenameGesture(state.model, nodeId, change, { urgency: true });
        if (gesture) {
          commitEdit(gesture);
          return;
        }
      }
      // Step 9: everything else the field says is the node restated.
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (node !== undefined && !renaming && statedText(node) === value) {
        // Already what the node holds: the style panel committing the CSS its
        // live writes already put there, or a field left as it was. A request
        // that changes nothing is refused by the planner, and its notice would
        // report a failure after a success. A commit still saves at once.
        if (immediate === true) {
          scheduleSave(true);
        }
        return;
      }
      const next = node ? restatedText(node, value, renames) : undefined;
      if (!next) {
        return;
      }
      const coalesceKey = renaming ? undefined : `text:${nodeId}`;
      commitEdit(nodeGesture(nodeId, next, { coalesceKey, urgency: renaming || immediate }));
    },
    [commitEdit, pageStateRef, scheduleSave],
  );

  // The code editor and file writer share the same frontmatter model, so
  // editing code preserves named imports, interleaved statements and spacing.
  // Step 6, frontmatter: the block the code describes, as a request whose
  // slot is only what differs.
  const setFrontmatter = useCallback(
    (code: string) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }
      // Object.assign, as the legacy setFrontmatter did: the block's fields replace the model's.
      const written = (model: EditorModel): EditorModel => Object.assign({}, model, readFrontmatter(code));
      const options = { coalesceKey: 'frontmatter', urgency: false };
      commitEdit(frontmatterGesture(state.model, options, written));
    },
    [commitEdit, pageStateRef],
  );

  // A frontmatter variable renamed across the file, or why it can't be: the Code
  // row and the declaration's popup both come through here, so they refuse the
  // same things. Stated against the bytes the page's edits are stated against.
  const renameVariable = useCallback(
    (rename: VariableRename): string | undefined => {
      const state = pageStateRef.current.pageState;
      const origin = state?.editable ? state.origin : undefined;
      if (origin === undefined) {
        return translate('shell.history.waitForSave');
      }
      const plan = planVariableRename(origin, rename);
      if (!plan.ok) {
        return renameProblemText(plan.problem, translate);
      }
      return commitEdit(variableRenameGesture(origin, rename, plan.hunks)) ? undefined : translate('shell.loop.notEditable');
    },
    [commitEdit, pageStateRef, translate],
  );

  // The Code row: checked first, because this text compiles into the page and a
  // wrong name there is a crash. `renames` are the loop's own parameters, which
  // the ordinary edit carries into its children.
  const setLoopHead = useCallback(
    (nodeId: string, value: string, renames: readonly Rename[]): string | undefined => {
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (node?.kind !== 'map') {
        return translate('shell.loop.gone');
      }
      const origin = state?.editable ? state.origin : undefined;
      const checked = origin === undefined ? undefined : checkLoopHead(origin, { id: nodeId, before: node.head, after: value });
      if (checked?.kind === 'problem') {
        return renameProblemText(checked.problem, translate);
      }
      if (checked?.kind === 'rename') {
        return renameVariable(checked.rename);
      }
      setNodeText(nodeId, value, renames);
      return undefined;
    },
    [pageStateRef, renameVariable, setNodeText, translate],
  );
  return { renameVariable, setFrontmatter, setLoopHead, setNodeText };
}

// A condition’s else branch, and the frontmatter’s declarations.
export function useBranchEdits(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;

  // Adds or removes a condition's else branch. Removing keeps the markup that
  // was in it — it moves to the then branch rather than being deleted — so the
  // button can't quietly throw work away.
  // Step 9: the condition restated with its branches.
  const toggleElseBranch = useCallback(
    (nodeId: string, want: boolean) => {
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (!node || node.kind !== 'cond') {
        return;
      }
      const next = toggledElseBranch(node, want ? 'else' : 'no-else', newId);
      if (!next) {
        return;
      }
      commitEdit(nodeGesture(nodeId, next, { coalesceKey: undefined, urgency: true }));
    },
    [commitEdit, pageStateRef],
  );

  // Replaces the frontmatter's non-import code (its declarations), leaving the
  // import list alone. What the props panel edits when you open the source
  // behind a `{data}` prop — the imports aren't in play there, so they don't
  // need re-extracting.
  const setExtraFrontmatter = useCallback(
    (code: string) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }
      const written = (model: EditorModel): EditorModel => ({ ...model, extraFrontmatter: code });
      const options = { coalesceKey: 'frontmatter', urgency: false };
      commitEdit(frontmatterGesture(state.model, options, written));
    },
    [commitEdit, pageStateRef],
  );

  return { setExtraFrontmatter, toggleElseBranch };
}

// A node’s text content and inline children.
export function useContentEdits(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef, projectRef } = coreState;
  const { commitEdit } = history;

  // Sets the text content of a component (single text child convenience).
  // Where each node's loose text last sat, so emptying the Content field and
  // typing again restores its place rather than appending.
  const textSlotRef = useRef<Record<string, number>>({});

  // Step 9: the text child restated, removed, or inserted where it last sat —
  // or, for a tag with no children yet (`<Card />`), the tag restated with it.
  const setNodeContent = useCallback(
    (nodeId: string, value: string) => {
      const state = pageStateRef.current.pageState;
      const model = state?.editable ? state.model : undefined;
      const node = model ? findNodeById(model.nodes, nodeId) : undefined;
      if (!model || !node || node.kind === 'text') {
        return;
      }
      const options = { coalesceKey: `content:${nodeId}`, urgency: false };
      const children = node.children ?? undefined;
      const at = children ? children.findIndex((child) => child.kind === 'text') : -1;
      const textNode = children?.[at];
      // Emptying the field takes the text node out rather than leaving an
      // empty one behind — but where it sat is remembered, so clearing the
      // field and typing again puts the words back among the children
      // instead of after all of them.
      if (textNode) {
        if (value) {
          commitEdit(nodeGesture(textNode.id, { ...textNode, value }, options));
        } else {
          textSlotRef.current[nodeId] = at;
          commitEdit(removalGesture([textNode.id], { urgency: false }));
        }
        return;
      }
      if (!value) {
        return;
      }
      const text: EditorNode = { id: newId(), kind: 'text', value };
      if (!children) {
        commitEdit(nodeGesture(nodeId, withChildren(node, [text]), options));
        return;
      }
      const back = textSlotRef.current[nodeId];
      const index = back !== undefined && Number.isInteger(back) && back <= children.length ? back : children.length;
      commitEdit(insertGesture(model, text, { parentId: nodeId, index }, { urgency: false }));
    },
    [commitEdit, pageStateRef],
  );

  // Replaces a node's inline children wholesale (rich Content field edits).
  // Nodes arrive from the editor without ids — assign fresh ones.
  const setNodeInline = useCallback(
    (nodeId: string, kids: readonly InlineNode[]): boolean => {
      // Step 9: the node restated with its new inline children.
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (!node || node.kind === 'text') {
        return false;
      }
      // An image or video picked from src/ is written as its import (richAssetImports.ts): at its own path it would
      // not exist in the built site.
      const project = projectRef.current?.path;
      const file = pageStateRef.current.currentPage?.path;
      const model = state?.editable ? state.model : undefined;
      const imported =
        model === undefined || project === undefined || file === undefined || !('imports' in model)
          ? undefined
          : withAssetImports(kids, assetScopeOf(projectRelativePath(project, file, window.avb.platform), model.imports), {
              taken: namesInScope(model.extraFrontmatter, model.imports),
              authored: authoredSourcePaths(node.children ?? []),
            });
      const next = withChildren(node, inlineWithIds(imported?.content ?? kids, 0));
      // Content was explicitly edited. The printer's layout-preservation comparison
      // ignores whitespace, so keeping the old inner source could restore a deleted
      // space on save and send a different value back to the focused field.
      Reflect.deleteProperty(next, 'source');
      const restated = nodeGesture(nodeId, next, { coalesceKey: `content:${nodeId}`, urgency: false });
      if (model === undefined || !('imports' in model) || project === undefined || file === undefined) {
        return commitEdit(restated);
      }
      const relative = projectRelativePath(project, file, window.avb.platform);
      const added = imported?.added ?? [];
      noteAddedImports(relative, added);
      // An import these editors added goes again with the last image or video that named it.
      const unused = unusedAddedImports(relative, {
        imports: model.imports,
        nodes: restated.apply(model).nodes,
        frontmatter: model.extraFrontmatter,
      });
      if (added.length === 0 && unused.size === 0) {
        return commitEdit(restated);
      }
      const importing = frontmatterGesture(model, { coalesceKey: undefined, urgency: false }, (current) =>
        'imports' in current
          ? {
              ...current,
              imports: [
                ...current.imports.filter((entry) => !unused.has(entry.name)),
                ...added.filter((entry) => !current.imports.some((known) => known.name === entry.name)),
              ],
            }
          : current,
      );
      // A new import is written ahead of the content that names it; one no longer named, after the content let go of it.
      return commitEdit(added.length > 0 ? sequence(importing, restated) : sequence(restated, importing));
    },
    [commitEdit, pageStateRef, projectRef],
  );
  // A text connected to data or back to words (TextConnectField.tsx): the node
  // restated as its pieces, the nodes beside it left as they are (textPieces.ts).
  const setNodeTextPieces = useCallback(
    (nodeId: string, pieces: readonly TextPiece[]) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }
      const gesture = textPiecesGesture(state.model, nodeId, pieces);
      if (gesture !== undefined) {
        commitEdit(gesture);
      }
    },
    [commitEdit, pageStateRef],
  );
  // A node's content written as code (the rich text code view): the bytes between its tags and nothing else, as one
  // patch of the file, so markup the panel cannot read (a component, an expression) is never reprinted.
  const setNodeContentSource = useCallback(
    (nodeId: string, next: string, shown: string) => {
      const state = pageStateRef.current.pageState;
      const node = state?.editable ? findNodeById(state.model.nodes, nodeId) : undefined;
      if (!node || (node.kind !== 'component' && node.kind !== 'element')) {
        return;
      }
      commitEdit(contentSourceGesture(node, { next, shown }));
    },
    [commitEdit, pageStateRef],
  );
  return { setNodeContent, setNodeInline, setNodeTextPieces, setNodeContentSource };
}

// `shown` is the code the view was showing: a file whose bytes between the tags changed since is not written over.
function contentSourceGesture(node: EditorNode, change: { readonly next: string; readonly shown: string }): EditGesture {
  const { next } = change;
  assert(next.length <= LIMITS.ipcFieldCharsMax, 'Content code fits one field');
  return {
    coalesceKey: `content:${node.id}`,
    urgency: false,
    stream: undefined,
    request: (refOf, origin) => {
      const ref = refOf(node.id);
      if (ref === undefined) {
        return undefined;
      }
      const element = origin.source.slice(ref.span.start, ref.span.end);
      // The view read these bytes from the file: the node's own `source` is only kept for content the printer would
      // lay out otherwise, so it cannot say what is between the tags.
      const rewritten = withInnerSource(element, { name: node.name ?? '', inner: change.shown }, next);
      if (rewritten === undefined) {
        return undefined;
      }
      const target = origin.source.slice(0, ref.span.start) + rewritten + origin.source.slice(ref.span.end);
      const patch = diffCodePatch(origin.source, target);
      return patch.ok && patch.value.length > 0 ? [{ tag: 'code-patch', hunks: patch.value }] : undefined;
    },
    // The page is parsed again once the patch lands; until then the node shows its new code.
    apply: (model) => withNode(model, node.id, (current) => ({ ...current, source: next })),
  };
}
