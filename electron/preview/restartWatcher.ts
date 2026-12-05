// Watches the files a running dev server never loads by itself (restartTriggers.ts) and tells the app
// (`dev:projectChange`, shared/ipc/devServerControl.ts). The app decides when to restart; this only reports.
//
// Two folder watchers, neither recursive: the project folder (its configs and lockfiles) and its node_modules
// (the install markers, and the entries an install adds or removes). A recursive watch of node_modules would be
// tens of thousands of entries for nothing: an install says it is done in the files named above.
//
// And one more per folder that holds a local file the Astro config loads (configImports.ts): a helper the config
// imports is part of the config, and Node keeps the old copy of it for as long as the server runs. Folders, not files:
// an editor that saves by writing a new file and renaming it over the old one ends a watch on the file itself. The
// list is read again whenever the config or one of its files changes, so a new import is followed from then on.
//
// An event is checked against what the file held before (`FileStamp`), so a save of the same bytes, a touch or an
// event reported twice changes nothing. Events within `coalesceMs` are one report.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { assert } from '../../shared/core/assert';
import type { DevProjectChange, DevRestartTrigger } from '../../shared/ipc/devServerControl';
import { ASTRO_CONFIG_WATCHED } from './restartTriggers';
import { astroConfigFile, configImportFiles } from './configImports';
import { classifyPackagesEntry, classifyProjectEntry, RESTART_TRIGGER_LIMITS, sameStamp, type FileStamp } from './restartTriggers';

export const RESTART_WATCH_LIMITS = {
  /** Events this close together are one report. */
  coalesceMs: 150,
} as const satisfies Record<string, number>;

const PROJECT_FILES: readonly string[] = [
  ...ASTRO_CONFIG_WATCHED,
  'tsconfig.json',
  'jsconfig.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];
const PACKAGE_MARKERS: readonly string[] = ['.package-lock.json', '.modules.yaml', '.yarn-state.yml', '.yarn-integrity'];
const PACKAGES_FOLDER = 'node_modules';

export type RestartWatchTimerHandle = ReturnType<typeof setTimeout> | number;

/** The coalescing timer: injected so a test decides when a burst ends instead of waiting it out. */
export interface RestartWatchTimers {
  readonly arm: (delayMs: number, callback: () => void) => RestartWatchTimerHandle;
  readonly disarm: (timer: RestartWatchTimerHandle | undefined) => void;
}

/** How a folder is watched, the entry named when the system names one: `fs.watch`, or a test's wrapper around it. */
export type RestartWatchFolder = (folder: string, listener: (name: string | undefined) => void) => fs.FSWatcher;

export interface RestartWatchDeps {
  readonly projectPath: string;
  readonly send: (channel: 'dev:projectChange', payload: DevProjectChange) => void;
  readonly watch?: RestartWatchFolder;
  readonly now?: () => number;
  readonly timers?: RestartWatchTimers;
}

const realTimers: RestartWatchTimers = {
  arm: (delayMs, callback) => globalThis.setTimeout(callback, delayMs),
  disarm: (timer) => {
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
    }
  },
};

export interface RestartWatch {
  readonly close: () => void;
}

/** A watched file: where it is, and the trigger a change to it is. */
interface WatchedFile {
  readonly file: string;
  readonly trigger: DevRestartTrigger;
}

