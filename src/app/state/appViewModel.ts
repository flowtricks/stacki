import { mainDynamicBlocksBridge } from '../../features/dynamicBlocks/dynamicBlocksBridge';
import { copyValues, selectedCopy } from '../../features/dynamicBlocks/dynamicCopies';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { componentReference } from '../model/componentReference';
// What the shell is drawn from: the scope context, an instance's props, tag
// options, the code window, a symbol's file, the canvas gate, notices,
// breadcrumbs and marks, the selection's paths, the overlay, and composing
// the page operations (App.tsx).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { readPage, readSymbol, readText } from '../../ipc/bridge';
import { layoutOptionsOf, tagOptionsOf } from '../model/pageModelGestures';
import { useCurrentRole } from '../../lib/useCurrentRole';
import { ancestorChain, nodeAtPath } from '../../editor/editorTree';
import { resolveInstanceProps } from '../../editor/instanceProps';
import { cleanError } from '../../lib/cleanError';
import { findImportOf } from '../../editor/dataSuggest';
import type { DataContext } from '../../editor/dataScope';
import type { EditorNode } from '../../editor/pageView';
import { assert } from '../../../shared/core/assert';
import { templateCodeNamesIn } from '../../editor/templateCodeRow';
import type { TagOption } from '../../features/props/propNodeEditors';
// A file window opens in its file's own grammar, the Files editor's table: an `.astro` file is markup, so its
// `<style>` blocks get the CSS chips (codeChipTextOf). Every file but a stylesheet once opened as JavaScript.
import { editorLanguageFor } from '../../features/files/fileLanguage';
import { codeWindowFor, fileWindowIndentation, FRONTMATTER_SUBJECT, type CodeSubject, type CodeWindowState } from '../../features/code/codeWindowTarget';
import { toEditorPageState } from '../../editor/pageState';
import { readDynamicPaths, readProjectAsset } from '../../ipc/appBridge';
import { linkEntriesFromAnswer, type LinkEntryLoader } from '../../features/props/linkEntries';
import { useCoreState } from './appLifecycle';
import { useLifecycle } from './appNavigation';
import { useNavigation } from './appHistory';
import { useHistory } from './appNodeEdits';
import type { CodeReveal } from '../../lib/codeReveal';
import { useNodeEdits } from './appShortcuts';
import {
  useShortcuts,
  useLayoutChange,
  usePageCreation,
  usePageMoves,
  useRenamePageFolder,
  useSelectionModel,
  useCreateFrom,
  useSelectedSchema,
} from './appPageOps';
export { useCanvasGate, useCanvasNotices, useCrumbLabels, useCanvasMarks, useSelectionPaths, useOverlayInfo } from './appCanvasModel';

// The page’s layout, pages and folders, and the selection.
export function usePageOps(
  coreState: ReturnType<typeof useCoreState>,
  lifecycle: ReturnType<typeof useLifecycle>,
  navigation: ReturnType<typeof useNavigation>,
  history: ReturnType<typeof useHistory>,
  nodeEdits: ReturnType<typeof useNodeEdits>,
  shortcuts: ReturnType<typeof useShortcuts>,
) {
  const layoutChange = useLayoutChange(coreState, nodeEdits, history);
  const pageCreation = usePageCreation(coreState, lifecycle, navigation);
  const pageMoves = usePageMoves(coreState, lifecycle, navigation);
  const renamePageFolderScope = useRenamePageFolder(coreState, lifecycle, navigation);
  const selectionModel = useSelectionModel(shortcuts, coreState, history);
  const createFromScope = useCreateFrom(shortcuts, coreState, selectionModel, nodeEdits);
  const selectedSchemaScope = useSelectedSchema(selectionModel, layoutChange, shortcuts, coreState, createFromScope);
  return {
    ...layoutChange,
    ...pageCreation,
    ...pageMoves,
    ...renamePageFolderScope,
    ...selectionModel,
    ...createFromScope,
    ...selectedSchemaScope,
  };
}

/**
 * The scope at the selection: the file's frontmatter and imports, and the loops around the selected
 * node, outermost first, each by its head and by its node id (the canvas names a pass by its loop).
 */
