import { createAstroFileMonitor } from './astroFileMonitor';
import fs from 'fs';
import path from 'path';
import { AUDIT_IGNORES_FILE } from '../../shared/properties/auditIgnores';
import { LINT_AUDIT_NAMES_FILE } from '../../shared/properties/lintAudits/lintAuditNames';
import { isLintConfigFile } from '../../shared/properties/lintAudits/lintConfigFiles';
import { PROJECT_FOLDER_ROOTS, PROJECT_FOLDERS_FILE } from '../../shared/properties/projectFolders';
import { watchAppFolders } from './appsWatcher';
import { pagesDirectoryOf } from '../lib/astroConfig';
import { errorCode } from './projectWalk';

interface WatchProjectDeps {
  readonly projectPath: string;
  readonly send: (channel: string, payload: unknown) => void;
  readonly isSelfWrite: (absolutePath: string) => boolean;
  /** An outside change to a source file: the document actors' hint (plan §7). */
  readonly noteExternalChange: (absolutePath: string) => void;
  readonly notePageMayHaveChanged: (changed: boolean) => void;
  readonly scheduleThumb: (projectPath: string, delayMs: number) => void;
  readonly mediaPattern: RegExp;
  readonly watch?: typeof fs.watch;
}

// Both directory watchers and every queued notification belong to one open
// project. Closing it cancels the whole group before another project can hear
// an event or a timer left over from the old one.
function watchProject({
  projectPath,
  send,
  isSelfWrite,
  noteExternalChange,
  notePageMayHaveChanged,
  scheduleThumb,
  mediaPattern,
  watch = fs.watch,
}: WatchProjectDeps): WatchedProject {
  const watchers: fs.FSWatcher[] = [];
  const degraded: UnwatchedFolder[] = [];
  // A folder that cannot be watched (missing, unreadable, or past the system's watcher limit) is
  // reported, not fatal: the project opens and only live reflection of outside edits is lost there.
  const watchFolder = (directory: string, options: fs.WatchOptions, listener: fs.WatchListener<string | Buffer>): fs.FSWatcher | undefined => {
    const armed = armWatcher(watch, directory, options, listener, (code) => degraded.push({ directory, code }));
    if (armed !== undefined) {
      watchers.push(armed);
    }
    return armed;
  };
  const notifier = createNotifier(send);
  // The folder Astro reads (`srcDir`), `src` unless astro.config says otherwise.
  const sourceDirectory = path.dirname(pagesDirectoryOf(projectPath));
  const astroFiles = createAstroFileMonitor(projectPath, (astroChanges) => send('fs:changed', { files: [], astroChanges }));
  let appFolders: { readonly close: () => void } | undefined;
  const close = (): void => {
    notifier.close();
    astroFiles.close();
    appFolders?.close();
    for (const watcher of watchers) {
      watcher.close();
    }
  };

  try {
    watchFolder(sourceDirectory, { recursive: true }, (event, filename) => {
      if (notifier.isClosed()) {
        return;
      }
      if (event === 'rename' || !filename || /\.astro$/i.test(filename.toString())) {
        astroFiles.request();
      }
      if (!filename) {
        // macOS can coalesce a directory change without naming the file.
        // Refresh every source-backed panel rather than losing the edit.
        notePageMayHaveChanged(true);
        notifier.debounce('fs:changed', 150);
        notifier.debounce('css:changed');
        notifier.debounce('cms:changed');
        notifier.debounce('assets:changed');
        return;
      }
      const name = filename.toString();
      const changed = path.join(sourceDirectory, name);
      const moved = event === 'rename';
      // Comparing self writes can read the file. Do it once per event, before
      // routing it to the panels interested in that kind of file.
      if (isSelfWrite(changed)) {
        // A save of the open page can change its `<style>` variables, and
        // nothing else tells the Variables panel.
        if (/\.astro$/i.test(name)) {
          notifier.styles({ contentOnly: true });
        }
        return;
      }
      noteExternalChange(changed);
      notePageMayHaveChanged(true);
      if (holdsContent(name)) {
        notifier.debounce('cms:changed');
      }
      const channel = sourceChangeChannel(name, mediaPattern, event);
      if (channel === 'fs:changed') {
        notifier.addFile(changed);
        scheduleThumb(projectPath, 60000);
        notifier.debounce(channel, 150);
        // `<style>` blocks declare variables, so a page is a stylesheet too.
        if (/\.astro$/i.test(name)) {
          notifier.styles({ contentOnly: true });
        } else if (moved && !isFile(changed) && !PAGE_FILE.test(name)) {
          // A folder made, renamed or removed is told by its own name alone, whatever files it holds.
          notifier.styles({ contentOnly: false });
          notifier.debounce('cms:changed');
          notifier.debounce('assets:changed');
        }
      } else if (channel === 'css:changed') {
        notifier.styles({ contentOnly: !moved });
      } else if (channel !== undefined) {
        notifier.debounce(channel);
      }
    });

    const topFolders = watchTopFolders({ projectPath, sourceDirectory, isSelfWrite, watchFolder }, notifier);
    watchFolderSettings({ projectPath, isSelfWrite, watchFolder }, notifier);
    // `.stacki/apps/`: the Installed list follows the folder (appsWatcher.ts).
    appFolders = watchAppFolders({ projectPath, send, watch });
    watchProjectRoot({ projectPath, isSelfWrite, watchFolder, topFolders }, notifier);
  } catch (error: unknown) {
    close();
    throw error;
  }
  // Catch files created while the operating system is still arming its watcher.
  astroFiles.request();
  return { close, degraded, created: (file) => announceCreated({ projectPath, sourceDirectory, mediaPattern }, notifier, file) };
}

