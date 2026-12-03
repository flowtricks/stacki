import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { spawn, type ChildProcess } from 'child_process';

import { assert } from '../../shared/core/assert';
import { toRecord, toArray } from '../../shared/core/record';
import { MAIN_LIMITS } from '../lib/mainLimits';
import { contentWorkerPath } from '../lib/runtimePaths';
import { installedAstroVersion } from './sources/astroInstalled';

// Reads a project's Astro content config — src/content.config.ts — and reports
// what collections it declares.
//
// The config is TypeScript, it imports a virtual module Astro provides
// (`astro:content`), it may import the project's own loaders through its path
// aliases, and its schemas are real zod objects rather than anything
// declarative. Parsing that as text would be guesswork; the only way to know
// what a schema says is to let zod tell us. So the config is bundled with
// esbuild — the project's own copy, with `astro:content` and `astro/loaders`
// pointed at the stubs in ./content — and run once in a child process, which
// prints a manifest and exits.
//
// A child process because this executes project code: a config that throws, or
// a loader factory that hangs, must not take the app with it.

const SENTINEL = '<<<stacki:content-config>>>';
const RUN_TIMEOUT = 20000;

// Astro's own search order (astro/dist/content/utils.js `searchConfig`): `.mjs` first. Only one file is read, so with
// two config files the one Astro reads is the one Stacki reads.
const CONFIG_FILES = ['src/content.config.mjs', 'src/content.config.js', 'src/content.config.mts', 'src/content.config.ts'];

// Where the config lived before Astro 5 (`searchLegacyConfig`). Astro 6 and later refuse it
// (LegacyContentConfigError), so Stacki reads it only when the installed Astro is older, or unknown.
const LEGACY_CONFIG_FILES = ['src/content/config.ts', 'src/content/config.js', 'src/content/config.mjs', 'src/content/config.mts'];
const LEGACY_CONFIG_MAJOR_MAX = 5;

/** Whether the project has a content config in any place Astro reads one from. */
export function hasContentConfig(projectPath: string): boolean {
  return configPathOf(projectPath) !== undefined;
}

function configPathOf(projectPath: string): { abs: string; rel: string } | undefined {
  const astro = installedAstroVersion(projectPath);
  const legacy = astro === undefined || astro.major <= LEGACY_CONFIG_MAJOR_MAX ? LEGACY_CONFIG_FILES : [];
  for (const rel of [...CONFIG_FILES, ...legacy]) {
    const abs = path.join(projectPath, rel);
    if (fs.existsSync(abs)) {
      return { abs, rel };
    }
  }
  return undefined;
}

// The bundler comes with the project's Vite, which comes with Astro, so any
// project that can build can do this. Resolving it from the project (rather
// than shipping our own) keeps us on the version the project already runs.
// Vite 7 and older (Astro 6 and older) bring esbuild; Vite 8 (Astro 7) brings
// rolldown instead and no esbuild at all, so a new Astro 7 project has only
// rolldown. Either one is enough. The build surface used here is the one every
// version of each that this app supports exposes.
type BuildFunction = (options: Record<string, unknown>) => Promise<unknown>;

/** The project's own bundler, by which tool it is. */
export type ProjectBundler = { readonly kind: 'esbuild'; readonly build: BuildFunction } | { readonly kind: 'rolldown'; readonly build: BuildFunction };

// Where each bundler sits in a project, in the order they are tried: esbuild
// first, because a project that has it has always been read with it.
const BUNDLER_SPECS = [
  { kind: 'esbuild', spec: 'esbuild' },
  { kind: 'esbuild', spec: 'vite/node_modules/esbuild' },
  { kind: 'rolldown', spec: 'rolldown' },
  { kind: 'rolldown', spec: 'vite/node_modules/rolldown' },
] as const;

function buildFunctionOf(input: unknown): BuildFunction | undefined {
  const candidate = toRecord(input);
  const build = candidate?.['build'];
  if (typeof build !== 'function') {
    return undefined;
  }
  // The module's own build, called with an options object; what it answers is narrowed by bundle().
  return (options) => Promise.resolve(build.call(candidate, options));
}

