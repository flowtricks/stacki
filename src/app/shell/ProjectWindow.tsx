// The project window: what App renders once a project is open. It computes where the canvas is
// pointed and the binding picker's context from the app's state, then hands them to the editor shell.
//
// Why a module of its own: this is the editor's code, not the start screen's. `AppShell`, the
// binding picker's models (loops, props, collections) and the property settings dialog with its code
// highlighter and CodeMirror all load here, behind the start screen, so a cold start never parses
// them (src/app/shell/lazyShell.ts, docs/startup.md). `App.tsx` imports this file only through
// `loadShell()`.
import { routeToPath } from '../model/nodeFactory';
import { schemaFor } from '../model/pageGestures';
import { type ProjectIdentity } from '../appTypes';
import { templateEntryName } from '../../features/props/linkEntries';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ENGLISH_TRANSLATE } from '../../../shared/properties/i18n/englishTranslator';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import { collectionReader } from '../../editor/collectionReader';
import { canvasPageOf } from '../../editor/pageState';
import { readPropsDestructure } from '../../editor/loopProps';
import { loopSelectionOf, steppedLoopIndex } from '../../editor/loopSelection';
import { readRestBinding } from '../../editor/propDeclaration';
import { imagePropsOf, propKeysByLocal, type NewPropHost, type PropSettingsOffer } from '../../features/props/newPropModel';
import PropertySettingsDialog from '../../features/componentProperties/PropertySettingsDialog';
import { shownPickerCollections } from '../state/projectSources';
import type { AppView, ShellView } from '../App';
import { AppShell } from './AppShell';
import { RenderProbe } from '../../lib/renderTrace';
import { useDesktopDataHomes } from '../state/desktopDataHomes';

export type CanvasRoute = ReturnType<typeof canvasRouteOf>;
export type BindContext = ReturnType<typeof bindContextOf>;

/** The editor shell for the open project; `App` shows its skeleton until this module has loaded. */
export default function ProjectWindow({ app, project }: { readonly app: AppView; readonly project: ProjectIdentity }) {
  const route = canvasRouteOf(app);
  // The preview's callbacks read the canvas path when they run.
  const { livePathRef } = app;
  livePathRef.current = route.pageUrlPath;
  const dataHomes = useDesktopDataHomes(app);
  const translate = useTranslate();
  const shell: ShellView = { ...app, ...route, bindContext: bindContextOf(app, route, translate), project, dataHomes };
  return (
    <RenderProbe name="Editor">
      <AppShell app={shell} />
    </RenderProbe>
  );
}

// Where the canvas is pointed, and what the titlebar says about it.
function canvasRouteOf(app: AppView) {
  // The canvas always renders the page — editing a component just dims
  // everything outside the instance being worked on.
  const pageEntry = app.editStack[0] || app.currentPage;
  const patternRoute = pageEntry?.route;
  const component = app.currentPage?.kind === 'component' ? app.currentPage : undefined;
  // The defaults page lights its instance, and only that page: another page opened meanwhile is an ordinary one.
  const defaults = app.defaultsCanvas;
  const focusPath = defaults.isOpen && defaults.state.kind !== 'idle' ? defaults.state.session.targetPath : component?.focusPath;
  const focusOcc = component ? (component.focusOcc ?? 0) : 0;
  const openedOcc = component?.hostOcc;
  // The focus routes clicks either way; this says whether it also draws.
  const focusWhole = !!component?.focusWhole;
  // A dynamic page's route is a pattern, not a URL — /posts/[slug] is a 404.
  // Preview one of the entries it actually stands for; `dynamicEntry` is which.
  const dynamicEntry = app.dynamicPaths[app.dynamicIndex] || undefined;
  // Where a canvas link landed on this dynamic page, until its entries name it (canvasLandingFor).
  const linkedRoute = linkedRouteOf(app.linkedEntry, pageEntry?.path);
  // With no page selected and none to select — a project whose routes all come
  // from an integration, before one is picked — the dev server is still serving
  // a site. Show its root rather than an empty canvas: something running should
  // look like it is running.
  const rootFallback = !patternRoute && !app.scan.pages.length && app.devStatus === 'on' ? '/' : undefined;
  const pageRoute = linkedRoute ?? (dynamicEntry ? dynamicEntry.route : patternRoute || rootFallback);
  const pageUrlPath = pageRoute ? routeToPath(pageRoute, app.trailingSlash) : undefined;
  const liveUrl = app.devUrl && pageUrlPath ? app.devUrl + pageUrlPath : undefined;
  // The old version is served by its own dev server, on the same route the
  // editor is on, so switching in and out is a like-for-like comparison.
  const oldVersionUrl = app.previewInfo && pageUrlPath ? app.previewInfo.url + pageUrlPath : undefined;
  const openPath = app.currentPage?.path;
  const currentScanPage = openPath === undefined ? undefined : app.scan.pages.find((page) => page.path === openPath);
  const repository = app.gitInfo?.isRepo ? app.gitInfo : undefined;
  return {
    patternRoute,
    focusPath,
    focusOcc,
    openedOcc,
    focusWhole,
    dynamicEntry,
    pageUrlPath,
    liveUrl,
    oldVersionUrl,
    currentScanPage,
    repository,
  };
}