export function loopScopeOf(
  model: { readonly extraFrontmatter?: string | undefined; readonly imports?: DataContext['imports'] | undefined },
  selectedAncestors: readonly EditorNode[],
) {
  const loops = selectedAncestors.slice(0, -1).filter((node) => node.kind === 'map');
  return {
    frontmatter: model.extraFrontmatter || '',
    imports: model.imports || [],
    ancestorHeads: loops.map((node) => String(node.head)),
    ancestorIds: loops.map((node) => node.id),
    // What the loops' callbacks and the functions around the selection declare, `const label = …`: in scope inside them.
    ancestorCode: templateCodeNamesIn(selectedAncestors.slice(0, -1).filter((node) => node.kind === 'map' || node.kind === 'function')),
  };
}

// Slots, loop scope, and the instance a component was opened from.
export function useScopeContext(
  shortcuts: ReturnType<typeof useShortcuts>,
  pageOps: ReturnType<typeof usePageOps>,
  coreState: ReturnType<typeof useCoreState>,
) {
  const { model } = shortcuts;
  const { currentLayoutName, selectedAncestors, selectedNode, tree } = pageOps;
  const { currentPage, editStack, insertables, scan, selectedId, project } = coreState;

  // Slots offered by the selected node's parent (the component or layout the
  // node is slotted into) — turns the `slot` attribute into a dropdown.
  let slotOptions: readonly string[] | undefined = undefined;
  if (model && selectedNode && selectedId !== 'layout') {
    const parent = selectedId ? tree.parent(selectedId) : undefined;
    if (parent) {
      if (parent.id === 'layout') {
        slotOptions = scan.layouts.find((layout) => layout.name === currentLayoutName)?.slots || undefined;
      } else if (parent.kind === 'component') {
        slotOptions = componentReference({
          name: parent.name,
          project: project?.path,
          file: currentPage?.path,
          imports: model.imports,
          components: insertables,
        })?.slots;
      }
    }
  }

  // In-scope data at the selection: the file's frontmatter declarations and
  // imports, plus the item/index variables of every enclosing loop. Feeds the
  // loop editor's source list and the content editor's expression chips.
  const loopContext = model && selectedNode ? loopScopeOf(model, selectedAncestors) : undefined;

  // What the instance being edited is given.
  //
  // A component opened from the canvas is being looked at in one place, with
  // one set of props — and the panel knew them only by name and type, so a
  // field showing `{heading}` could not say what heading was. The instance
  // says: it is in the file this one was opened from, at the focused path, and
  // the page's own scope is what its expressions come to.
  const [instanceProps, setInstanceProps] = useState<Readonly<Record<string, unknown>> | undefined>(undefined);
  // The props that instance passes, by name, resolved or not; undefined when no instance is known.
  const [instancePassed, setInstancePassed] = useState<readonly string[] | undefined>(undefined);
  const focusOf = currentPage?.kind === 'component' ? currentPage.focusPath : undefined;
  const hostFile = editStack.length > 1 ? editStack[0] : undefined;
  return { focusOf, hostFile, instancePassed, instanceProps, loopContext, setInstancePassed, setInstanceProps, slotOptions };
}

