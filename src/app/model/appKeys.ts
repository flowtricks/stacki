// The app's keyboard and menu handling, and the gestures it triggers:
// history, command and selection keys, reverting steps, reloading a changed
// page, copying the selection as a trail, layout and import gestures, and
// whether focus is in an editable field (App.tsx).

import type { Translator } from '../../lib/i18n/localeContext';
import { REJECTION_KEYS } from '../rejectionMessages';
import { canvasTextHasFocus } from '../../editor/canvasTextFocus';
import React from 'react';
import type { ScanComponent, ScanResult } from '../../../shared/properties/projectScan';
import { readPage } from '../../ipc/bridge';
import { type AppliedEdit, type PageOrigin } from '../../editor/pageEdits';
import type { RejectionReason } from '../../../shared/engine/intent';
import { templateCodeNames } from '../../editor/templateCodeRow';
import { assert } from '../../../shared/core/assert';
import { historyStepOfPress } from '../../../shared/properties/keyPress';
import { type InsertPlace, insertGesture } from '../../editor/editGestures';
import type { PageEditError, PageEdited } from '../../../shared/ipc/pageSave';
import { loopVarsAt, strippedBindings } from '../../editor/loopBindings';
import { cleanError } from '../../lib/cleanError';
import type { ToastOptions } from '../../ui/errorNotices';
import { TOAST_KEYS } from './toastKeys';
import { focusedMenuEditTarget } from '../../ui/menuEditTarget';
import { menuPasteClaimed } from '../../ui/menuPasteClaim';
import { DELETE_KEY_ELSEWHERE, lastPressElsewhere } from './deleteKeyZone';
// The tracker the handler reads, from this module so a caller and the handler share one instance.
export { lastPressElsewhere, trackDeleteKeyZone } from './deleteKeyZone';
import { inspectorTabOfKey } from '../inspectorTabKeys';
import { type AppHistory, type LeftTab, type NodeClipboard, type ProjectIdentity, type PseudoPick, type RightTab, type ToastKind } from '../appTypes';
import { toEditorPageState, carriedParse, type EditorPageState, type OpenFile, type PageStateSnapshot } from '../../editor/pageState';
import { type EditorModel, type EditorNode } from '../../editor/pageView';
import { copyEditorSelection, runNativeEdit, editProjectPage } from '../../ipc/appBridge';
import { revertedOrigin } from './nodeFactory';
import { toggleFollowMode } from '../../features/style/embed/contextFollow';
import { getHost } from '../../features/style/model/host';
import { structuralSelection } from './selectionStructure';
import { type PasteNeeds } from './pageGestures';
import { type AppShortcutRoute, appShortcutRoute } from '../../features/apps/appsRuntime';
import type { WrapperTag } from '../../editor/wrapRules';
import { wrapTagOfPress } from '../../editor/wrapShortcuts';
import { siblingStepOfPress, type SiblingStep } from '../../editor/siblingShortcuts';
export { layoutWrapperGesture, markdownLayoutGesture, withImportsGesture } from './pageModelGestures';

// The app's own keys, read through refs at keypress time: see the keydown effect in App.
export interface AppKeys {
  readonly historyRef: React.MutableRefObject<AppHistory>;
  readonly pageStateRef: React.MutableRefObject<PageStateSnapshot>;
  readonly selectedIdRef: React.MutableRefObject<string | undefined>;
  readonly pseudoPickRef: React.MutableRefObject<PseudoPick | undefined>;
  readonly openCodeWindowRef: React.MutableRefObject<(() => boolean) | undefined>;
  readonly nodeClipboardRef: React.MutableRefObject<NodeClipboard | undefined>;
  readonly cmsOpenRef: React.MutableRefObject<boolean>;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  readonly setInsertOpen: (open: boolean) => void;
  readonly setLeftTab: (tab: LeftTab) => void;
  readonly setCreateRequest: React.Dispatch<React.SetStateAction<number>>;
  readonly setRightTab: (tab: RightTab) => void;
  readonly setClassFocus: React.Dispatch<React.SetStateAction<number>>;
  readonly removeNode: (nodeId: string) => void;
  readonly copyNode: (nodeId: string) => void;
  readonly duplicateNode: (nodeId: string) => void;
  /** The element menu's Wrap in (useWrapNode), which checks the page, the role and the placement itself. */
  readonly wrapNode: (nodeId: string, tag: WrapperTag) => void;
  /** One place earlier or later among its siblings (useStepNode), which does nothing at either end. */
  readonly stepNode: (nodeId: string, step: SiblingStep) => void;
  readonly pasteNode: () => Promise<void>;
  readonly reportFailure: (error: unknown) => void;
}

