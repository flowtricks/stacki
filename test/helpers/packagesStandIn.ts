// Stand-ins for the Packages tests: a small npm site in a temporary folder and a stand-in `npm` program on PATH, so
// the real command runner (starter.ts) runs a real process without the network, the registry or a real package
// manager. Each stand-in is launched the way the platform finds a program (standInLaunchers): a script with a
// shebang on macOS and Linux, a `.cmd` beside a `.cjs` on Windows, where the runner starts `npm` through cmd.exe and
// cmd.exe looks only for PATHEXT names, so a bare `npm` file is never found and the real npm reached the registry. The stand-in npm records its arguments, adds, updates and removes packages from a fixed library (writing
// package.json, package-lock.json and node_modules the way npm does), reinstalls from the lockfile, runs a package's
// install script only when `--ignore-scripts` is absent, and can be told to fail, hang or fail to restore. A
// stand-in `astro` in node_modules/.bin builds or fails on cue (a broken tiny-lib, or `src/BROKEN_SITE` with the error). Nothing here touches a real project.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Package name → version → what the stand-in installs for it. */
export type StandInLibrary = Readonly<
  Record<
    string,
    Readonly<
      Record<
        string,
        { readonly files?: Readonly<Record<string, string>>; readonly postinstall?: string; readonly manifest?: Readonly<Record<string, unknown>> }
      >
    >
  >
>;

export interface StandInSite {
  readonly root: string;
  readonly bin: string;
  readonly log: string;
  /** Every argument list the stand-in npm was run with. */
  readonly calls: () => readonly (readonly string[])[];
}

const STAND_IN_NPM = (library: StandInLibrary, latest: Readonly<Record<string, string>>) => `const fs = require('fs');
const path = require('path');
const LIBRARY = ${JSON.stringify(library)};
const LATEST = ${JSON.stringify(latest)};
const args = process.argv.slice(2);
const cwd = process.cwd();
if (args[0] === '--version') { console.log('10.9.9'); process.exit(0); }
fs.appendFileSync(process.env.STANDIN_LOG, JSON.stringify(args) + '\\n');
const mode = process.env.STANDIN_MODE || 'ok';
const ignore = args.includes('--ignore-scripts');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const pkgPath = path.join(cwd, 'package.json');
const lockPath = path.join(cwd, 'package-lock.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
lock.packages = lock.packages || {};
const place = (name, version) => {
  const dir = path.join(cwd, 'node_modules', ...name.split('/'));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const entry = (LIBRARY[name] || {})[version] || {};
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version, ...(entry.manifest || {}) }));
  for (const [file, text] of Object.entries(entry.files || {})) { fs.writeFileSync(path.join(dir, file), text); }
  if (!ignore && entry.postinstall) { fs.writeFileSync(path.join(cwd, entry.postinstall), 'an install script ran'); }
};
const record = (name, version) => {
  lock.packages['node_modules/' + name] = { version, resolved: 'https://registry.npmjs.org/' + name + '/-/x-' + version + '.tgz' };
};
const save = () => {
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\\n');
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\\n');
};
const targets = args.slice(1).filter((arg) => !arg.startsWith('-'));
// As npm reads it: the flag, else its variable, else npm's own default. A prefix lost on the way (cmd.exe drops a
// \`^\` on the command line) is written as npm would write it, so a test sees the version it would really get.
const prefixFlag = args.find((arg) => arg.startsWith('--save-prefix='));
const prefix = prefixFlag !== undefined ? prefixFlag.slice('--save-prefix='.length) : (process.env.npm_config_save_prefix ?? '^');
if (mode === 'hang') { console.log('working…'); sleep(60000); }
if (args[0] === 'install' && targets.length > 0) {
  const section = args.includes('--save-dev') ? 'devDependencies' : 'dependencies';
  for (const target of targets) {
    const at = target.lastIndexOf('@');
    const name = at > 0 ? target.slice(0, at) : target;
    const version = at > 0 ? target.slice(at + 1) : LATEST[name];
    pkg[section] = { ...(pkg[section] || {}), [name]: args.includes('--save-exact') ? version : prefix + version };
    place(name, version);
    record(name, version);
  }
  save();
  if (mode === 'fail' || mode === 'fail-all') { console.error('npm ERR! code E404'); process.exit(1); }
  // A folder's mode stops new files on macOS and Linux; Windows ignores it, and only a read-only file refuses to be
  // replaced there. Both are set, so the folder cannot be written on either.
  if (mode === 'readonly') { fs.chmodSync(pkgPath, 0o444); fs.chmodSync(cwd, 0o555); console.error('npm ERR! code EACCES'); process.exit(1); }
  process.exit(0);
}
if (args[0] === 'uninstall') {
  for (const name of targets) {
    for (const section of ['dependencies', 'devDependencies']) { if (pkg[section]) { delete pkg[section][name]; } }
    delete lock.packages['node_modules/' + name];
    fs.rmSync(path.join(cwd, 'node_modules', ...name.split('/')), { recursive: true, force: true });
  }
  save();
  if (mode === 'fail') { process.exit(1); }
  process.exit(0);
}
if (args[0] === 'install') {
  if (mode === 'fail-all') { console.error('npm ERR! network'); process.exit(1); }
  // Back in line with the lockfile: the library's packages only, so linked real packages stay as they are.
  for (const name of Object.keys(LIBRARY)) {
    const entry = lock.packages['node_modules/' + name];
    if (entry) { place(name, entry.version); } else { fs.rmSync(path.join(cwd, 'node_modules', ...name.split('/')), { recursive: true, force: true }); }
  }
  process.exit(0);
}
console.error('stand-in npm: unknown command ' + args.join(' '));
process.exit(2);
`;

