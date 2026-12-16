// One section that fails to render must not take the canvas page with it (shared/page/sectionFailure.ts).
//
// Astro has no error boundary: a component that throws while it renders rejects the render of everything above it,
// up to the page, and the dev server answers the whole page with its error screen. The canvas then had nothing to
// select, nothing to outline and no Navigator to follow, for a mistake inside one section.
//
// So in the dev preview (never in a build: this plugin is only in the preview's own config and Studio's dev server)
// every component call in a project .astro file goes through a guard. Astro's compiler writes each call as
// `$$renderComponent($$result, "Hero", Hero, props, slots)`, with `renderComponent as $$renderComponent` imported from
// Astro's runtime; the transform below renames that import (to a name of the same length, so no column of the
// compiled module moves and its source map stays true) and binds `$$renderComponent` to the guard around it.
//
// The guard renders the component into a buffer of its own. When it finishes, the buffer goes to the page as it was;
// when it throws (as it is created, as it first runs, or as it renders), the buffer is dropped and a placeholder that
// names the component, the error and the file goes in its place. The call's canvas markers are written by the caller
// around the call, so the placeholder sits between them where the component would have, and selecting it selects
// the component's instance. Only an error the component throws is caught here; the guard's own preconditions are
// assertions and crash as they always would.
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { sectionFailureHtml, sectionFailureMessage, type SectionFailure } from '../../shared/page/sectionFailure';

/** The global the compiled modules find the guard on: the dev server's process, where both the plugin and they run. */
export const SECTION_GUARD_GLOBAL = '__stackiSectionGuard';

// The compiled module's import of the render call, and the name it is moved to: as long as the original, so that
// every column after it on the line stays where it was.
const IMPORTED = 'renderComponent as $$renderComponent';
const RENAMED = 'renderComponent as $$avbRenderRawCmp';
const RAW_NAME = '$$avbRenderRawCmp';

/** The shape of the Vite plugin, structurally: the preview config is plain JavaScript and Studio has Vite's types. */
export interface SectionGuardPlugin {
  readonly name: 'avb-section-guard';
  readonly enforce: 'post';
  readonly apply: 'serve';
  readonly configResolved: (config: { readonly root: string }) => void;
  readonly transform: (code: string, id: string) => string | undefined;
}

/** The plugin both dev servers add: Desktop's generated preview config and Studio's integration. */
export function sectionGuardPlugin(): SectionGuardPlugin {
  let root: string | undefined;
  return {
    name: 'avb-section-guard',
    enforce: 'post',
    apply: 'serve',
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      if (root === undefined) {
        return undefined;
      }
      // A plain string: Vite's dev server reads a transform with no map as moving nothing, which is true here, since
      // the rename moves no column and the binding is a new last line.
      return guardCompiledComponent(code, id, root);
    },
  };
}

/** A compiled project .astro module with its component calls guarded, or undefined when it is not one. */
export function guardCompiledComponent(code: string, id: string, root: string): string | undefined {
  if (id.includes('?')) {
    return undefined; // A style or script block of the file, not its component.
  }
  if (!id.endsWith('.astro')) {
    return undefined;
  }
  const relative = projectRelative(root, id);
  if (relative === undefined) {
    return undefined; // A package's component is guarded where the project calls it.
  }
  if (relative.split('/').includes('node_modules')) {
    return undefined;
  }
  const at = code.indexOf(IMPORTED);
  if (at < 0) {
    return undefined; // It calls no component.
  }
  assert(RENAMED.length === IMPORTED.length, 'guardCompiledComponent: the renamed import is as long as the original');
  const renamed = code.slice(0, at) + RENAMED + code.slice(at + IMPORTED.length);
  const guard = `globalThis[${JSON.stringify(SECTION_GUARD_GLOBAL)}]`;
  const binding =
    `const $$renderComponent = typeof ${guard} === 'function' ? ${guard}(${RAW_NAME}, ` +
    `${JSON.stringify(root)}, ${JSON.stringify(relative)}) : ${RAW_NAME};`;
  return `${renamed}${renamed.endsWith('\n') ? '' : '\n'}${binding}\n`;
}

/** Puts the guard where the compiled modules find it. Called once as the dev server loads the marker module. */
export function installSectionGuard(): void {
  Reflect.set(globalThis, SECTION_GUARD_GLOBAL, guardRenderComponent);
}

type RenderComponent = (...args: unknown[]) => unknown;

interface Destination {
  readonly write: (chunk: unknown) => void;
}