export function handleAppKeyDown(event: KeyboardEvent, keys: AppKeys): void {
  if (handleHistoryKey(event, keys)) {
    return;
  }
  if (keys.cmsOpenRef.current) {
    return;
  }
  if (handleCommandKey(event, keys)) {
    return;
  }
  handleSelectionKey(event, keys);
}

// ⌘Z undoes, ⇧⌘Z / ⌘Y redoes. True when the key was one of those. The press is
// named by the rule app frames use too (shared/properties/keyPress.ts), so
// German Ctrl+Z, the key that types z, undoes here and in an app alike.
export function handleHistoryKey(event: KeyboardEvent, keys: AppKeys): boolean {
  const step = historyStepOfPress(event);
  // Handled before the CMS check below and without requiring an open page:
  // the stack also holds CSS, CMS and asset changes, which are undoable from
  // anywhere.
  if (step !== undefined) {
    // A field that answered the key itself (the token field, a code editor)
    // has undone its own typing; undoing a page step as well would take two.
    if (event.defaultPrevented) {
      return true;
    }
    // Typing is the field's to undo, the same rule the menu's Undo follows: a
    // value half-typed in a box is not a step on the page's stack, and taking
    // the key for the page threw the typing's undo away whenever the page had
    // anything to undo.
    if (inEditable()) {
      return true;
    }
    const history = keys.historyRef.current;
    const wantsRedo = step === 'redo';
    if (!(wantsRedo ? history.future : history.past).length) {
      return true;
    } // let the field's own undo have it
    event.preventDefault();
    // Undo and redo report their own failures.
    if (wantsRedo) {
      void keys.redo();
    } else {
      void keys.undo();
    }
    return true;
  }
  return false;
}

// The letters that open the insert palette with ⌘: F, E and K all do, so the
// palette answers whichever a person's other tools taught them.
export const INSERT_PALETTE_KEYS: ReadonlySet<string> = new Set(['f', 'e', 'k']);

// ⌘F / ⌘E / ⌘K, ⌘⇧A and ⌘Enter, which work from inside fields too. True when the key was one.
export function handleCommandKey(event: KeyboardEvent, keys: AppKeys): boolean {
  const mod = event.metaKey || event.ctrlKey;
  // ⌘F / ⌘E / ⌘K open the insert palette (works from anywhere except the
  // code editor, which keeps its own find).
  if (mod && INSERT_PALETTE_KEYS.has(event.key.toLowerCase())) {
    // A rich text field claims ⌘K (link) and ⌘E (code) for itself first.
    if (event.defaultPrevented) {
      return true;
    }
    if (!keys.pageStateRef.current.pageState?.editable) {
      return true;
    }
    const element = event.target;
    if (element instanceof HTMLElement && element.closest('.cm-editor')) {
      return true;
    }
    event.preventDefault();
    keys.setInsertOpen(true);
    return true;
  }

  // ⌘⇧A makes a component out of the selection: the Components panel opens
  // with the naming dialog up, the same thing its create button does.
  // Before the "am I typing" guard, so it works wherever focus happens to
  // be — it acts on the selected element, not on the field.
  if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
    if (!keys.pageStateRef.current.pageState?.editable) {
      return true;
    }
    if (structuralSelection(keys.selectedIdRef.current, keys.pseudoPickRef.current) === undefined) {
      return true;
    }
    const element = event.target;
    if (element instanceof HTMLElement && element.closest('.cm-editor')) {
      return true;
    }
    event.preventDefault();
    keys.setLeftTab('components');
    keys.setCreateRequest((count) => count + 1);
    return true;
  }

  // ⌘Enter goes straight to the selector field: Style tab, caret in its
  // "Add a selector" input. Before the "am I typing" guard below, so it also
  // works from another field in the panel.
  if (mod && !event.altKey && !event.shiftKey && event.key === 'Enter') {
    if (!keys.selectedIdRef.current) {
      return true;
    }
    const element = event.target;
    if (element instanceof HTMLElement && element.closest('.cm-editor')) {
      return true;
    }
    event.preventDefault();
    keys.setRightTab('style');
    keys.setClassFocus((count) => count + 1);
    return true;
  }
  return false;
}