export function watchRestartTriggers({ projectPath, send, watch = watchFolder, now = Date.now, timers = realTimers }: RestartWatchDeps): RestartWatch {
  assert(path.isAbsolute(projectPath), 'watchRestartTriggers: the project folder is absolute');
  const packagesFolder = path.join(projectPath, PACKAGES_FOLDER);
  const known = knownFiles(projectPath, packagesFolder);
  const stamps = new Map<string, FileStamp>();
  for (const { file } of known) {
    stamps.set(file, stampOf(file));
  }
  // The local files the config loads, by folder, and the watcher of each folder but the project's (watched already).
  let imports = importedFiles(projectPath);
  const importWatchers = new Map<string, fs.FSWatcher | undefined>();
  for (const file of filesOf(imports)) {
    stamps.set(file, stampOf(file));
  }
  // Each remembered file is a known one or an imported one: the memory grows with the config's own files only.
  assert(stamps.size <= known.length + filesOf(imports).length, 'watchRestartTriggers: a stamp per watched file');
  const queued = new Map<string, DevRestartTrigger>();
  let activity = false;
  let timer: RestartWatchTimerHandle | undefined;
  let closed = false;
  let packagesWatcher: fs.FSWatcher | undefined;
  // Which node_modules the packages watcher follows: an event for the folder name is a new one only when this changes.
  let packagesIdentity = folderIdentity(packagesFolder);

  const flush = (): void => {
    timer = undefined;
    if (closed) {
      return;
    }
    const triggers = new Set<DevRestartTrigger>();
    for (const [file, trigger] of queued) {
      const stamp = stampOf(file);
      if (!sameStamp(stamps.get(file), stamp)) {
        triggers.add(trigger);
      }
      stamps.set(file, stamp);
    }
    queued.clear();
    if (triggers.has('astro-config')) {
      refreshImports();
    }
    if (activity) {
      activity = false;
      send('dev:projectChange', { kind: 'activity' });
    }
    if (triggers.size > 0) {
      send('dev:projectChange', { kind: 'trigger', triggers: [...triggers].sort(), atMs: now() });
    }
  };
  const schedule = (): void => {
    if (timer === undefined) {
      timer = timers.arm(RESTART_WATCH_LIMITS.coalesceMs, flush);
    }
  };
  const queueAll = (): void => {
    for (const { file, trigger } of known) {
      queued.set(file, trigger);
    }
    for (const file of filesOf(imports)) {
      queued.set(file, 'astro-config');
    }
    schedule();
  };
  // An event in a folder that holds imported files: the file it names, or every one there when it names none.
  const queueImported = (folder: string, filename: string | undefined): boolean => {
    const names = imports.get(folder);
    if (names === undefined) {
      return false;
    }
    if (filename === undefined) {
      for (const name of names) {
        queued.set(path.join(folder, name), 'astro-config');
      }
      schedule();
      return true;
    }
    if (names.has(filename)) {
      queued.set(path.join(folder, filename), 'astro-config');
      schedule();
      return true;
    }
    return false;
  };
  // Follows the folders the imported files are in now: new ones are watched, ones left behind are let go.
  const armImports = (): void => {
    for (const [folder, watcher] of importWatchers) {
      if (!imports.has(folder)) {
        watcher?.close();
        importWatchers.delete(folder);
      }
    }
    for (const folder of imports.keys()) {
      if (folder === projectPath) {
        continue;
      }
      if (importWatchers.has(folder)) {
        continue;
      }
      importWatchers.set(
        folder,
        arm(watch, folder, (filename) => {
          if (!closed) {
            queueImported(folder, filename);
          }
        }),
      );
    }
  };
  // The config changed, so what it imports may have: read the list again. A file new to it is remembered as it is
  // now (the change that brought it in already restarts), and one it no longer loads is forgotten.
  const refreshImports = (): void => {
    const before = new Set(filesOf(imports));
    imports = importedFiles(projectPath);
    const after = new Set(filesOf(imports));
    for (const file of after) {
      if (!before.has(file)) {
        stamps.set(file, stampOf(file));
      }
    }
    const knownSet = new Set(known.map(({ file }) => file));
    for (const file of before) {
      if (!after.has(file) && !knownSet.has(file)) {
        stamps.delete(file);
      }
    }
    armImports();
  };

  const armPackages = (): void => {
    if (packagesWatcher !== undefined || closed) {
      return;
    }
    packagesWatcher = arm(watch, packagesFolder, (filename) => {
      if (closed) {
        return;
      }
      if (filename === undefined) {
        activity = true;
        queueAll();
        return;
      }
      // macOS names the watched folder itself in its first events; no package is called node_modules.
      if (filename === PACKAGES_FOLDER) {
        return;
      }
      const change = classifyPackagesEntry(filename);
      if (change === 'dependencies') {
        queued.set(path.join(packagesFolder, filename), 'dependencies');
        activity = true;
        schedule();
      } else if (change === 'activity') {
        activity = true;
        schedule();
      }
    });
  };

  const projectWatcher = arm(watch, projectPath, (filename) => {
    if (closed) {
      return;
    }
    if (filename === undefined || filename === PACKAGES_FOLDER) {
      // A first install makes the folder, and a clean reinstall replaces it: watch the one there now. An event for
      // the folder it already watches (the system replaying its creation, a time change) is nothing.
      const identity = folderIdentity(packagesFolder);
      if (identity !== packagesIdentity) {
        packagesIdentity = identity;
        packagesWatcher?.close();
        packagesWatcher = undefined;
        activity = true;
      }
      armPackages();
      queueAll();
      return;
    }
    if (queueImported(projectPath, filename)) {
      return;
    }
    const trigger = classifyProjectEntry(filename);
    if (trigger !== undefined) {
      queued.set(path.join(projectPath, filename), trigger);
      schedule();
    }
  });
  armPackages();
  armImports();

  return {
    close: () => {
      closed = true;
      timers.disarm(timer);
      timer = undefined;
      projectWatcher?.close();
      packagesWatcher?.close();
      packagesWatcher = undefined;
      for (const watcher of importWatchers.values()) {
        watcher?.close();
      }
      importWatchers.clear();
      queued.clear();
    },
  };
}