// What the instance being edited is given.
export function useInstanceProps(scopeContext: ReturnType<typeof useScopeContext>, coreState: ReturnType<typeof useCoreState>) {
  const { focusOf, hostFile, setInstancePassed, setInstanceProps } = scopeContext;
  const { collectionSamples, collections, scan } = coreState;
  const projectPath = coreState.project?.path;
  const focusOcc = coreState.currentPage?.kind === 'component' ? (coreState.currentPage.focusOcc ?? 0) : 0;

  useEffect(() => {
    if (!focusOf || !hostFile?.path) {
      setInstanceProps(undefined);
      setInstancePassed(undefined);
      return undefined;
    }
    let dropped = false;
    void (async () => {
      try {
        const disk = await readPage(hostFile.path);
        const read = toEditorPageState(disk);
        if (dropped || !read.editable) {
          return;
        }
        const hostModel = read.model;
        const trail = (String(focusOf).split('|').pop() ?? '').split('.').map(Number);
        const instance = nodeAtPath(hostModel.nodes, trail);
        if (!instance) {
          setInstanceProps(undefined);
          setInstancePassed(undefined);
          return;
        }
        // A loop item's `<Block>`: what it passes is the item's data, read by main (src/features/dynamicBlocks/).
        const dynamic = projectPath === undefined ? undefined : await dynamicInstanceValues(projectPath, hostFile.path, read.source, focusOf, focusOcc);
        if (dropped) {
          return;
        }
        if (dynamic !== undefined) {
          setInstancePassed(Object.keys(dynamic));
          setInstanceProps(dynamic);
          return;
        }
        // `class:list` reaches the component as its `class` prop.
        setInstancePassed([...new Set(Object.keys(instance.props ?? {}).map((name) => (name.startsWith('class:') ? 'class' : name)))]);
        // The scope at the instance: the file's frontmatter, and the loops
        // around it — `project` inside `projects.map(…)` is what its props are
        // written against.
        const chain = ancestorChain(hostModel.nodes, instance.id) || [];
        setInstanceProps(
          resolveInstanceProps(instance, {
            frontmatter: hostModel.extraFrontmatter || '',
            imports: hostModel.imports || [],
            ancestorHeads: chain
              .slice(0, -1)
              .filter((node) => node.kind === 'map')
              .map((node) => node.head),
            collectionSamples,
            collections,
          }),
        );
      } catch {
        if (!dropped) {
          setInstanceProps(undefined);
          setInstancePassed(undefined);
        }
      }
    })();
    return () => {
      dropped = true;
    };
  }, [focusOf, focusOcc, projectPath, hostFile?.path, collectionSamples, collections, scan, setInstanceProps, setInstancePassed]);
}

// The props a dynamic tag's copy passes, when the instance at `focus` is one main could read; undefined otherwise.
async function dynamicInstanceValues(
  projectPath: string,
  pagePath: string,
  source: string,
  focus: string,
  occurrence: number,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const reading = mainDynamicBlocksBridge.read({ projectPath, pagePath, source });
  const reply = reading === undefined ? undefined : await reading.catch(() => undefined);
  const tag = reply?.tags.find((candidate) => candidate.path === (focus.split('|').pop() ?? focus));
  const copy = tag === undefined ? undefined : selectedCopy(tag, occurrence);
  return copy?.copy.outcome.kind === 'component' ? copyValues(copy.copy) : undefined;
}

// Link targets and the Tag field’s options.
export function useTagOptions(coreState: ReturnType<typeof useCoreState>, pageOps: ReturnType<typeof usePageOps>, shortcuts: ReturnType<typeof useShortcuts>) {
  const translate = useTranslate();
  const { devStatus, devUrl, insertables, project, scan } = coreState;
  const { tree } = pageOps;
  const { model } = shortcuts;

  // Link settings (href fields): pages to link to and the ids on this page
  // that anchor links can target.
  // A template page's entries come from the same dev-server read the canvas's entry picker uses
  // (page:dynamicPaths). It only reads; with no dev server the template stays one row of its own.
  const loadEntries = useCallback<LinkEntryLoader>(
    async (route) => {
      const page = scan.pages.find((candidate) => candidate.route === route);
      if (project === undefined || page === undefined || devStatus !== 'on' || devUrl === undefined) {
        return { kind: 'unavailable' };
      }
      try {
        const answer = await readDynamicPaths(project.path, page.path, devUrl);
        return linkEntriesFromAnswer(route, answer, translate);
      } catch {
        // A page that cannot answer stays a template row, as the canvas previews it at its pattern.
        return { kind: 'unavailable' };
      }
    },
    [scan.pages, project, devStatus, devUrl, translate],
  );
  const linkContext = useMemo(
    () => ({
      pages: scan.pages,
      sectionIds: tree.sectionIds,
      loadEntries,
      projectPath: project?.path ?? '',
    }),
    [scan.pages, tree, project?.path, loadEntries],
  );

  // What the Tag field offers: every HTML tag, the project's components,
  // Astro's own, and anything this page's frontmatter already imports — which
  // is how `<AstroLogo />` from an imported .svg becomes reachable.
  // Each option carries what it is, so the list can wear the same icons the
  // insert palette does — a tag, a component, a layout, one of Astro's.
  // Both follow the role: what it hides from search is not suggested (componentAccess.ts).
  const role = useCurrentRole();
  const tagOptions = React.useMemo<readonly TagOption[]>(() => tagOptionsOf(insertables, model?.imports || [], role), [insertables, model, role]);
  const layoutOptions = React.useMemo<readonly TagOption[]>(() => layoutOptionsOf(scan.layouts, role), [scan.layouts, role]);
  return { linkContext, tagOptions, layoutOptions };
}