/** The project's bundler: its esbuild, else its rolldown; undefined when it has neither installed. */
export function bundlerOf(projectPath: string): ProjectBundler | undefined {
  assert(path.isAbsolute(projectPath), 'A bundler is resolved from a project by its full path');
  const projectRequire = createRequire(path.join(projectPath, 'package.json'));
  for (const { kind, spec } of BUNDLER_SPECS) {
    let mod: unknown;
    try {
      // Rolldown is an ES module; Node (22.12 and later, every Electron this app ships) requires one directly.
      mod = projectRequire(spec);
    } catch {
      continue;
    }
    const build = buildFunctionOf(mod);
    if (build !== undefined) {
      return { kind, build };
    }
  }
  return undefined;
}

// The generated bundle lives in the project so that `astro/zod` — left
// external, so the config and our stubs share one zod instance — resolves
// against the project's node_modules.
const workDirectoryOf = (projectPath: string): string => path.join(projectPath, 'node_modules', '.stacki');

// The stubs are copied into the project rather than bundled from where they
// sit, because in a packaged build they sit inside app.asar, which esbuild (a
// separate binary) cannot read.
function stageRunner(projectPath: string, configAbs: string): { directory: string; entry: string } {
  const directory = workDirectoryOf(projectPath);
  fs.mkdirSync(directory, { recursive: true });
  for (const name of ['stubAstroContent.mjs', 'stubAstroLoaders.mjs', 'schemaTools.mjs', 'introspect.mjs']) {
    fs.writeFileSync(path.join(directory, name), fs.readFileSync(contentWorkerPath(name), 'utf8'), 'utf8');
  }
  fs.writeFileSync(path.join(directory, ENV_STUB_FILE), ENV_STUB_TEXT, 'utf8');
  const entry = path.join(directory, 'read-config.entry.mjs');
  fs.writeFileSync(
    entry,
    [
      `import { describe, validate, parseFile } from ${JSON.stringify('./introspect.mjs')};`,
      `import * as config from ${JSON.stringify(configAbs)};`,
      `const S = ${JSON.stringify(SENTINEL)};`,
      // The config, or a loader it calls, may print. Every answer is prefixed,
      // so nothing the project says can be mistaken for one.
      'const send = (value) => process.stdout.write(S + JSON.stringify(value) + "\\n");',
      'send({ type: "manifest", value: describe(config) });',
      // The schemas stay loaded, and answer questions about entries until the
      // app has no more to ask. Re-reading the config for every keystroke would
      // cost a process spawn each time.
      'let buffer = "";',
      'process.stdin.on("data", (chunk) => {',
      '  buffer += chunk;',
      '  let at;',
      '  while ((at = buffer.indexOf("\\n")) >= 0) {',
      '    const line = buffer.slice(0, at); buffer = buffer.slice(at + 1);',
      '    if (!line.trim()) continue;',
      '    let request;',
      '    try { request = JSON.parse(line); } catch { continue; }',
      // A parse may be asynchronous (a parser can return a promise); a validation is not, and answers at once.
      '    const answer = request.op === "validate" ? () => validate(config, request) : request.op === "parse" ? () => parseFile(config, request) : () => ({ error: "unknown request" });',
      '    const id = request.id;',
      '    Promise.resolve().then(answer).then(',
      '      (value) => send({ type: "reply", id, value }),',
      '      (err) => send({ type: "reply", id, value: ' + '{ error: String(err && err.message || err) } }),',
      '    );',
      '  }',
      '});',
      'process.stdin.resume();',
      '',
    ].join('\n'),
    'utf8',
  );
  return { directory, entry };
}

// `astro:env/server` and `astro:env/client` as the config reader sees them. A config may import a variable by name
// (`import { SHOP_KEY } from 'astro:env/server'`); the reader never holds a secret, so every name reads as
// undefined. The stub is CommonJS on purpose: a named import from CommonJS is resolved at run time, so a name the
// stub does not list is undefined instead of a bundling error that would hide every collection (facts G7).
const ENV_STUB_FILE = 'stubAstroEnv.cjs';
const ENV_STUB_TEXT = 'module.exports = { getSecret: () => undefined };\n';

// `import.meta.env` at the top of a config: Astro fills it, the reader's Node child has none, and reading a key of
// undefined threw before any collection was described. The reader gets the build's public flags and no variables;
// a loader reads its secret inside load(), which the reader never runs (facts §2).
const IMPORT_META_ENV = JSON.stringify({ MODE: 'production', DEV: false, PROD: true, SSR: true, BASE_URL: '/' });