const STAND_IN_ASTRO = `const fs = require('fs');
const path = require('path');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
if (process.env.STANDIN_BUILD === 'hang') { sleep(60000); }
if (fs.existsSync(path.join(process.cwd(), 'node_modules', 'tiny-lib', 'BROKEN'))) { console.error('[vite] Build failed: tiny-lib'); process.exit(1); }
const broken = path.join(process.cwd(), 'src', 'BROKEN_SITE');
if (fs.existsSync(broken)) {
  const error = fs.readFileSync(broken, 'utf8');
  if (error === 'HANG') { sleep(60000); }
  console.error(error);
  process.exit(1);
}
const out = process.argv[process.argv.indexOf('--outDir') + 1];
fs.writeFileSync(path.join(out, 'index.html'), '<h1>ok</h1>');
console.log('Complete!');
`;

/** A file that makes a stand-in runnable; `executable` files get mode 0o755. */
export interface StandInLauncher {
  readonly file: string;
  readonly text: string;
  readonly executable: boolean;
}

/**
 * The files that make the script `name` runnable the way `platform` finds a program, run by `node`. On Windows that
 * is `name.cmd` (a PATHEXT name, which cmd.exe and the .bin lookups find) running `name.cjs` beside it, as npm's own
 * shims do; elsewhere one executable file with a shebang.
 */
export function standInLaunchers(name: string, script: string, platform: NodeJS.Platform, node: string): readonly StandInLauncher[] {
  if (platform === 'win32') {
    return [
      { file: `${name}.cjs`, text: script, executable: false },
      { file: `${name}.cmd`, text: `@"${node}" "%~dp0${name}.cjs" %*\r\n`, executable: false },
    ];
  }
  return [{ file: name, text: `#!${node}\n${script}`, executable: true }];
}

function writeLaunchers(folder: string, name: string, script: string): void {
  for (const launcher of standInLaunchers(name, script, process.platform, process.execPath)) {
    fs.writeFileSync(path.join(folder, launcher.file), launcher.text, launcher.executable ? { mode: 0o755 } : {});
  }
}

