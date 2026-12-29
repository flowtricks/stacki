// Bundles a project's content config with the project's own bundler, in a process of its own.
//
// Why a process of its own: Node keeps every package.json it has looked for, found or not, for the life of the
// process (Node 24, which Electron ships, caches the misses too). The main process once required the project's
// bundler itself, so a read made while an install was half done (a package's folder there, its package.json not
// yet) left that package missing to the main process until the app quit: a terminal `npm install` and
// View › Reload never brought Content Collections back. A fresh process per bundle sees node_modules as it is now.
//
// The job comes as JSON in argv[2]; the answer is one line on stdout after SENTINEL. It is `{ kind: 'none' }` when no
// bundler is installed in the project, `{ kind: 'esbuild' | 'rolldown', inputs }` with the files that went in, or
// `{ kind: 'failed', message }` when the bundler refused the config, or is installed but would not load.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { packageFolderThrough, requireFrom } from './projectPackages.mjs';

export const SENTINEL = '<<<stacki:content-bundle>>>';

// Where each bundler sits in a project, in the order they are tried: esbuild first, because a project that has it
// has always been read with it. Vite 7 and older bring esbuild; Vite 8 (Astro 7) brings rolldown and no esbuild.
export const BUNDLER_SPECS = [
  { kind: 'esbuild', spec: 'esbuild' },
  { kind: 'esbuild', spec: 'vite/node_modules/esbuild' },
  { kind: 'rolldown', spec: 'rolldown' },
  { kind: 'rolldown', spec: 'vite/node_modules/rolldown' },
];

// The packages that bring a bundler, asked when the project itself reaches none (pnpm, Bun's isolated linker): the
// Vite the project names, the Vite Astro runs, and Astro, which has its own esbuild before version 7.
const BUNDLER_OWNERS = [['vite'], ['astro', 'vite'], ['astro']];

// Every place a bundler may be, as `{ kind, require, spec }`. The project's own places come first, in the order they
// always had, so a project that was read before is read with the same bundler.
function* bundlerCandidates(projectPath) {
  const projectRequire = requireFrom(projectPath);
  for (const { kind, spec } of BUNDLER_SPECS) {
    yield { kind, require: projectRequire, spec };
  }
  for (const names of BUNDLER_OWNERS) {
    const owner = packageFolderThrough(projectPath, names);
    if (owner !== undefined) {
      const ownerRequire = requireFrom(owner);
      yield { kind: 'esbuild', require: ownerRequire, spec: 'esbuild' };
      yield { kind: 'rolldown', require: ownerRequire, spec: 'rolldown' };
    }
  }
}

/**
 * The project's bundler, `{ kind, build }`, or undefined when it has neither installed. One that is installed but
 * does not load (its program for this computer is missing) throws its own error when no other is there: "install the
 * dependencies" would be the wrong thing to say.
 */
export function findBundler(projectPath) {
  let loadError;
  for (const { kind, require, spec } of bundlerCandidates(projectPath)) {
    let file;
    try {
      file = require.resolve(spec);
    } catch {
      continue;
    }
    let mod;
    try {
      // Rolldown is an ES module; Node 22.12 and later require one directly.
      mod = require(file);
    } catch (error) {
      loadError ??= error;
      continue;
    }
    if (mod !== null && typeof mod === 'object' && typeof mod.build === 'function') {
      return { kind, build: (options) => Promise.resolve(mod.build(options)) };
    }
  }
  if (loadError !== undefined) {
    throw loadError;
  }
  return undefined;
}

const toPosix = (file) => file.split(path.sep).join('/');

async function bundleWithEsbuild(build, job) {
  const result = await build({
    entryPoints: [job.entry],
    outfile: job.outfile,
    bundle: true,
    write: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    absWorkingDir: job.projectPath,
    tsconfig: job.tsconfig,
    alias: job.alias,
    define: { 'import.meta.env': job.importMetaEnv },
    // One zod, resolved from the project: the schemas the config builds are the objects the introspection walks.
    external: ['astro/zod', 'astro:*'],
    banner: { js: job.banner },
    logLevel: 'silent',
    // Which files went in, so the answer can be cached until one of them changes.
    metafile: true,
    sourcemap: false,
  });
  return Object.keys(result?.metafile?.inputs ?? {});
}

// The same bundle through rolldown. An alias is resolved before the external check in esbuild but after it in
// rolldown, so the stubbed `astro:` modules are kept out of the external test by hand.
async function bundleWithRolldown(build, job) {
  const external = (id) => {
    if (id in job.alias) {
      return false;
    }
    return id === 'astro/zod' || id.startsWith('astro:');
  };
  const result = await build({
    input: job.entry,
    cwd: job.projectPath,
    platform: 'node',
    ...(job.tsconfig === undefined ? {} : { tsconfig: job.tsconfig }),
    resolve: { alias: job.alias },
    external,
    logLevel: 'silent',
    transform: { target: 'node20', define: { 'import.meta.env': job.importMetaEnv } },
    write: true,
    // One file, as esbuild writes: a dynamic import in the config is inlined, not split off.
    output: { file: job.outfile, format: 'esm', banner: job.banner, sourcemap: false, codeSplitting: false },
  });
  const chunks = Array.isArray(result?.output) ? result.output : [];
  if (chunks.length === 0) {
    throw new Error('rolldown wrote no chunk');
  }
  // Rolldown names its own runtime with a leading NUL; that is no file.
  return chunks
    .flatMap((chunk) => (Array.isArray(chunk?.moduleIds) ? chunk.moduleIds : []))
    .filter((id) => typeof id === 'string' && !id.startsWith('\0'))
    .map((id) => toPosix(path.relative(job.projectPath, id)));
}

async function main() {
  const send = (value) => process.stdout.write(SENTINEL + JSON.stringify(value) + '\n');
  const job = JSON.parse(process.argv[2] ?? '{}');
  try {
    const bundler = findBundler(job.projectPath);
    if (bundler === undefined) {
      send({ kind: 'none' });
      return;
    }
    const inputs = bundler.kind === 'esbuild' ? await bundleWithEsbuild(bundler.build, job) : await bundleWithRolldown(bundler.build, job);
    send({ kind: bundler.kind, inputs });
  } catch (error) {
    send({ kind: 'failed', message: String((error && error.message) || error) });
  }
}

// Run as a script, not when a test imports findBundler. Node names this module by its real path, so the path it was
// started by is followed too: a project opened through a link (or a junction) is the same script.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main().then(
    () => process.exit(0),
    (error) => {
      process.stderr.write(String((error && error.stack) || error));
      process.exit(1);
    },
  );
}