// A CommonJS dependency pulled in by a loader still calls require(), which an
// ESM bundle has no such thing as. Give it one, resolving from where the bundle
// sits — inside the project.
const REQUIRE_BANNER = ["import { createRequire as __stackiRequire } from 'node:module';", 'const require = __stackiRequire(import.meta.url);'].join('\n');

async function bundle(bundler: ProjectBundler, projectPath: string, directory: string, entry: string): Promise<{ outfile: string; inputs: string[] }> {
  const outfile = path.join(directory, 'read-config.mjs');
  const tsconfig = ['tsconfig.json', 'jsconfig.json'].map((fileName) => path.join(projectPath, fileName)).find((candidate) => fs.existsSync(candidate));
  const alias = {
    'astro:content': path.join(directory, 'stubAstroContent.mjs'),
    'astro/loaders': path.join(directory, 'stubAstroLoaders.mjs'),
    'astro:env/server': path.join(directory, ENV_STUB_FILE),
    'astro:env/client': path.join(directory, ENV_STUB_FILE),
  };
  switch (bundler.kind) {
    case 'esbuild':
      return bundleWithEsbuild(bundler.build, { projectPath, entry, outfile, tsconfig, alias });
    case 'rolldown':
      return bundleWithRolldown(bundler.build, { projectPath, entry, outfile, tsconfig, alias });
    default: {
      const exhaustive: never = bundler;
      return exhaustive;
    }
  }
}

interface BundleJob {
  readonly projectPath: string;
  readonly entry: string;
  readonly outfile: string;
  readonly tsconfig: string | undefined;
  readonly alias: Readonly<Record<string, string>>;
}

async function bundleWithEsbuild(build: BuildFunction, job: BundleJob): Promise<{ outfile: string; inputs: string[] }> {
  const { projectPath, entry, outfile, tsconfig, alias } = job;
  const result = toRecord(
    await build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      write: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      absWorkingDir: projectPath,
      // The project's aliases (`@/loaders/events.ts`) are how the config reaches
      // its own code.
      tsconfig,
      alias,
      define: { 'import.meta.env': IMPORT_META_ENV },
      // One zod, resolved from the project — the schemas the config builds have
      // to be the same objects our introspection walks.
      external: ['astro/zod', 'astro:*'],
      banner: { js: REQUIRE_BANNER },
      logLevel: 'silent',
      // Which files went in, so the answer can be cached until one of them
      // changes.
      metafile: true,
      sourcemap: false,
    }),
  );
  const inputs = Object.keys(toRecord(toRecord(result?.['metafile'])?.['inputs']) ?? {});
  assert(inputs.length <= MAIN_LIMITS.runnerInputsMax, 'A content config bundle has bounded inputs');
  return { outfile, inputs };
}

// The same bundle through rolldown, whose options differ in name only. An
// alias is resolved before the external check in esbuild but after it in
// rolldown, so the two stubbed `astro:` modules are kept out of the external
// test by hand.
async function bundleWithRolldown(build: BuildFunction, job: BundleJob): Promise<{ outfile: string; inputs: string[] }> {
  const { projectPath, entry, outfile, tsconfig, alias } = job;
  const external = (id: string): boolean => {
    if (id in alias) {
      return false;
    }
    return id === 'astro/zod' || id.startsWith('astro:');
  };
  const result = toRecord(
    await build({
      input: entry,
      cwd: projectPath,
      platform: 'node',
      ...(tsconfig === undefined ? {} : { tsconfig }),
      resolve: { alias },
      external,
      logLevel: 'silent',
      transform: { target: 'node20', define: { 'import.meta.env': IMPORT_META_ENV } },
      write: true,
      // One file, as esbuild writes: a dynamic import in the config is inlined, not split off.
      output: { file: outfile, format: 'esm', banner: REQUIRE_BANNER, sourcemap: false, codeSplitting: false },
    }),
  );
  const chunks = toArray(result?.['output']) ?? [];
  assert(chunks.length > 0, 'A rolldown build answers with the chunk it wrote');
  // Which files went in, so the answer can be cached until one of them changes.
  // Rolldown names its own runtime with a leading NUL; that is no file.
  const inputs = chunks
    .flatMap((chunk) => toArray(toRecord(chunk)?.['moduleIds']) ?? [])
    .filter((id): id is string => typeof id === 'string' && !id.startsWith('\0'))
    .map((id) => toPosix(path.relative(projectPath, id)));
  assert(inputs.length <= MAIN_LIMITS.runnerInputsMax, 'A content config bundle has bounded inputs');
  return { outfile, inputs };
}