// The floating code window.
// A node's code window, when it has one: undefined for a node that is gone or is markup.
function codeWindowForNode(node: CodeSubject | undefined): CodeWindowState | undefined {
  return node === undefined ? undefined : codeWindowFor(node);
}

export function useCodeWindow(
  coreState: ReturnType<typeof useCoreState>,
  shortcuts: ReturnType<typeof useShortcuts>,
  pageOps: ReturnType<typeof usePageOps>,
  lifecycle: ReturnType<typeof useLifecycle>,
) {
  const { codeWin, fileText, openCodeWindowRef, projectRef, setCodeWin, setFileText } = coreState;
  const { model } = shortcuts;
  const { frontmatterCode, selectedNode, tree } = pageOps;
  const { showToast } = lifecycle;

  // Floating code window target value: page frontmatter, a raw node's inner
  // content, or a text file from public/ (loaded into fileText).
  const isFileWin = codeWin?.kind === 'file';
  const codeWinNode = codeWin && !isFileWin && codeWin.targetId && codeWin.targetId !== 'frontmatter' && model ? tree.node(codeWin.targetId) : undefined;
  const codeWinValue = !codeWin
    ? undefined
    : isFileWin
      ? fileText
      : codeWin.targetId === 'frontmatter'
        ? model
          ? frontmatterCode
          : undefined
        : codeWinNode?.kind === 'raw'
          ? codeWinNode.inner
          : undefined;

  // Returns whether the subject actually has a code editor, so the Enter
  // shortcut below knows whether it handled the key.
  const openCodeWindowFor = (subject: CodeSubject | undefined): boolean => {
    const codeWindow = subject === undefined ? undefined : codeWindowFor(subject);
    if (codeWindow === undefined) {
      return false;
    }
    setCodeWin(codeWindow);
    return true;
  };
  const openCodeWindow = (): boolean => openCodeWindowFor(selectedNode);
  // A navigator double-click names its row instead of reading `selectedNode`
  // (see `openCode` in StructureTree). An id the tree no longer holds, a row
  // removed between the click and the render, opens nothing.
  const openCodeWindowById = (id: string): void => {
    openCodeWindowFor(id === 'frontmatter' ? FRONTMATTER_SUBJECT : tree.node(id));
  };
  // Read by the keydown effect, which is set up long before this exists.
  openCodeWindowRef.current = openCodeWindow;
  // An audit's go-to for a place in a <style> or <script> block: the block's window, at `line` and `column` of the block's
  // own text (the place the window counts, not the .astro file's). The serial makes a second go-to to the line already
  // shown select it again. The Frontmatter panel's Variables rows and lint findings in the frontmatter go to `frontmatter`
  // the same way, through `lineLast` for a range over several lines.
  const openCodeWindowAt = (id: string, at: Pick<CodeReveal, 'line' | 'lineLast' | 'column'>): boolean => {
    const codeWindow = codeWindowForNode(id === FRONTMATTER_SUBJECT.id ? FRONTMATTER_SUBJECT : tree.node(id));
    if (codeWindow === undefined) {
      return false;
    }
    const { line, lineLast, column } = at;
    setCodeWin((current) => ({
      ...codeWindow,
      revealLine: line,
      ...(lineLast === undefined || lineLast <= line ? {} : { revealLineLast: lineLast }),
      ...(column === undefined ? {} : { revealColumn: column }),
      revealSerial: (current?.revealSerial ?? 0) + 1,
    }));
    return true;
  };

  // Opens a public/ text file in the floating editor.
  const openAssetFile = useCallback(
    async ({ rel, name }: { readonly rel: string; readonly name: string }) => {
      const projectPath = projectRef.current?.path;
      if (!projectPath) {
        return;
      }
      try {
        const text = await readProjectAsset(projectPath, rel);
        setFileText(text);
        setCodeWin({
          kind: 'file',
          rel,
          title: name,
          language: editorLanguageFor(name),
          ...fileWindowIndentation(rel),
        });
      } catch (error: unknown) {
        showToast(cleanError(error), 'error');
      }
    },
    [showToast, projectRef, setCodeWin, setFileText],
  );
  return { codeWinValue, isFileWin, openAssetFile, openCodeWindow, openCodeWindowAt, openCodeWindowById };
}