// The keys that act on the selection, outside fields: Enter, S / D, Delete, ⌘C, ⌘D, ⌘V, ⌘⌥G / ⌘⌥A, ⌘[ / ⌘].
export function handleSelectionKey(event: KeyboardEvent, keys: AppKeys): void {
  const mod = event.metaKey || event.ctrlKey;
  const target = event.target;
  if (target instanceof HTMLElement && (target.closest('input, textarea, select, [contenteditable="true"]') || target.isContentEditable)) {
    return;
  }
  const state = keys.pageStateRef.current.pageState;
  if (!state?.editable) {
    return;
  }
  const selectionId = keys.selectedIdRef.current;

  // Enter opens the floating editor for a selection that has one
  // (frontmatter, <style>, <script>) — same as its "Edit code" button.
  // Not gated on hasNodeSel: frontmatter is exactly one of these.
  if (!mod && !event.altKey && !event.shiftKey && event.key === 'Enter') {
    // On a focused control Enter means "activate this", not "open the
    // selection" — leave those alone (including the Edit code button
    // itself, which would otherwise fire twice).
    if (target instanceof HTMLElement && target.closest('button, a, [role="button"]')) {
      return;
    }
    if (keys.openCodeWindowRef.current?.()) {
      event.preventDefault();
    }
    return;
  }

  // S / D swap the right panel (inspectorTabKeys.ts): plain keys, so they only fire
  // outside fields (the check above) and never collide with ⌘D (duplicate).
  const inspectorTab = inspectorTabOfKey(event);
  if (inspectorTab !== undefined) {
    event.preventDefault();
    keys.setRightTab(inspectorTab);
    return;
  }
  // 0 turns Follow canvas size on or off (the toggle on the style panel's breakpoint dropdown). A plain
  // key, so it only fires outside fields (the check above) and never collides with ⌘0 or a digit typed in one.
  if (!mod && !event.altKey && !event.shiftKey && event.key === '0') {
    if (toggleFollowMode(getHost().projectPath)) {
      event.preventDefault();
    }
    return;
  }
  // ⌘⌥G / ⌘⌥A wrap the selection in a div / an <a>, as the element menu's Wrap in does
  // (src/editor/wrapShortcuts.ts). Read by the press's name, not `key`: macOS Option types "©" and "å".
  const wrapTag = wrapTagOfPress(event);
  if (wrapTag !== undefined) {
    handleWrapKey(event, keys, wrapTag);
    return;
  }
  // ⌘[ / ⌘] move the selection one place earlier or later among its siblings (src/editor/siblingShortcuts.ts).
  const siblingStep = siblingStepOfPress(event);
  if (siblingStep !== undefined) {
    const movable = structuralSelection(selectionId, keys.pseudoPickRef.current);
    // A control that answered the key itself has used it, as for Delete.
    if (movable === undefined || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    keys.stepNode(movable, siblingStep);
    return;
  }
  if (!mod && (event.key === 'Delete' || event.key === 'Backspace')) {
    // A control that answered the key itself (a chip's remove, a color stop) has used it: deleting
    // the page's selection as well would be a second, unseen action. And a key pressed in a settings
    // view or a dialog is about that view, never the canvas selection behind it.
    if (event.defaultPrevented) {
      return;
    }
    if (target instanceof HTMLElement && target.closest(DELETE_KEY_ELSEWHERE)) {
      return;
    }
    // The focus fell to the body because the control pressed there removed itself (deleteKeyZone.ts).
    if (target === document.body && lastPressElsewhere()) {
      return;
    }
    const deletable = structuralSelection(selectionId, keys.pseudoPickRef.current);
    if (deletable === undefined) {
      return;
    }
    event.preventDefault();
    keys.removeNode(deletable);
  } else if (mod && event.key.toLowerCase() === 'c') {
    const copyable = structuralSelection(selectionId, keys.pseudoPickRef.current);
    if (copyable === undefined) {
      return;
    }
    // Let native copy win when actual text is selected.
    if (String(window.getSelection() || '')) {
      return;
    }
    event.preventDefault();
    keys.copyNode(copyable);
  } else if (mod && event.key.toLowerCase() === 'd') {
    const duplicable = structuralSelection(selectionId, keys.pseudoPickRef.current);
    if (duplicable === undefined) {
      return;
    }
    event.preventDefault();
    keys.duplicateNode(duplicable);
  } else if (mod && event.key.toLowerCase() === 'v') {
    // An open tool that reads the clipboard (the clip-path editor) takes ⌘V: the
    // key is left alone so the browser's paste reaches it (menuPasteClaim.ts).
    if (menuPasteClaimed()) {
      return;
    }
    if (!keys.nodeClipboardRef.current) {
      return;
    }
    event.preventDefault();
    void keys.pasteNode().catch(keys.reportFailure);
  }
}

// A wrap chord, outside fields on an editable page (handleSelectionKey checked both). It acts on the node
// the element menu would (structuralSelection: no ::before or ::after, frontmatter or loop code), and wrapNode
// then refuses what the menu shows disabled (the role, a placement the wrapper may not take).
function handleWrapKey(event: KeyboardEvent, keys: AppKeys, tag: WrapperTag): void {
  assert(event.altKey, 'handleWrapKey: a wrap chord holds Alt');
  // A control that answered the key itself has used it, as for Delete.
  if (event.defaultPrevented) {
    return;
  }
  const wrappable = structuralSelection(keys.selectedIdRef.current, keys.pseudoPickRef.current);
  if (wrappable === undefined) {
    return;
  }
  assert(wrappable.length > 0, 'handleWrapKey: a structural selection names a node');
  event.preventDefault();
  keys.wrapNode(wrappable, tag);
}

// Why an undo or redo step did not land, and how loudly to say it. A step
// that was declined (its element moved, the file changed outside Stacki, the
// actor was busy) broke nothing: the file is as it was and the step waits, so
// it is a warning. Only a write that failed, or may have, is an error.
export interface UndoRefusal {
  readonly message: string;
  readonly kind: Extract<ToastKind, 'warning' | 'error'>;
}

// The refusal for a revert main did not apply (revertedSteps).
export function undoRefusal(error: PageEditError, translate: Translator): UndoRefusal {
  const refusal: UndoRefusal =
    error.code === 'rejected'
      ? { message: translate(REJECTION_KEYS[error.reason]), kind: rejectionToastKind(error.reason) }
      : { message: error.message, kind: writeFailureToastKind(error.code) };
  assert(refusal.message.length > 0, 'An undo refusal says why');
  return refusal;
}

// A rejection refuses the step's content against the bytes on disk now; it
// writes nothing. Only an editor error is a fault worth the red notice.
function rejectionToastKind(reason: RejectionReason): UndoRefusal['kind'] {
  switch (reason) {
    case 'anchor-moved':
    case 'anchor-ambiguous':
    case 'region-externally-modified':
    case 'source-invalid':
    case 'resource-limit':
    case 'write-race':
    case 'merge-conflict':
      return 'warning';
    case 'would-break-page':
    case 'unsupported-operation':
    case 'write-failed':
    case 'invalid-placement':
      return 'error';
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

// A write failure: a race or a full queue means the write never started, so
// the step only waits; a missing file, a filesystem error or an unverified
// write is a genuine failure.
function writeFailureToastKind(code: Exclude<PageEditError['code'], 'rejected'>): UndoRefusal['kind'] {
  switch (code) {
    case 'write-race':
    case 'backpressured':
      return 'warning';
    case 'missing':
    case 'filesystem':
    case 'uncertain':
      return 'error';
    default: {
      const exhaustive: never = code;
      return exhaustive;
    }
  }
}

// Sends one undo step's inverses as reverts, newest first, each against the
// checksum it came back with; stops at the first refusal and says why.
export async function revertedSteps(
  path: string,
  applied: readonly AppliedEdit[],
  startOrigin: PageOrigin | undefined,
  translate: Translator,
): Promise<{
  readonly done: readonly AppliedEdit[];
  readonly written: PageEdited | undefined;
  readonly origin: PageOrigin | undefined;
  readonly refusal: UndoRefusal | undefined;
}> {
  const done: AppliedEdit[] = [];
  let origin = startOrigin;
  let written: PageEdited | undefined;
  for (const step of [...applied].reverse()) {
    const hunks = step.inverse;
    if (hunks.length === 0) {
      continue; // A write that changed nothing has nothing to revert.
    }
    const answer = await editProjectPage({
      pagePath: path,
      authoredChecksum: step.checksum,
      edit: { tag: 'revert', hunks },
    });
    if (!answer.ok) {
      return { done, written, origin, refusal: undoRefusal(answer.error, translate) };
    }
    done.push({ checksum: answer.value.checksum, inverse: answer.value.inverse });
    written = answer.value;
    origin = revertedOrigin(origin, answer.value);
  }
  return { done, written, origin, refusal: undefined };
}

// A clean open page whose file changed outside the app, read again and shown
// with its handles carried; a page with unsaved edits surfaces the conflict instead.
export async function reloadChangedPage(
  context: {
    readonly pageStateRef: React.MutableRefObject<PageStateSnapshot>;
    readonly surfaceOutsideEdit: (pagePath: string) => Promise<void>;
    readonly setPageState: (state: EditorPageState) => void;
    readonly dropPageHistory: () => void;
  },
  changed: { readonly path: string; readonly state: EditorPageState; readonly chunk: boolean },
  closed: () => boolean,
): Promise<void> {
  // Hot-reload only a clean page. Unsaved edits are never overwritten by
  // the disk, nor the disk by them: a dirty page surfaces a conflict, and
  // a saving or conflicted one already has main's verdict coming or shown.
  if (changed.state.save.tag !== 'clean') {
    void context.surfaceOutsideEdit(changed.path);
    return;
  }
  let parsed;
  try {
    parsed = await readPage(changed.path);
  } catch {
    return;
  }
  // Only the page itself changed and the read holds the bytes this clean
  // page already shows: the app's own write heard late (its actor was
  // dropped past LIMITS.documentActorsMax), or an outside save of the same
  // bytes. Nothing changed, so nothing reloads and Undo keeps its entries.
  if (!changed.chunk && parsed.checksum === changed.state.save.checksum) {
    return;
  }
  // The read may finish after another page opened or a fresh edit. Neither
  // may be overwritten by the disk read requested before it: only the same
  // page, still clean, takes it.
  const latest = context.pageStateRef.current;
  const shownPage = latest.pageState;
  if (closed() || latest.currentPage?.path !== changed.path || shownPage?.save.tag !== 'clean') {
    return;
  }
  // The nodes the outside edit left alone keep their handles — the
  // selection with them — by the byte diff (plan §4, src/editor/nodeHandles.ts).
  context.setPageState(toEditorPageState(carriedParse(shownPage, parsed)));
  // Undo steps keep their inverses: after an outside edit they map
  // through it or are refused — they never revert it (plan §11).
  context.dropPageHistory();
}

// ⇧⌘C — the selection's file:line trail, for pasting into an AI chat.
export async function copySelectionTrail(context: {
  readonly translate: Translator;
  readonly flushSave: () => Promise<void>;
  readonly showToast: (message: string, kind?: ToastKind) => void;
  readonly projectRef: React.MutableRefObject<ProjectIdentity | undefined>;
  readonly selectionKeysRef: React.MutableRefObject<readonly string[]>;
}): Promise<void> {
  // The lines are read off the file on disk, and typing is saved on a
  // 300 ms debounce — land the pending edit first or they're one edit old.
  try {
    await context.flushSave();
  } catch (error: unknown) {
    context.showToast(context.translate('shell.copy.failed', { message: cleanError(error) }), 'error');
    return;
  }
  const projectPath = context.projectRef.current?.path;
  if (!projectPath) {
    return;
  }
  const copied = await copyEditorSelection(projectPath, [...context.selectionKeysRef.current]);
  if (copied) {
    context.showToast(context.translate('shell.copy.done'));
  } else {
    context.showToast(context.translate('shell.copy.nothing'), 'error');
  }
}

// Saves what is pending before a navigation goes on. False when the save failed —
// said only while this navigation is still the latest — or a newer one took over.
export async function savedForNavigation(
  translate: Translator,
  flushSave: () => Promise<void>,
  latestRequest: () => boolean,
  showToast: (message: string, kind: ToastKind, options: ToastOptions) => void,
): Promise<boolean> {
  try {
    await flushSave();
  } catch (error: unknown) {
    if (latestRequest()) {
      showToast(translate('shell.save.failed', { message: cleanError(error) }), 'error', { key: TOAST_KEYS.pageSave });
    }
    return false;
  }
  return latestRequest();
}

// Whether a text field, a box or anything a caret is in has focus.
export function inEditable(): boolean {
  const active = document.activeElement;
  // Canvas text being edited is a field too: the menu's Copy, Cut and Paste go to it.
  if (canvasTextHasFocus()) {
    return true;
  }
  return active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
}

// The component file a caller already named: the instances popup names a component by
// where it lives, and two folders can hold the same basename.
export function componentAtPath(scan: ScanResult, name: string, filePath: string): { readonly name: string; readonly path: string } {
  return (
    scan.components.find((component) => component.path === filePath) || scan.layouts.find((layout) => layout.path === filePath) || { name, path: filePath }
  );
}

// The scanned component or layout with this name.
export function componentNamed(scan: ScanResult, name: string): ScanComponent | undefined {
  return scan.components.find((component) => component.name === name) || scan.layouts.find((layout) => layout.name === name);
}

// The drill-down stack with `entry` on top, unless the file is already open in it.
export function stackWith(entry: OpenFile): (stack: readonly OpenFile[]) => readonly OpenFile[] {
  return (stack) => (stack.some((open) => open.path === entry.path) ? stack : [...stack, entry]);
}

/**
 * How a component is opened. `drill`: from one of its instances (a double-click on the canvas, the navigator, the code
 * editor), so back steps out one level to the file that holds that instance. `jump`: from a list that names the file
 * (an audit finding, the Components panel, a usage list), which is a sibling move with no instance to step out of.
 */
export type ComponentNavigation = 'drill' | 'jump';

// The drill-down stack after a jump to `entry`. Why: every finding the Audits panel opened used to push another level,
// so after seven findings the back arrow took seven presses to reach the page. A jump keeps the page-level origin (the
// stack's root, recorded once) and replaces whatever components were open above it, so one back returns to that page.
// A file already in the stack is stepped back to rather than opened twice: re-clicking the open component changes
// nothing, and jumping to a component that is open lower down keeps the entry the user drilled into.
export function stackAfterJump(entry: OpenFile): (stack: readonly OpenFile[]) => readonly OpenFile[] {
  assert(entry.kind === 'component', 'A jump opens a component');
  return (stack) => {
    const index = stack.findIndex((open) => open.path === entry.path);
    if (index >= 0) {
      return stack.slice(0, index + 1);
    }
    const origin = stack[0];
    // A stack rooted in a component has no page to return to: the jump replaces it outright.
    const next = origin?.kind === 'page' ? [origin, entry] : [entry];
    assert(next.at(-1) === entry, 'A jump leaves the jumped-to component on top');
    return next;
  };
}

// A pasted node without the bindings of loops it no longer sits in: pasted outside
// the loop it was copied from, they would throw.
export function pastedInScope(
  model: EditorModel,
  clone: EditorNode,
  place: InsertPlace,
  vars: readonly string[],
): { readonly pasted: EditorNode; readonly removed: number; readonly lost: readonly string[] } {
  const landed = insertGesture(model, clone, place, { urgency: true }).apply(model);
  const inScope = loopVarsAt(landed.nodes, clone.id, templateCodeNames);
  const lost = vars.filter((variable) => !inScope.includes(variable));
  const { node: pasted, removed } = strippedBindings(clone, lost);
  return { pasted, removed, lost };
}

// What a paste brought across from the page it was copied from, if anything.
export function broughtMessage(needs: PasteNeeds, translate: Translator): string | undefined {
  const brought = [...needs.carriedImports.map((i) => i.name), ...needs.carried.statements.map((statement) => statement.name)];
  if (!brought.length) {
    return undefined;
  }
  return translate('shell.paste.brought', { names: brought.map((name) => `\`${name}\``).join(', ') });
}

// What the menu's Copy and Paste act on when no field has focus: see the menu effect in App.
export interface MenuEdits {
  readonly selectedIdRef: React.MutableRefObject<string | undefined>;
  readonly pseudoPickRef: React.MutableRefObject<PseudoPick | undefined>;
  readonly pageStateRef: React.MutableRefObject<PageStateSnapshot>;
  readonly cmsOpenRef: React.MutableRefObject<boolean>;
  readonly nodeClipboardRef: React.MutableRefObject<NodeClipboard | undefined>;
  readonly copyNode: (nodeId: string) => void;
  readonly pasteNode: () => Promise<void>;
  readonly reportFailure: (error: unknown) => void;
}

// Where the menu's Copy or Paste goes while an app's frame has focus. Why: the app
// is another document, so here the focused element is only its frame, and the
// editable check below says no even with the caret in the app's text field. The
// menu then pasted the copied element, or nothing, and ⌘V never reached the field.
// The app's SDK reports whether one of its fields has focus (appsRuntime.ts), the
// same report the menu's Undo reads; `native` hands the key to the focused frame,
// which pastes only what the person chose to paste, so no app reads the clipboard.
function appFrameEditRoute(shortcut: 'Mod+C' | 'Mod+V'): AppShortcutRoute {
  const route = appShortcutRoute(shortcut, document.activeElement ?? undefined);
  assert(route === 'stacki' || route === 'native' || route === 'app', 'appFrameEditRoute: a route is one of the three');
  return route;
}

// The menu's Copy: the field's own, selected text, or else the selected node.
export function menuCopy(menu: MenuEdits): void {
  const route = appFrameEditRoute('Mod+C');
  if (route === 'app') {
    return; // The app claims ⌘C and has heard it as `shortcut.press`.
  }
  if (route === 'native') {
    runNativeEdit('copy');
    return;
  }
  if (inEditable() || String(window.getSelection() || '')) {
    runNativeEdit('copy');
    return;
  }
  const panel = focusedMenuEditTarget(document.activeElement ?? undefined);
  if (panel !== undefined) {
    panel.copy();
    return;
  }
  const copyable = structuralSelection(menu.selectedIdRef.current, menu.pseudoPickRef.current);
  if (copyable === undefined) {
    return;
  }
  if (menu.pageStateRef.current.pageState?.editable && !menu.cmsOpenRef.current) {
    menu.copyNode(copyable);
  }
}

// The menu's Paste: into the focused field, or to an open tool that claims it,
// or else the copied node. A claiming tool gets the browser's own paste, which
// fires a `paste` event even with no field focused: ⌘V is this menu item, not
// the stock Paste role, so without it the event never fires at all.
export function menuPaste(menu: MenuEdits): void {
  const route = appFrameEditRoute('Mod+V');
  if (route === 'app') {
    return; // The app claims ⌘V and has heard it as `shortcut.press`.
  }
  if (route === 'native') {
    runNativeEdit('paste');
    return;
  }
  if (inEditable()) {
    runNativeEdit('paste');
    return;
  }
  const panel = focusedMenuEditTarget(document.activeElement ?? undefined);
  if (panel !== undefined) {
    panel.paste();
    return;
  }
  if (menuPasteClaimed()) {
    runNativeEdit('paste');
    return;
  }
  if (menu.nodeClipboardRef.current && menu.pageStateRef.current.pageState?.editable && !menu.cmsOpenRef.current) {
    void menu.pasteNode().catch(menu.reportFailure);
  }
}