/** A folder whose changes are not being followed, and the system error code that said why. */
export interface UnwatchedFolder {
  readonly directory: string;
  readonly code: string;
}

export interface WatchedProject {
  readonly close: () => void;
  readonly degraded: readonly UnwatchedFolder[];
  /**
   * Stacki itself made this file. The watcher takes the event that follows for the echo of a write, whose text every
   * panel already has; that a file now exists is news to every list of files, so the writer says it here.
   */
  readonly created: (file: string) => void;
}

// Starts one watcher. Creation can throw (ENOENT, EACCES, ENOSPC, EMFILE) and a running watcher
// emits `error` when its folder is removed or the system runs out of handles; an unhandled
// `error` event is an uncaught exception in the main process, so both end in `onFailure`.
function armWatcher(
  watch: typeof fs.watch,
  directory: string,
  options: fs.WatchOptions,
  listener: fs.WatchListener<string | Buffer>,
  onFailure: (code: string) => void,
): fs.FSWatcher | undefined {
  try {
    const watcher = watch(directory, options, listener);
    watcher.on('error', (error: unknown) => {
      onFailure(errorCode(error));
      watcher.close();
    });
    return watcher;
  } catch (error: unknown) {
    onFailure(errorCode(error));
    return undefined;
  }
}

// Files Astro reads collections' entries from, and the module that declares the collections: `src/content.config.*`, or
// `src/content/config.*` before Astro 6. `name` is relative to the source folder, by either system's separator.
const ENTRY_FILE = /\.(json|jsonc|json5|md|mdx|markdown|mdoc|ya?ml|toml|csv)$/i;
const CONTENT_CONFIG_FILE = /^content(?:\.|[\\/])config\.(ts|js|mjs|mts)$/;

// Whether a changed file can change what the CMS holds: which collections there are, their fields, or their entries. A
// Markdown file is a page as well, so this is asked beside the channel a file belongs to, not instead of it.
function holdsContent(name: string): boolean {
  return ENTRY_FILE.test(name) || CONTENT_CONFIG_FILE.test(name);
}

// The stylesheets the style panel lists (styleFiles.ts), and the files that are or may be pages.
const STYLESHEET_FILE = /\.(css|scss|sass|less)$/i;
const PAGE_FILE = /\.(astro|md|mdx|html)$/i;

// Whether `file` is there and is not a folder. One that is gone could have been either.
function isFile(file: string): boolean {
  const stats = fs.lstatSync(file, { throwIfNoEntry: false });
  return stats !== undefined && !stats.isDirectory();
}

type ChangeChannel = 'cms:changed' | 'assets:changed' | 'css:changed' | 'fs:changed';

// The panel a changed file under src/ concerns, or undefined when none does (the CMS has its own check, holdsContent).
function sourceChangeChannel(name: string, mediaPattern: RegExp, event: string): ChangeChannel | undefined {
  if (/\.json$/i.test(name)) {
    return undefined;
  }
  if (mediaPattern.test(name)) {
    return 'assets:changed';
  }
  if (STYLESHEET_FILE.test(name)) {
    return 'css:changed';
  }
  if (PAGE_FILE.test(name)) {
    return 'fs:changed';
  }
  // Directory creation/removal has no extension but still changes the Pages tree.
  return event === 'rename' ? 'fs:changed' : undefined;
}

interface Notifier {
  readonly debounce: (channel: ChangeChannel, delayMs?: number) => void;
  /**
   * `css:changed`. `contentOnly` says that no stylesheet was made, renamed or removed, so a list of them is still
   * right and need not be read again after each save; one change in the burst that may have moved a file wins.
   */
  readonly styles: (change: { readonly contentOnly: boolean }) => void;
  readonly addFile: (file: string) => void;
  readonly isClosed: () => boolean;
  readonly close: () => void;
}