// Opening the file an imported symbol comes from.
export function useSymbolFile(coreState: ReturnType<typeof useCoreState>, pageOps: ReturnType<typeof usePageOps>, lifecycle: ReturnType<typeof useLifecycle>) {
  const translate = useTranslate();
  const { currentPage, editStackRef, projectRef, setCodeWin, setFileText } = coreState;
  const { frontmatterCode } = pageOps;
  const { showToast } = lifecycle;

  // Opens the file an imported symbol is defined in, on its declaration —
  // `{FOOTER_LINKS}` on the page, the array itself in src/consts.ts. Values
  // declared in this file's own frontmatter never come here: those are edited
  // in place, in the panel (see the props panel's source popup).
  const openSymbolFile = useCallback(
    async (name: string) => {
      const projectPath = projectRef.current?.path;
      if (!projectPath) {
        return false;
      }
      const imp = findImportOf(frontmatterCode, name);
      if (!imp) {
        return false;
      }
      const stack = editStackRef.current;
      const fromFile = stack[stack.length - 1]?.path || currentPage?.path;
      if (!fromFile) {
        return false;
      }
      try {
        const symbol = await readSymbol(projectPath, fromFile, imp.spec, name);
        if (!symbol?.ok) {
          showToast(
            symbol?.reason === 'too-large' ? translate('shell.symbol.tooLarge') : translate('shell.symbol.notFound', { name, spec: imp.spec }),
            'error',
          );
          return false;
        }
        setFileText(symbol.text);
        setCodeWin({
          kind: 'file',
          area: 'src',
          rel: symbol.rel,
          title: symbol.rel,
          language: editorLanguageFor(symbol.rel),
          ...fileWindowIndentation(symbol.rel),
          revealLine: symbol.line,
        });
        return true;
      } catch (error: unknown) {
        showToast(cleanError(error), 'error');
        return false;
      }
    },
    [frontmatterCode, currentPage, showToast, editStackRef, projectRef, setCodeWin, setFileText, translate],
  );
  // Opens one project file, named project-relative, in the code panel: Settings → Folders
  // opens astro.config and the content config this way.
  // With a place (an audit finding, a setting's lines, a package's import), the window opens centred on it, banded.
  const openProjectFile = useCallback(
    async (rel: string, at?: CodeReveal) => {
      const projectPath = projectRef.current?.path;
      if (!projectPath) {
        return;
      }
      try {
        setFileText(await readText(projectPath, rel));
        setCodeWin({
          kind: 'file',
          area: 'src',
          rel,
          title: rel,
          language: editorLanguageFor(rel),
          ...fileWindowIndentation(rel),
          ...(at === undefined ? {} : revealAt(at)),
        });
      } catch (error: unknown) {
        showToast(cleanError(error), 'error');
      }
    },
    [showToast, projectRef, setCodeWin, setFileText],
  );
  return { openSymbolFile, openProjectFile };
}

/**
 * The code window's go-to for a place: its line (through `lineLast` for a range), its column and the file's other
 * places, under a fresh serial, so a go-to into a file already open retargets it.
 */
function revealAt(at: CodeReveal): Pick<CodeWindowState, 'revealLine' | 'revealLineLast' | 'revealColumn' | 'revealSpots' | 'revealSerial'> {
  assert(Number.isSafeInteger(at.line), 'revealAt: a line is a whole number');
  assert(at.line >= 1, 'revealAt: a line is 1-based');
  assert(at.lineLast === undefined || at.lineLast >= at.line, 'revealAt: a range ends on or after its first line');
  const spots = at.spots ?? [];
  assert(
    spots.every((spot) => spot.line >= 1 && spot.column >= 1),
    'revealAt: every place is 1-based',
  );
  return {
    revealLine: at.line,
    ...(at.lineLast === undefined ? {} : { revealLineLast: at.lineLast }),
    ...(at.column === undefined ? {} : { revealColumn: at.column }),
    ...(spots.length > 1 ? { revealSpots: spots } : {}),
    revealSerial: Date.now(),
  };
}