const toPosix = (file: string): string => file.split(path.sep).join('/');

// `esbuild` and Node both decorate what they print; the first real lines are the
// part that names what went wrong.
function cleanError(text: unknown): string {
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^at\s/.test(line) && !/^node:internal/.test(line));
  return lines.slice(0, 3).join(' ').slice(0, 500);
}

const stampOf = (projectPath: string, inputs: readonly string[]): string =>
  inputs
    .map((rel) => {
      try {
        const stat = fs.statSync(path.resolve(projectPath, rel));
        return `${rel}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${rel}:gone`;
      }
    })
    .join('|');

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

const RELOADED = 'The content config was reloaded.';

// One live process per project, holding the config's schemas in memory.
//
// Reading the config is the expensive half — a bundle and a process start —
// and validating an entry against a schema is the cheap half, which is asked
// for on every edit. So the process that read the config stays around to answer
// those, and is replaced when the config it read changes.
//
// The service owns its mutable state — the process, its pending requests and its timers — and
// changes it only through these methods.
class ConfigService {
  readonly projectPath: string;
  readonly configAbs: string;
  stopped = false;
  inputs: readonly string[] = [];
  stamp = '';
  ready: Promise<ConfigService> | undefined = undefined;
  manifest: unknown = undefined;
  private child: ChildProcess | undefined = undefined;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private stderr = '';
  private stdoutBuffer = '';
  private idle: NodeJS.Timeout | undefined = undefined;
  private timer: NodeJS.Timeout | undefined = undefined;
  private resolveManifest: ((value: unknown) => void) | undefined = undefined;
  private rejectManifest: ((error: unknown) => void) | undefined = undefined;

  constructor(projectPath: string, configAbs: string) {
    this.projectPath = projectPath;
    this.configAbs = configAbs;
  }

  stop(error: Error): void {
    if (this.stopped) {
      return;
    }
    // An old child's exit can arrive after its replacement starts. It must only
    // clean up its own requests and process, never the replacement's registry.
    if (services.get(this.projectPath) === this) {
      services.delete(this.projectPath);
    }
    this.stopped = true;
    clearTimeout(this.idle);
    clearTimeout(this.timer);
    this.rejectManifest?.(error);
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    try {
      this.child?.kill();
    } catch {
      /* already gone */
    }
  }