// One timer per channel, so a burst of events sends each channel once. The
// changed page files ride along with `fs:changed` and are cleared as it goes.
function createNotifier(send: WatchProjectDeps['send']): Notifier {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const files = new Set<string>();
  let closed = false;
  let stylesheetsMoved = false;
  const debounce = (channel: ChangeChannel, delayMs = 200): void => {
    if (channel === 'css:changed') {
      stylesheetsMoved = true;
    }
    arm(channel, delayMs);
  };
  const styles = ({ contentOnly }: { readonly contentOnly: boolean }): void => {
    stylesheetsMoved ||= !contentOnly;
    arm('css:changed', 200);
  };
  const payloadOf = (channel: ChangeChannel): unknown => {
    if (channel === 'fs:changed') {
      const payload = { files: [...files] };
      files.clear();
      return payload;
    }
    if (channel === 'css:changed') {
      const payload = stylesheetsMoved ? {} : { contentOnly: true };
      stylesheetsMoved = false;
      return payload;
    }
    return {};
  };
  const arm = (channel: ChangeChannel, delayMs: number): void => {
    clearTimeout(timers.get(channel));
    timers.set(
      channel,
      setTimeout(() => {
        timers.delete(channel);
        if (closed) {
          return;
        }
        send(channel, payloadOf(channel));
      }, delayMs),
    );
  };
  const close = (): void => {
    closed = true;
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
    files.clear();
  };
  return { debounce, styles, addFile: (file) => files.add(file), isClosed: () => closed, close };
}

export { watchProject };

type FolderWatcher = (directory: string, options: fs.WatchOptions, listener: fs.WatchListener<string | Buffer>) => fs.FSWatcher | undefined;

type ProjectWatch = Pick<WatchProjectDeps, 'projectPath' | 'isSelfWrite'> & { readonly watchFolder: FolderWatcher };

const PUBLIC_FOLDER = 'public';

interface TopFolders {
  /** An entry directly in the project folder came, went or was replaced. */
  readonly rootEntryChanged: (name: string) => void;
}

// The folders beside the source folder that hold listed files: `public`, and the other roots a stylesheet is listed
// from. One that is made, or replaced by a checkout, while the project is open is followed from then on.
function watchTopFolders(
  { projectPath, sourceDirectory, isSelfWrite, watchFolder }: ProjectWatch & { readonly sourceDirectory: string },
  notifier: Notifier,
): TopFolders {
  const watched = new Map<string, { readonly inode: number; readonly watcher: fs.FSWatcher }>();
  const styleRoots = PROJECT_FOLDER_ROOTS.styles.filter((folder) => path.join(projectPath, folder) !== sourceDirectory);
  const folders: ReadonlySet<string> = new Set([PUBLIC_FOLDER, ...styleRoots]);
  const heard = (folder: string, event: string, name: string | undefined): void => {
    if (notifier.isClosed()) {
      return;
    }
    if (name?.startsWith('.') === true) {
      return;
    }
    if (name !== undefined && isSelfWrite(path.join(projectPath, folder, name))) {
      return;
    }
    if (folder === PUBLIC_FOLDER) {
      notifier.debounce('assets:changed');
    }
    if (name === undefined) {
      notifier.styles({ contentOnly: false });
    } else if (STYLESHEET_FILE.test(name)) {
      notifier.styles({ contentOnly: event !== 'rename' });
    } else if (event === 'rename' && !isFile(path.join(projectPath, folder, name))) {
      notifier.styles({ contentOnly: false });
    }
  };
  const follow = (folder: string): boolean => {
    const directory = path.join(projectPath, folder);
    const stats = fs.statSync(directory, { throwIfNoEntry: false });
    const inode = stats?.isDirectory() === true ? stats.ino : undefined;
    const known = watched.get(folder);
    if (known?.inode === inode) {
      return false;
    }
    known?.watcher.close();
    watched.delete(folder);
    if (inode !== undefined) {
      const watcher = watchFolder(directory, { recursive: true }, (event, filename) => heard(folder, event, filename?.toString()));
      if (watcher !== undefined) {
        watched.set(folder, { inode, watcher });
      }
    }
    return true;
  };
  for (const folder of folders) {
    follow(folder);
  }
  return {
    rootEntryChanged: (name) => {
      if (folders.has(name) && follow(name)) {
        heard(name, 'rename', undefined);
      }
    },
  };
}

