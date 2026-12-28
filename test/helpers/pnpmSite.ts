// A small site for a real pnpm, with no network: a registry on this computer serves packages made in memory, and
// pnpm keeps its store, cache and settings in the test's own temporary folder, never in the person's. pnpm itself is
// the repository's development dependency (node_modules/pnpm), which `npm ci` installs on every machine and in CI;
// STACKI_TEST_PNPM names another version's `.bin` folder to run the same suite on it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { commandNeedsShell } from '#dist/electron/lib/platform.js';
import { programOnPath } from './packagesStandIn.ts';

export interface FixtureVersion {
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly files?: Readonly<Record<string, string>>;
  /** Published an hour ago: newer than pnpm 11's own minimum age. Everything else is years old. */
  readonly young?: boolean;
}

export type FixtureLibrary = Readonly<Record<string, Readonly<Record<string, FixtureVersion>>>>;

const TAR_BLOCK_BYTES = 512;

function tarEntry(name: string, text: string): Buffer {
  const body = Buffer.from(text);
  const header = Buffer.alloc(TAR_BLOCK_BYTES);
  header.write(`package/${name}`, 0);
  header.write('0000755\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('00000000000\0', 136);
  header.write('        ', 148);
  header.write('0', 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([header, body, Buffer.alloc((TAR_BLOCK_BYTES - (body.length % TAR_BLOCK_BYTES)) % TAR_BLOCK_BYTES)]);
}

interface Registry {
  readonly url: string;
  readonly close: () => void;
}

/** Serves the library the way the npm registry does: a packument per name, and each version's tarball. */
async function startRegistry(library: FixtureLibrary): Promise<Registry> {
  const answers = new Map<string, { readonly type: string; readonly body: Buffer | string }>();
  const server = http.createServer((request, response) => {
    const answer = answers.get(decodeURIComponent((request.url ?? '').split('?')[0] ?? ''));
    response.writeHead(answer === undefined ? 404 : 200, { 'content-type': answer?.type ?? 'application/json' });
    response.end(answer?.body ?? '{}');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(typeof address === 'object', 'a TCP server has a port, not a pipe name');
  assert.ok(address !== null, 'the server is listening');
  const url = `http://127.0.0.1:${String(address.port)}`;
  for (const [name, versions] of Object.entries(library)) {
    const listed: Record<string, unknown> = {};
    const time: Record<string, string> = { created: '2020-01-01T00:00:00.000Z', modified: '2020-01-02T00:00:00.000Z' };
    for (const [version, entry] of Object.entries(versions)) {
      const manifest = { name, version, type: 'module', main: 'index.js', ...entry.manifest };
      const files = { 'index.js': `export const version = '${version}';\n`, ...entry.files };
      const entries = Object.entries(files).map(([file, text]) => tarEntry(file, text));
      const tarball = zlib.gzipSync(Buffer.concat([tarEntry('package.json', JSON.stringify(manifest)), ...entries, Buffer.alloc(TAR_BLOCK_BYTES * 2)]));
      const file = `/${name}/-/x-${version}.tgz`;
      answers.set(file, { type: 'application/octet-stream', body: tarball });
      listed[version] = {
        ...manifest,
        dist: {
          tarball: `${url}${file}`,
          integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
          shasum: createHash('sha1').update(tarball).digest('hex'),
        },
      };
      time[version] = entry.young === true ? new Date(Date.now() - 3_600_000).toISOString() : '2020-01-01T00:00:00.000Z';
    }
    const body = JSON.stringify({ name, 'dist-tags': { latest: Object.keys(versions).at(-1) }, versions: listed, time });
    answers.set(`/${name}`, { type: 'application/json', body });
  }
  return {
    url,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export interface PnpmSite {
  /** The folder holding the site, its store and its home. */
  readonly parent: string;
  readonly root: string;
  readonly version: string;
  /** Runs pnpm in the site as a person would in a terminal; its output, or an assertion failure when it fails. */
  readonly pnpm: (args: readonly string[], cwd?: string) => Promise<string>;
}

/** The first folder of PATH for these tests: the repository's pnpm, or the one STACKI_TEST_PNPM names. */
export function testPnpmFolder(): string {
  return process.env['STACKI_TEST_PNPM'] ?? path.resolve('node_modules/.bin');
}

function runPnpm(args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', [...args], {
      cwd,
      env: { ...process.env, CI: '1', NO_COLOR: '1' },
      shell: commandNeedsShell('pnpm', process.platform),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        reject(new Error(`pnpm ${args.join(' ')} exited with ${String(code)}:\n${output}`));
      }
    });
  });
}

/** A temporary site, installed by the real pnpm from the local registry, with that pnpm first on PATH. */
export async function pnpmSite(
  context: { readonly after: (run: () => void) => void },
  options: {
    readonly library: FixtureLibrary;
    readonly manifest: Readonly<Record<string, unknown>>;
    readonly files?: Readonly<Record<string, string>>;
  },
): Promise<PnpmSite> {
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-pnpm-')));
  const root = path.join(parent, 'site');
  const home = path.join(parent, 'home');
  fs.mkdirSync(root);
  fs.mkdirSync(home);
  const registry = await startRegistry(options.library);
  // Every place pnpm keeps something of its own, on each platform and under both names pnpm reads settings by.
  const environment: Readonly<Record<string, string>> = {
    PATH: `${testPnpmFolder()}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: path.join(home, 'local'),
    APPDATA: path.join(home, 'roaming'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_DATA_HOME: path.join(home, 'data'),
    XDG_STATE_HOME: path.join(home, 'state'),
    PNPM_HOME: path.join(home, 'pnpm'),
    npm_config_store_dir: path.join(home, 'store'),
    pnpm_config_store_dir: path.join(home, 'store'),
    npm_config_registry: `${registry.url}/`,
    pnpm_config_registry: `${registry.url}/`,
  };
  const previous = Object.keys(environment).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, environment);
  context.after(() => {
    registry.close();
    for (const [name, value] of previous) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    // Bounded retries: Windows reports EBUSY for a moment while an ended pnpm's handles close.
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const found = programOnPath('pnpm', { platform: process.platform, environment: process.env, fileExists: (file) => fs.existsSync(file) });
  assert.equal(found === undefined ? undefined : path.dirname(found), testPnpmFolder(), 'the pnpm found first is the one under test');
  const write = (folder: string, files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), text);
    }
  };
  write(root, {
    'package.json': `${JSON.stringify({ name: 'site', private: true, ...options.manifest }, null, 2)}\n`,
    '.npmrc': `registry=${registry.url}/\n`,
    ...options.files,
  });
  const pnpm = (args: readonly string[], cwd = root): Promise<string> => runPnpm(args, cwd);
  const version = (await pnpm(['--version'], home)).trim();
  await pnpm(['install', '--no-frozen-lockfile', '--ignore-scripts', '--config.strict-dep-builds=false']);
  return { parent, root, version, pnpm };
}