  touch(): void {
    if (this.stopped) {
      return;
    }
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(new Error(RELOADED)), IDLE_TIMEOUT);
    this.idle.unref?.();
  }

  async start(): Promise<ConfigService> {
    try {
      const outfile = await this.bundleRunner();
      const manifest = this.spawnRunner(outfile);
      this.manifest = await manifest;
      if (this.stopped) {
        throw new Error(RELOADED);
      }
      this.touch();
      return this;
    } catch (error: unknown) {
      this.stop(error instanceof Error ? error : new Error(String(error)));
      throw error;
    } finally {
      clearTimeout(this.timer);
    }
  }

  nextRequestId(): number {
    const id = this.nextId;
    this.nextId += 1;
    return id;
  }

  // One validation round trip. The caller serializes the message first: unsupported data must
  // not leave a request waiting for a reply to a message that was never written.
  request(message: string, id: number): Promise<Record<string, unknown>> {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const finish = <T>(value: T, callback: (value: T) => void): void => {
        clearTimeout(timer);
        this.pending.delete(id);
        callback(value);
      };
      const timer = setTimeout(() => finish(new Error('Checking the entry timed out.'), reject), RUN_TIMEOUT);
      timer.unref?.();
      this.pending.set(id, {
        // The child's reply is an object or nothing; the boundary narrows it.
        resolve: (value) => finish(toRecord(value) ?? {}, resolve),
        reject: (error) => finish(error instanceof Error ? error : new Error(String(error)), reject),
      });
      try {
        this.child?.stdin?.write(message, (error) => {
          if (error) {
            this.pending.get(id)?.reject(error);
          }
        });
      } catch (error: unknown) {
        this.pending.get(id)?.reject(error);
      }
    });
  }

  // The runner bundled from the config and its inputs, or a throw that says why it cannot be.
  private async bundleRunner(): Promise<string> {
    const { projectPath, configAbs } = this;
    if (this.stopped) {
      throw new Error(RELOADED);
    }
    const bundler = bundlerOf(projectPath);
    if (bundler === undefined) {
      throw new Error('Reading the content config needs the project dependencies installed.');
    }
    const { directory, entry } = stageRunner(projectPath, configAbs);
    const { outfile, inputs } = await bundle(bundler, projectPath, directory, entry);
    // Closing a project while esbuild is running must not leave a new child
    // behind once the asynchronous build eventually finishes.
    if (this.stopped) {
      throw new Error(RELOADED);
    }
    this.inputs = inputs;
    this.stamp = stampOf(projectPath, inputs);
    return outfile;
  }

  // Starts the runner and answers with the manifest it prints first.
  private spawnRunner(outfile: string): Promise<unknown> {
    const child = spawn(process.execPath, [outfile], {
      cwd: this.projectPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      // The pipe tuple is what selects the overload with non-null streams.
      stdio: ['pipe', 'pipe', 'pipe'] as const,
    });
    this.child = child;
    trackRunner(child);
    const manifest = new Promise<unknown>((resolve, reject) => {
      this.resolveManifest = resolve;
      this.rejectManifest = reject;
    });
    const fail = (error: Error): void => this.stop(error);
    child.stdout.on('data', (chunk) => this.readStdout(chunk));
    child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk).slice(-MAIN_LIMITS.runnerStderrCharsMax);
    });
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.on('exit', () => fail(new Error(cleanError(this.stderr) || 'The content config could not be read.')));
    this.timer = setTimeout(() => fail(new Error('Reading the content config timed out.')), RUN_TIMEOUT);
    this.timer.unref?.();
    return manifest;
  }

  private readStdout(chunk: unknown): void {
    this.stdoutBuffer += String(chunk);
    let at;
    while ((at = this.stdoutBuffer.indexOf('\n')) >= 0) {
      const line = this.stdoutBuffer.slice(0, at);
      this.stdoutBuffer = this.stdoutBuffer.slice(at + 1);
      const start = line.indexOf(SENTINEL);
      if (start === -1) {
        continue;
      }
      let message: unknown;
      try {
        message = JSON.parse(line.slice(start + SENTINEL.length));
      } catch {
        continue;
      }
      const record = toRecord(message);
      if (!record) {
        continue;
      }
      if (record['type'] === 'manifest') {
        this.resolveManifest?.(record['value']);
      } else if (record['type'] === 'reply') {
        const id = record['id'];
        this.pending.get(typeof id === 'number' ? id : -1)?.resolve(record['value']);
      }
    }
    if (this.stdoutBuffer.length > MAIN_LIMITS.runnerLineCharsMax) {
      // What is left is one unfinished line. One that never ends is a runner
      // gone wrong, not a large reply.
      this.stop(new Error('The content config runner wrote a line past its limit.'));
    }
  }
}

// Project path to its service, including one still starting.
const services = new Map<string, ConfigService>();
const IDLE_TIMEOUT = 5 * 60 * 1000;

function stopService(projectPath: string): void {
  services.get(projectPath)?.stop(new Error(RELOADED));
}

// Publish the pending service before doing any asynchronous work. Readers and
// validation requests then share its bundle, process, and completed manifest.
function serviceFor(projectPath: string, { force = false }: { readonly force?: boolean } = {}): Promise<ConfigService | undefined> {
  const found = configPathOf(projectPath);
  const existing = services.get(projectPath);
  if (!found) {
    stopService(projectPath);
    return Promise.resolve(undefined);
  }
  if (existing && !force && existing.configAbs === found.abs && (!existing.manifest || existing.stamp === stampOf(projectPath, existing.inputs))) {
    const ready = existing.ready ?? Promise.reject(new Error(RELOADED));
    return ready.then((service) => {
      if (service.stopped) {
        throw new Error(RELOADED);
      }
      service.touch();
      return service;
    });
  }
  stopService(projectPath);
  const service = new ConfigService(projectPath, found.abs);
  services.set(projectPath, service);
  // A service in the map always has ready assigned just after construction;
  // the branch is for the compiler.
  service.ready = existing?.ready ? existing.ready.catch(() => undefined).then(() => service.start()) : service.start();
  return service.ready;
}

export type ContentConfigResult =
  | { readonly missing: true; readonly collections: unknown[] }
  | { readonly collections: unknown; readonly configPath: string }
  | { readonly collections: unknown[]; readonly configPath: string; readonly error: string };

/**
 * { collections: [...] } for a project, { missing: true } when it has no
 * content config, or { error } when the config could not be read.
 */