// The local files the project's Astro config loads, by folder: folder to the names in it. Empty without a config.
function importedFiles(projectPath: string): ReadonlyMap<string, ReadonlySet<string>> {
  const config = astroConfigFile(projectPath);
  const byFolder = new Map<string, Set<string>>();
  if (config === undefined) {
    return byFolder;
  }
  for (const file of configImportFiles(config)) {
    const folder = path.dirname(file);
    const names = byFolder.get(folder) ?? new Set<string>();
    names.add(path.basename(file));
    byFolder.set(folder, names);
  }
  return byFolder;
}

function filesOf(imports: ReadonlyMap<string, ReadonlySet<string>>): readonly string[] {
  const files: string[] = [];
  for (const [folder, names] of imports) {
    for (const name of names) {
      files.push(path.join(folder, name));
    }
  }
  return files;
}

// The folder's device and inode, or undefined when it is not there.
function folderIdentity(folder: string): string | undefined {
  try {
    const stats = fs.statSync(folder);
    return stats.isDirectory() ? `${stats.dev}:${stats.ino}` : undefined;
  } catch {
    return undefined;
  }
}

function knownFiles(projectPath: string, packagesFolder: string): readonly WatchedFile[] {
  const files: WatchedFile[] = [];
  for (const name of PROJECT_FILES) {
    const trigger = classifyProjectEntry(name);
    assert(trigger !== undefined, `knownFiles: ${name} is a trigger`);
    files.push({ file: path.join(projectPath, name), trigger });
  }
  for (const name of PACKAGE_MARKERS) {
    assert(classifyPackagesEntry(name) === 'dependencies', `knownFiles: ${name} marks an install`);
    files.push({ file: path.join(packagesFolder, name), trigger: 'dependencies' });
  }
  return files;
}

/** The real watch of one folder, not recursive: what the system names, as a string, or undefined. */
export function watchFolder(folder: string, listener: (name: string | undefined) => void): fs.FSWatcher {
  return fs.watch(folder, { recursive: false }, (_event, filename) => {
    listener(typeof filename === 'string' ? filename : undefined);
  });
}

// One folder's watcher, or undefined when it cannot be watched (missing, unreadable, out of handles): the app then
// misses those changes, and the person still has Restart preview. A watcher that fails later closes itself.
function arm(watch: RestartWatchFolder, directory: string, listener: (filename: string | undefined) => void): fs.FSWatcher | undefined {
  try {
    const watcher = watch(directory, listener);
    watcher.on('error', () => watcher.close());
    return watcher;
  } catch {
    return undefined;
  }
}

/** What `file` holds now: its digest, its size and time when too large to read, or that it is missing. */
export function stampOf(file: string): FileStamp {
  let stats: fs.Stats;
  try {
    stats = fs.statSync(file);
  } catch {
    return { kind: 'missing' };
  }
  if (!stats.isFile()) {
    return { kind: 'missing' };
  }
  if (stats.size > RESTART_TRIGGER_LIMITS.fileBytesMax) {
    return { kind: 'large', sizeBytes: stats.size, modifiedMs: stats.mtimeMs };
  }
  try {
    return { kind: 'content', digest: createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
  } catch {
    return { kind: 'missing' };
  }
}