// What the binding picker shows: the names in scope, plus the DATA behind
// them wherever the app can see it. Two sources, and between them a designer
// gets real values rather than a list of identifiers:
//   the entry on the canvas — getStaticPaths' props ARE Astro.props for a
//     dynamic route, so `post.data.title` shows this post's actual title
//   this file's own `interface Props` — no values, but every prop still says
//     what it is, which is all a component outside a page can offer.
export function bindContextOf(app: AppView, route: CanvasRoute, translate: Translator = ENGLISH_TRANSLATE) {
  const { dynamicEntry, patternRoute } = route;
  const selection = loopSelectionOf({
    selectedId: app.selectedId,
    clicked: app.canvasCopy,
    loopIds: app.loopContext?.ancestorIds ?? [],
    pathFor: (id) => app.pathFor(id),
  });
  const paging = app.itemPaging.key === selection.key ? app.itemPaging.pages : {};
  const editedEntry = app.insertables.find((component) => {
    return component.path === app.currentPage?.path;
  });
  return (
    app.loopContext && {
      ...app.loopContext,
      // Which collection a value lists, however the page reshapes it, so a
      // builder export's loop item shows its fields (collectionReader.ts).
      collectionReader,
      // Which item of a loop's list the picker reads the item's values as. A loop
      // hands `service` one entry of `times`, and the picker showed the first one
      // forever — so the fields under it were one service's, and the others could
      // only be taken on trust. Keyed by the item's own name, so two loops on a
      // page are two places.
      //
      // Until the arrows are used, the loops follow the canvas selection: the
      // copy of the selected node the click named is the item it was made from
      // (editor/loopSelection.ts). Using the arrows is for this selection only.
      itemIndex: paging,
      selectedCopy: selection.copy,
      selectedItems: selection.items,
      onStepItem: (name: string, step: -1 | 1, count: number, index: number) =>
        app.setItemPaging((current) => ({
          key: selection.key,
          pages: { ...(current.key === selection.key ? current.pages : {}), [name]: steppedLoopIndex(index, step, count) },
        })),
      // A component's frontmatter is not the page's, so the page's entry is not
      // its data. What it does have is the instance it was opened from, whose
      // props are its Astro.props — the values it is rendering with right now.
      propsSample: app.currentPage?.kind === 'component' ? app.instanceProps : dynamicEntry?.props || undefined,
      // Edited from an instance: what it passes, so a prop it leaves out reads its default or "not set".
      ...(app.currentPage?.kind === 'component' && app.instancePassed !== undefined ? { propsInstance: { passed: app.instancePassed } } : {}),
      propsSchema: schemaFor(editedEntry),
      collectionSamples: app.collectionSamples,
      // The render's own values win: they are what the canvas is showing.
      valueSamples: {
        ...valueSamplesOf(app.valueSamples, app.currentPage?.path),
        ...valueSamplesOf(app.scopeSamples, app.currentPage?.path),
      },
      // What the file's imports hold, read from their modules: `APP_VERSION`
      // from src/consts.ts is a value to bind to, not a missing field.
      importedValues: app.importedValues,
      // The project's collections and data file exports the file does not read
      // yet, less what Settings → Folders leaves out of the picker: picking from
      // one writes its query or import, then binds (projectSources.ts).
      collections: shownPickerCollections(app.collections, app.projectSources.config),
      projectCollections: app.collections,
      projectSources: app.projectSources.nodes,
      projectModules: app.projectSources.imported,
      // Opening a collection in the picker asks for one entry of it; nothing is
      // fetched for collections nobody looks at.
      onNeedSample: app.requestCollectionSample,
      // Picking from a collection this page doesn't read yet writes the query
      // that fetches it, and answers with the name it ended up under.
      ensureQuery: app.ensureCollectionQuery,
      ensureImport: app.ensureDataImport,
      ensureEntry: app.ensureEntryQuery,
      entryNav: entryNavOf(app, dynamicEntry && templateEntryName(patternRoute ?? '', dynamicEntry, translate)),
      // Which file a binding is written into, and the page a component is shown
      // on: the picker heads each group of rows by where its data lives, so a
      // component's own props never read as the page's.
      origin: { file: app.currentPage?.path, page: canvasPageOf(app.editStack) },
      // In a component (or layout), the picker offers the component's own
      // props fitted to the field, and a new prop made for it.
      newProp: newPropHostOf(app, editedEntry),
    }
  );
}

