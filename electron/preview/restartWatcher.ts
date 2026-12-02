// Watches the files a running dev server never loads by itself (restartTriggers.ts) and tells the app
// (`dev:projectChange`, shared/ipc/devServerControl.ts). The app decides when to restart; this only reports.
//
// Two folder watchers, neither recursive: the project folder (its configs and lockfiles) and its node_modules
// (the install markers, and the entries an install adds or removes). A recursive watch of node_modules would be
// tens of thousands of entries for nothing: an install says it is done in the files named above.
//
// An event is checked against what the file held before (`FileStamp`), so a save of the same bytes, a touch or an
// event reported twice changes nothing. Events within `coalesceMs` are one report.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { assert } from '../../shared/core/assert';
import type { DevProjectChange, DevRestartTrigger } from '../../shared/ipc/devServerControl';
import { ASTRO_CONFIG_FILES } from './devServerChecks';
import { classifyPackagesEntry, classifyProjectEntry, RESTART_TRIGGER_LIMITS, sameStamp, type FileStamp } from './restartTriggers';

export const RESTART_WATCH_LIMITS = {
  /** Events this close together are one report. */
  coalesceMs: 150,
  /** Files whose contents are remembered: the configs, the lockfiles and the install markers, with room to spare. */
  stampsMax: 32,
} as const satisfies Record<string, number>;

const PROJECT_FILES: readonly string[] = [
  ...ASTRO_CONFIG_FILES,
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
  assert(stamps.size <= RESTART_WATCH_LIMITS.stampsMax, 'watchRestartTriggers: the remembered files are bounded');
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
    schedule();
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
    const trigger = classifyProjectEntry(filename);
    if (trigger !== undefined) {
      queued.set(path.join(projectPath, filename), trigger);
      schedule();
    }
  });
  armPackages();

  return {
    close: () => {
      closed = true;
      timers.disarm(timer);
      timer = undefined;
      projectWatcher?.close();
      packagesWatcher?.close();
      packagesWatcher = undefined;
      queued.clear();
    },
  };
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