async function readContentConfig(projectPath: string, { force = false }: { readonly force?: boolean } = {}): Promise<ContentConfigResult> {
  const found = configPathOf(projectPath);
  if (!found) {
    stopService(projectPath);
    return { missing: true, collections: [] };
  }
  try {
    const service = await serviceFor(projectPath, { force });
    const manifest = toRecord(service?.manifest) ?? {};
    // The child's manifest is { collections }; everything else it prints is
    // noise the caller never read.
    return { collections: toArray(manifest['collections']) ?? [], configPath: found.rel };
  } catch (error: unknown) {
    return {
      collections: [],
      configPath: found.rel,
      error: cleanError(error instanceof Error ? error.message : error),
    };
  }
}

/**
 * Parses an entry's data with the collection's real schema, and reports what
 * zod says — including the rules that look at the whole entry rather than one
 * field, which are the ones a form cannot check on its own.
 */
async function validateEntry(
  projectPath: string,
  { collection, data }: { readonly collection: string; readonly data: unknown },
): Promise<Record<string, unknown>> {
  let service: ConfigService | undefined;
  try {
    service = await serviceFor(projectPath);
  } catch (error: unknown) {
    return { issues: [], error: cleanError(error instanceof Error ? error.message : error) };
  }
  if (!service) {
    return { issues: [], unchecked: true };
  }
  if (service.stopped) {
    return { issues: [], error: RELOADED };
  }
  service.touch();
  const id = service.nextRequestId();
  try {
    const message = JSON.stringify({ id, op: 'validate', collection, data }) + '\n';
    return await service.request(message, id);
  } catch (error: unknown) {
    return { issues: [], error: cleanError(error instanceof Error ? error.message : error) };
  }
}

/**
 * Runs a file() collection's parser over `text` in the config's own process and answers with what it made or threw,
 * unparsed (electron/content/sources/buildCheck.ts parses it). Throws when the config cannot be read at all.
 */
async function runCollectionParser(projectPath: string, request: { readonly collection: string; readonly text: string }): Promise<unknown> {
  assert(request.collection.length > 0, 'A parser run names its collection');
  const service = await serviceFor(projectPath);
  if (service === undefined || service.stopped) {
    throw new Error(RELOADED);
  }
  service.touch();
  const id = service.nextRequestId();
  const message = JSON.stringify({ id, op: 'parse', collection: request.collection, text: request.text }) + '\n';
  return service.request(message, id);
}

const stopAllServices = (): void => {
  for (const projectPath of [...services.keys()]) {
    stopService(projectPath);
  }
};

// Every runner process not yet exited, a stopped service's included: `kill` only asks a process to end. Bounded by
// the services (one per open project) and the replaced ones still exiting.
const runners = new Set<ChildProcess>();
const RUNNERS_MAX = 1024;
const RUNNER_EXIT_WAIT_MS = 5000;

function trackRunner(child: ChildProcess): void {
  assert(runners.size < RUNNERS_MAX, 'Runner processes are bounded');
  runners.add(child);
  // A process that never started sends 'error' and no 'exit'.
  child.once('exit', () => runners.delete(child));
  child.once('error', () => runners.delete(child));
}

/** How many runner processes have not exited yet: what a caller waiting on stopAllServicesSettled can check. */
const liveRunnerCount = (): number => runners.size;

/**
 * Stops every service and waits until each runner process has exited, or until RUNNER_EXIT_WAIT_MS has passed.
 * Why: a runner works in its project folder, and Windows will not remove a folder a live process works in (EBUSY),
 * so whatever removes a project folder after closing it waits for this first.
 */
async function stopAllServicesSettled(): Promise<'exited' | 'timed-out'> {
  stopAllServices();
  assert(services.size === 0, 'Stopping every service leaves none registered');
  const exits = [...runners].map(
    (child) =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        child.once('error', () => resolve());
      }),
  );
  let timer: NodeJS.Timeout | undefined = undefined;
  const timeout = new Promise<'timed-out'>((resolve) => {
    timer = setTimeout(() => resolve('timed-out'), RUNNER_EXIT_WAIT_MS);
  });
  const outcome = await Promise.race([Promise.all(exits).then(() => 'exited' as const), timeout]);
  clearTimeout(timer);
  return outcome;
}

export { readContentConfig, validateEntry, runCollectionParser, configPathOf, stopService, stopAllServices, stopAllServicesSettled, liveRunnerCount };