/** The guard around one module's render call: `callerFile` is that module, project-relative. */
export function guardRenderComponent(render: RenderComponent, root: string, callerFile: string): RenderComponent {
  assert(typeof render === 'function', 'guardRenderComponent: the render call is a function');
  assert(callerFile.length > 0, 'guardRenderComponent: the calling file is named');
  return (...args: unknown[]): unknown => {
    const displayName = args[1];
    const component = args[2];
    // A Fragment draws only what its caller gave it, which is the caller's to answer for.
    if (displayName === 'Fragment') {
      return Reflect.apply(render, undefined, args);
    }
    const name = typeof displayName === 'string' && displayName !== '' ? displayName : 'Component';
    const failure = sectionFailureRecord(name, componentFile(component, root) ?? callerFile);
    let inner: unknown;
    try {
      inner = Reflect.apply(render, undefined, args);
    } catch (thrown: unknown) {
      failure.fail(thrown);
    }
    if (isPromiseLike(inner)) {
      // Taken over here, so a rejection is this section's failure and never an unhandled one.
      inner = Promise.resolve(inner).then(
        (resolved: unknown) => {
          guardInit(resolved, failure.fail);
          return resolved;
        },
        (thrown: unknown) => {
          failure.fail(thrown);
          return undefined;
        },
      );
    } else {
      guardInit(inner, failure.fail);
    }
    return { render: (destination: Destination) => renderGuarded(inner, destination, failure) };
  };
}

interface FailureRecord {
  readonly fail: (thrown: unknown) => void;
  readonly failure: () => SectionFailure | undefined;
}

// The first error a section throws is the one it is shown with; later ones follow from it.
function sectionFailureRecord(name: string, file: string): FailureRecord {
  let recorded: SectionFailure | undefined;
  return {
    fail: (thrown) => {
      if (recorded !== undefined) {
        return;
      }
      recorded = { name, file, message: sectionFailureMessage(thrown) };
      // The dev log keeps the whole error, stack and all, for whoever opens it.
      const detail = thrown instanceof Error && thrown.stack !== undefined ? thrown.stack : String(thrown);
      console.error(`[stacki] ${name} (${file}) could not render; the canvas shows a placeholder in its place.\n${detail}`);
    },
    failure: () => recorded,
  };
}

// Renders the section into its own buffer, then hands the buffer on, or the placeholder when it failed.
function renderGuarded(inner: unknown, destination: Destination, record: FailureRecord): unknown {
  const chunks: unknown[] = [];
  const buffer: Destination = { write: (chunk) => void chunks.push(chunk) };
  const flush = (): void => {
    const failure = record.failure();
    if (failure !== undefined) {
      destination.write(sectionFailureHtml(failure));
      return;
    }
    for (const chunk of chunks) {
      destination.write(chunk);
    }
  };
  const failed = (thrown: unknown): void => {
    record.fail(thrown);
    flush();
  };
  if (record.failure() !== undefined) {
    flush();
    return undefined;
  }
  let pending: unknown;
  try {
    pending = isPromiseLike(inner) ? Promise.resolve(inner).then((resolved: unknown) => renderInstance(resolved, buffer)) : renderInstance(inner, buffer);
  } catch (thrown: unknown) {
    failed(thrown);
    return undefined;
  }
  if (isPromiseLike(pending)) {
    return Promise.resolve(pending).then(flush, failed);
  }
  flush();
  return undefined;
}

function renderInstance(instance: unknown, destination: Destination): unknown {
  if (instance === undefined) {
    return undefined; // Its creation failed; the record says why.
  }
  const render: unknown = typeof instance === 'object' && instance !== null ? Reflect.get(instance, 'render') : undefined;
  assert(typeof render === 'function', 'renderInstance: Astro hands back something that renders');
  return Reflect.apply(render, instance, [destination]);
}

// Astro may run a component before it renders it (to collect what it puts in <head>), through the instance's
// `init`; a throw there is this section's too. Wrapped on the instance itself, so every caller gets the guarded one.
function guardInit(instance: unknown, fail: (thrown: unknown) => void): void {
  if (typeof instance !== 'object' || instance === null) {
    return;
  }
  const init: unknown = Reflect.get(instance, 'init');
  if (typeof init !== 'function') {
    return;
  }
  Reflect.set(instance, 'init', (...args: unknown[]): unknown => {
    try {
      const value: unknown = Reflect.apply(init, instance, args);
      if (isPromiseLike(value)) {
        return Promise.resolve(value).catch((thrown: unknown) => {
          fail(thrown);
          return '';
        });
      }
      return value;
    } catch (thrown: unknown) {
      fail(thrown);
      return '';
    }
  });
}

function componentFile(component: unknown, root: string): string | undefined {
  // An Astro component carries its own module's path; a framework component does not.
  const moduleId: unknown =
    (typeof component === 'function' || typeof component === 'object') && component !== null ? Reflect.get(component, 'moduleId') : undefined;
  return typeof moduleId === 'string' ? projectRelative(root, moduleId) : undefined;
}

function projectRelative(root: string, file: string): string | undefined {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (relative === '') {
    return undefined;
  }
  if (relative.startsWith('../')) {
    return undefined;
  }
  if (path.isAbsolute(relative)) {
    return undefined;
  }
  return relative;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'then') === 'function';
}