// Tells the lists a file Stacki made belongs to (WatchedProject.created). `.astro` files are compared as a set of
// their own (astroFileMonitor.ts), whoever made them.
function announceCreated(
  { projectPath, sourceDirectory, mediaPattern }: Pick<WatchProjectDeps, 'projectPath' | 'mediaPattern'> & { readonly sourceDirectory: string },
  notifier: Notifier,
  file: string,
): void {
  if (notifier.isClosed()) {
    return;
  }
  // A writer names the file by the path the system gives it (documentDisk.ts `canonical`); the project may be open through
  // a link, a mapped drive or a short name. Only `native` answers in that same spelling: Node's own `realpathSync` follows
  // links but keeps `Z:\site` and `C:\Users\RUNNER~1`, so every new file seemed to lie outside the project and nobody was told.
  const root = fs.existsSync(projectPath) ? fs.realpathSync.native(projectPath) : projectPath;
  const relative = path.relative(root, file);
  const folder = relative.split(path.sep)[0] ?? '';
  if (folder === '..' || path.isAbsolute(relative)) {
    return;
  }
  if (STYLESHEET_FILE.test(relative)) {
    notifier.styles({ contentOnly: false });
  }
  if (folder === PUBLIC_FOLDER) {
    notifier.debounce('assets:changed');
    return;
  }
  const inSource = path.relative(sourceDirectory, path.join(projectPath, relative));
  if (inSource.startsWith('..')) {
    return;
  }
  if (holdsContent(inSource)) {
    notifier.debounce('cms:changed');
  }
  if (mediaPattern.test(inSource)) {
    notifier.debounce('assets:changed');
  } else if (/\.(md|mdx|html)$/i.test(inSource)) {
    notifier.debounce('fs:changed', 150);
  }
}

// `.stacki/folders.json` decides which folders the components, layouts, assets
// and style panels read, so any change to it, an outside edit or Git checkout
// included, refreshes all of them. Self writes are not skipped: the Folders tab
// saving is exactly the change the panels must show. A project without `.stacki`
// yet is watched from its first save, which announces itself
// (projectMetadataHandlers.ts) and the next watch:start arms this.
// `.stacki/audits.json` (which of Stacki's checks run) edited outside Stacki, by
// hand or by an agent, is announced by name, so the Audits panel reads it and
// audits again at once; Stacki's own saves already updated the panel. So is
// `.stacki/audit-names.json`, the person's names for the lint tools' audits.
function watchFolderSettings({ projectPath, isSelfWrite, watchFolder }: ProjectWatch, notifier: Notifier): void {
  const directory = path.join(projectPath, '.stacki');
  if (!fs.existsSync(directory)) {
    return;
  }
  const name = path.basename(PROJECT_FOLDERS_FILE);
  const audits = path.basename(AUDIT_IGNORES_FILE);
  const auditNames = path.basename(LINT_AUDIT_NAMES_FILE);
  watchFolder(directory, { recursive: false }, (_event, filename) => {
    if (notifier.isClosed()) {
      return;
    }
    if (filename && (String(filename) === audits || String(filename) === auditNames)) {
      const changed = path.join(directory, String(filename));
      if (!isSelfWrite(changed)) {
        notifier.addFile(changed);
        notifier.debounce('fs:changed', 150);
      }
      return;
    }
    if (filename && String(filename) !== name) {
      return;
    }
    notifier.debounce('fs:changed', 150);
    notifier.debounce('assets:changed');
    notifier.debounce('css:changed');
  });
}

// The project folder itself, not its folders: a stylesheet kept there, a top folder that comes or goes, and the lint
// tools' setup.
//
// The project's own lint tools read their setup from files at the project's root (each tool's config, Stacki's include,
// package.json: lintConfigFiles.ts). One edited outside Stacki, by hand or by an agent, is announced by name, so the
// Audits panel reads the tools' setup again without a restart. Of the other root files, none passes; Stacki's own writes already brought the panel their status.
function watchProjectRoot({ projectPath, isSelfWrite, watchFolder, topFolders }: ProjectWatch & { readonly topFolders: TopFolders }, notifier: Notifier): void {
  watchFolder(projectPath, { recursive: false }, (event, filename) => {
    if (notifier.isClosed() || !filename) {
      return;
    }
    const name = filename.toString();
    topFolders.rootEntryChanged(name);
    const changed = path.join(projectPath, name);
    if (STYLESHEET_FILE.test(name)) {
      if (!isSelfWrite(changed)) {
        notifier.styles({ contentOnly: event !== 'rename' });
      }
      return;
    }
    if (!isLintConfigFile(name)) {
      return;
    }
    if (isSelfWrite(changed)) {
      return;
    }
    notifier.addFile(changed);
    notifier.debounce('fs:changed', 150);
  });
}