function newPropHostOf(
  app: AppView,
  entry: { readonly name: string; readonly schema?: readonly { readonly name: string }[] | undefined } | undefined,
): NewPropHost | undefined {
  const page = app.currentPage;
  if (page?.kind !== 'component' || app.model === undefined) {
    return undefined;
  }
  const frontmatter = app.model.extraFrontmatter;
  const entries = readPropsDestructure(frontmatter)?.entries ?? [];
  const declared = (entry?.schema ?? []).map((prop) => prop.name);
  const keys = new Set([...entries.map((prop) => prop.key), ...declared]);
  const projectPath = app.project?.path;
  const restLocal = readRestBinding(frontmatter)?.local;
  return {
    componentName: page.path.split(/[\\/]/).pop() ?? page.path,
    propKeys: [...keys],
    restLocal,
    create: app.createBoundProp,
    releaseRest: app.releaseRestProp,
    imageProps: imagePropsOf(frontmatter),
    projectPath,
    fileDirectory: projectDirectoryOf(projectPath, page.path),
    propSettings: projectPath === undefined ? undefined : propSettingsOf(app, projectPath, page.path, propKeysByLocal(entries, declared, restLocal)),
  };
}

// A picker row's way to its prop's settings, saved as the Properties panel saves.
function propSettingsOf(app: AppView, projectPath: string, file: string, keys: ReadonlyMap<string, string>): PropSettingsOffer {
  const saver = {
    projectPath,
    file,
    flushSave: app.flushSave,
    changePhase: app.propertySave.changePhase,
    recordUndo: app.recordPropertyUndo,
    completeSave: app.completePropertySave,
    openFile: (rel: string) => void app.openProjectFile(rel),
  };
  return {
    keyOf: (path) => keys.get(path),
    render: (key, onClose) => <PropertySettingsDialog propertyKey={key} saver={saver} onClose={onClose} />,
  };
}

// The folder a file is in, relative to the project (`src/components`), or
// undefined for a file outside it.
function projectDirectoryOf(projectPath: string | undefined, filePath: string): string | undefined {
  if (projectPath === undefined) {
    return undefined;
  }
  const root = projectPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const file = filePath.replace(/\\/g, '/');
  // A path is the project's own when it is under its folder, or already relative to it.
  const absolute = file.startsWith('/') || /^[A-Za-z]:\//.test(file);
  if (absolute && !file.startsWith(`${root}/`)) {
    return undefined;
  }
  const relative = absolute ? file.slice(root.length + 1) : file;
  const slash = relative.lastIndexOf('/');
  return slash < 0 ? '' : relative.slice(0, slash);
}

// Stepping through a dynamic route's entries from inside the picker. It is the SAME
// index the canvas renders against, so moving it previews the page against other
// content and re-reads the sample values at once — which is the point: you are
// checking a layout against real data, not one post.
function entryNavOf(app: AppView, name: string | undefined) {
  const count = app.dynamicPaths.length;
  if (count <= 1) {
    return undefined;
  }
  return {
    index: app.dynamicIndex,
    count,
    label: name || '',
    onStep: (step: number) => {
      // A step is the person's: the entry a canvas link landed on stops standing in.
      app.setLinkedEntry(undefined);
      app.setDynamicIndex((i) => (i + step + count) % count);
    },
  };
}

// The open file's own value samples, by value name: the store keys them by
// file too, so two files' `pastors` never answer for each other.
function valueSamplesOf(samples: Readonly<Record<string, unknown>>, file: string | undefined): Record<string, unknown> {
  const prefix = `${file ?? ''}|`;
  return Object.fromEntries(
    Object.entries(samples)
      .filter(([key]) => file !== undefined && key.startsWith(prefix))
      .map(([key, value]) => [key.slice(prefix.length), value]),
  );
}

// The route a canvas link landed on, when it was on the page the canvas renders.
function linkedRouteOf(linked: AppView['linkedEntry'], pagePath: string | undefined): string | undefined {
  if (linked === undefined) {
    return undefined;
  }
  return linked.pagePath === pagePath ? linked.route : undefined;
}
