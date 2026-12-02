// Stand-ins for the Packages tests: a small npm site in a temporary folder and a stand-in `npm` program on PATH, so
// the real command runner (starter.ts) runs a real process without the network, the registry or a real package
// manager. The stand-in npm records its arguments, adds, updates and removes packages from a fixed library (writing
// package.json, package-lock.json and node_modules the way npm does), reinstalls from the lockfile, runs a package's
// install script only when `--ignore-scripts` is absent, and can be told to fail, hang or fail to restore. A
// stand-in `astro` in node_modules/.bin builds or fails on cue. Nothing here touches a real project.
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

const STAND_IN_NPM = (library: StandInLibrary, latest: Readonly<Record<string, string>>) => `#!${process.execPath}
const fs = require('fs');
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
if (mode === 'hang') { console.log('working…'); sleep(60000); }
if (args[0] === 'install' && targets.length > 0) {
  const section = args.includes('--save-dev') ? 'devDependencies' : 'dependencies';
  for (const target of targets) {
    const at = target.lastIndexOf('@');
    const name = at > 0 ? target.slice(0, at) : target;
    const version = at > 0 ? target.slice(at + 1) : LATEST[name];
    pkg[section] = { ...(pkg[section] || {}), [name]: args.includes('--save-exact') ? version : '^' + version };
    place(name, version);
    record(name, version);
  }
  save();
  if (mode === 'fail' || mode === 'fail-all') { console.error('npm ERR! code E404'); process.exit(1); }
  if (mode === 'readonly') { fs.chmodSync(cwd, 0o555); console.error('npm ERR! code EACCES'); process.exit(1); }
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

const STAND_IN_ASTRO = `#!${process.execPath}
const fs = require('fs');
const path = require('path');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
if (process.env.STANDIN_BUILD === 'hang') { sleep(60000); }
if (fs.existsSync(path.join(process.cwd(), 'node_modules', 'tiny-lib', 'BROKEN'))) { console.error('[vite] Build failed: tiny-lib'); process.exit(1); }
const out = process.argv[process.argv.indexOf('--outDir') + 1];
fs.writeFileSync(path.join(out, 'index.html'), '<h1>ok</h1>');
console.log('Complete!');
`;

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
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-packages-')));
  const root = path.join(parent, 'site');
  const bin = path.join(parent, 'bin');
  const log = path.join(parent, 'npm.log');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(log, '');
  fs.writeFileSync(path.join(bin, 'npm'), STAND_IN_NPM(options.library, options.latest ?? {}), { mode: 0o755 });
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
    fs.writeFileSync(path.join(root, 'node_modules', '.bin', 'astro'), STAND_IN_ASTRO, { mode: 0o755 });
  }
  for (const [file, text] of Object.entries(options.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const previousPath = process.env['PATH'];
  process.env['PATH'] = `${bin}${path.delimiter}${previousPath ?? ''}`;
  process.env['STANDIN_LOG'] = log;
  context.after(() => {
    process.env['PATH'] = previousPath;
    delete process.env['STANDIN_MODE'];
    delete process.env['STANDIN_BUILD'];
    try {
      fs.chmodSync(root, 0o755);
    } catch {
      // Already writable, or gone.
    }
    fs.rmSync(parent, { recursive: true, force: true });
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