/** A temporary npm site with a lockfile, installed packages, and the stand-in npm first on PATH. */
export function standInSite(
  context: { readonly after: (run: () => void) => void },
  options: {
    readonly library: StandInLibrary;
    readonly latest?: Readonly<Record<string, string>>;
    readonly dependencies: Readonly<Record<string, string>>;
    readonly installed: Readonly<Record<string, string>>;
    readonly files?: Readonly<Record<string, string>>;
    /** A stand-in astro build in node_modules/.bin, or none (a real Astro is linked by the caller). */
    readonly astro: 'stand-in' | 'none';
  },
): StandInSite {
  // The native real path: the long name on Windows, where the plain one keeps an 8.3 short temp path that Vite names
  // differently in a real Astro build.
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-packages-')));
  const root = path.join(parent, 'site');
  const bin = path.join(parent, 'bin');
  const log = path.join(parent, 'npm.log');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(log, '');
  writeLaunchers(bin, 'npm', STAND_IN_NPM(options.library, options.latest ?? {}));
  const lockPackages: Record<string, unknown> = { '': { name: 'site', dependencies: options.dependencies } };
  for (const [name, version] of Object.entries(options.installed)) {
    lockPackages[`node_modules/${name}`] = { version, resolved: `https://registry.npmjs.org/${name}/-/x-${version}.tgz` };
    const folder = path.join(root, 'node_modules', ...name.split('/'));
    fs.mkdirSync(folder, { recursive: true });
    const entry = options.library[name]?.[version];
    fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version, ...(entry?.manifest ?? {}) }));
    for (const [file, text] of Object.entries(entry?.files ?? {})) {
      fs.writeFileSync(path.join(folder, file), text);
    }
  }
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'site', private: true, dependencies: options.dependencies }, null, 2)}\n`);
  fs.writeFileSync(path.join(root, 'package-lock.json'), `${JSON.stringify({ name: 'site', lockfileVersion: 3, packages: lockPackages }, null, 2)}\n`);
  if (options.astro === 'stand-in') {
    fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true });
    writeLaunchers(path.join(root, 'node_modules', '.bin'), 'astro', STAND_IN_ASTRO);
  }
  for (const [file, text] of Object.entries(options.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const previousPath = process.env['PATH'];
  process.env['PATH'] = `${bin}${path.delimiter}${previousPath ?? ''}`;
  process.env['STANDIN_LOG'] = log;
  // The real npm must never run here: in CI it reached the registry, and its "put back" install reified a site whose
  // node_modules links into studio/node_modules, which other suites build from at the same time. So the npm this
  // platform finds first must be the stand-in, checked before any test can start one.
  const found = programOnPath('npm', { platform: process.platform, environment: process.env, fileExists: isFile });
  assert.ok(found !== undefined, 'an npm is found on PATH');
  assert.equal(path.dirname(found), bin, `the npm found first is the stand-in, not ${found}`);
  context.after(() => {
    process.env['PATH'] = previousPath;
    delete process.env['STANDIN_MODE'];
    delete process.env['STANDIN_BUILD'];
    for (const [target, mode] of [
      [root, 0o755],
      [path.join(root, 'package.json'), 0o644],
    ] as const) {
      try {
        fs.chmodSync(target, mode);
      } catch {
        // Already writable, or gone.
      }
    }
    // Bounded retries: Windows reports EBUSY for a moment while an ended stand-in's handles close.
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return {
    root,
    bin,
    log,
    calls: () =>
      fs
        .readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line): readonly string[] => {
          const parsed: unknown = JSON.parse(line);
          return Array.isArray(parsed) ? parsed.map(String) : [];
        }),
  };
}

/** How programOnPath sees the machine; a parameter so the Windows lookup is tested on any host. */
export interface ProgramLookup {
  readonly platform: NodeJS.Platform;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly fileExists: (file: string) => boolean;
}

const PATH_ENTRIES_MAX = 4_096;

/**
 * The file a shell starts for `name`: the first PATH folder holding it, trying PATHEXT's extensions in order on
 * Windows (as cmd.exe does, which is how the runner starts a package manager there) and the bare name elsewhere.
 */
export function programOnPath(name: string, lookup: ProgramLookup): string | undefined {
  assert.ok(name.length > 0, 'programOnPath: a program has a name');
  assert.equal(path.basename(name), name, 'programOnPath: a bare program name, not a path');
  const api = lookup.platform === 'win32' ? path.win32 : path.posix;
  // Windows variables are case-insensitive (process.env answers any case); a plain record may spell it Path.
  const variable = (key: string): string => {
    const match = Object.keys(lookup.environment).find((candidate) => candidate.toUpperCase() === key);
    return match === undefined ? '' : (lookup.environment[match] ?? '');
  };
  const folders = variable('PATH')
    .split(api.delimiter)
    .filter((folder) => folder.length > 0);
  assert.ok(folders.length <= PATH_ENTRIES_MAX, 'programOnPath: PATH is bounded');
  const extensions =
    lookup.platform === 'win32'
      ? (variable('PATHEXT') || '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .filter((extension) => extension.length > 0)
          .map((extension) => extension.toLowerCase())
      : [''];
  for (const folder of folders) {
    for (const extension of extensions) {
      const candidate = api.join(folder, `${name}${extension}`);
      if (lookup.fileExists(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The whole project's files and their bytes, node_modules included, to compare before and after. */
export function snapshotFolder(root: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const pending = [root];
  for (let index = 0; index < pending.length && index < 10_000; index += 1) {
    const folder = pending[index];
    if (folder === undefined) {
      break;
    }
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (entry.isFile()) {
        found.set(path.relative(root, full), fs.readFileSync(full, 'utf8'));
      }
    }
  }
  return found;
}
