// The project's saved table views as the renderer sees them: one store per project, backed by
// `.stacki/cms-views.json` (shared/properties/cmsViews.ts says what the file holds), read and written through the
// metadata transport Desktop and Studio share.
//
// Why a store: every open table of the project reads the same file, and a view saved in one must show in the others
// in the same frame. Reads and writes run one after another; each write re-derives the file from the latest state it
// read, so two quick saves never lose one another. The transport refuses a write whose base is no longer on disk (a
// pull, another window): the store reads the file again and applies the same change once. A file that does not parse
// is never written over: the state is `blocked`, tables show their plain default view, and saving says why in a toast.
import { assert } from '../../../../../shared/core/assert';
import { err, ok, type AppError, type Result } from '../../../../../shared/core/result';
import { EMPTY_CMS_VIEWS, serializeCmsViews, type CmsViewsFile } from '../../../../../shared/properties/cmsViews';
import { parseCmsViewsSource } from '../../../../../shared/properties/cmsViewsParse';
import { readMetadata, writeMetadata } from '../../../../ipc/projectMetadataBridge';
import { onWindowReturn } from '../../../../lib/windowReturn';

export type ViewsState =
  /** Nothing read yet: tables show their default view until the file answers. */
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly file: CmsViewsFile; readonly source: string | undefined }
  /** The file could not be read or does not parse: never written over. */
  | { readonly kind: 'blocked'; readonly message: string };

export interface ViewsStorage {
  readonly read: () => Promise<{ readonly source?: string }>;
  readonly write: (write: { readonly source: string; readonly base?: string }) => Promise<{ readonly source?: string }>;
}

/** A change to the whole file, made from what is on disk now; an error value leaves the file as it is. */
export type ViewsChange = (file: CmsViewsFile) => Result<CmsViewsFile>;

/** Projects whose views are kept; the least recently used one nothing shows is dropped past this. */
const STORES_MAX = 8;
const LOADING: ViewsState = { kind: 'loading' };

export class CmsViewsStore {
  private current: ViewsState = LOADING;
  private readonly listeners = new Set<() => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private retainers = 0;
  private stopWatching: (() => void) | undefined;

  constructor(private readonly storage: ViewsStorage) {}

  getState = (): ViewsState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  isRetained(): boolean {
    return this.retainers > 0;
  }

  /** Reads the file and follows it while held: read again when the window returns. Call the answer to release. */
  retain(): () => void {
    this.retainers += 1;
    if (this.retainers === 1) {
      this.stopWatching = onWindowReturn(() => void this.load());
    }
    void this.load();
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.retainers -= 1;
      assert(this.retainers >= 0, 'CmsViewsStore: more releases than retains');
      if (this.retainers === 0) {
        this.stopWatching?.();
        this.stopWatching = undefined;
      }
    };
  }

  load(): Promise<void> {
    return this.enqueue(() => this.refresh()).then(() => undefined);
  }

  /** Applies `change` to the file on disk; an error value (never a throw) when it is blocked or the write fails. */
  update(change: ViewsChange): Promise<Result<void>> {
    return this.enqueue(async () => {
      const first = await this.attempt(change);
      if (first.ok || first.error.code !== 'cms-views-write') {
        return first;
      }
      // The file moved under us: apply the same change to what is there now, once.
      return this.attempt(change);
    });
  }

  private async attempt(change: ViewsChange): Promise<Result<void>> {
    const read = await this.refresh();
    if (!read.ok) {
      return read;
    }
    const next = change(read.value.file);
    if (!next.ok) {
      return next;
    }
    const text = serializeCmsViews(next.value);
    if (text === read.value.source) {
      return ok(undefined);
    }
    // Shown at once; the write confirms it, or the file's own state is put back.
    this.publish({ kind: 'ready', file: next.value, source: read.value.source });
    try {
      const saved = await this.storage.write({ source: text, ...(read.value.source === undefined ? {} : { base: read.value.source }) });
      assert(saved.source === text, 'CmsViewsStore.write: the file holds what was written');
      this.publish({ kind: 'ready', file: next.value, source: text });
      return ok(undefined);
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AssertionError') {
        throw error;
      }
      this.publish(read.value);
      return err({ code: 'cms-views-write', message: error instanceof Error ? error.message : String(error) });
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private publish(next: ViewsState): void {
    const before = this.current;
    if (before.kind === 'ready' && next.kind === 'ready' && before.source === next.source && before.file === next.file) {
      return;
    }
    if (before.kind === 'blocked' && next.kind === 'blocked' && before.message === next.message) {
      return;
    }
    this.current = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private async refresh(): Promise<Result<Extract<ViewsState, { kind: 'ready' }>, AppError>> {
    let source: string | undefined;
    try {
      source = (await this.storage.read()).source;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.publish({ kind: 'blocked', message });
      return err({ code: 'cms-views-unreadable', message });
    }
    const before = this.current;
    if (before.kind === 'ready' && before.source === source && source !== undefined) {
      // Unchanged on disk: the same value, so nothing that reads it draws again.
      return ok(before);
    }
    const parsed = parseCmsViewsSource(source);
    if (!parsed.ok) {
      this.publish({ kind: 'blocked', message: parsed.error.message });
      return parsed;
    }
    const ready = { kind: 'ready', file: parsed.value, source } as const;
    this.publish(ready);
    return ok(ready);
  }
}

const stores = new Map<string, CmsViewsStore>();

function projectStorage(projectPath: string): ViewsStorage {
  return {
    read: () => readMetadata(projectPath, 'cmsViews'),
    write: ({ source, base }) => writeMetadata(projectPath, { kind: 'cmsViews', source, ...(base === undefined ? {} : { base }) }),
  };
}

/** The project's store, made on first use. `storage` is for tests; the app uses the project file. */
export function cmsViewsStore(projectPath: string, storage?: ViewsStorage): CmsViewsStore {
  assert(projectPath.length > 0, 'cmsViewsStore: a project is open');
  const kept = stores.get(projectPath);
  if (kept !== undefined && storage === undefined) {
    stores.delete(projectPath);
    stores.set(projectPath, kept);
    return kept;
  }
  const made = new CmsViewsStore(storage ?? projectStorage(projectPath));
  stores.set(projectPath, made);
  for (const [key, store] of stores) {
    if (stores.size <= STORES_MAX) {
      break;
    }
    if (key !== projectPath && !store.isRetained()) {
      stores.delete(key);
    }
  }
  assert(stores.has(projectPath), 'cmsViewsStore: the store asked for is kept');
  return made;
}

export { EMPTY_CMS_VIEWS };
