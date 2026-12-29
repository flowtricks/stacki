// Finds packages a project has installed only through another package.
//
// npm and Yarn, and pnpm and Bun when told to hoist, put every package at the top of node_modules. pnpm's own layout
// (node_modules/.pnpm) and Bun's isolated one (node_modules/.bun) link only what package.json names there, and keep
// each package's own dependencies beside its real folder. Astro's Vite, and Vite's bundler, are then out of reach
// from the project and must be asked for from the package that depends on them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** A `require` that finds what the package in `folder` finds. */
export function requireFrom(folder) {
  return createRequire(path.join(folder, 'package.json'));
}

/**
 * The real folder of the package `name` as the package in `folder` finds it, or undefined when it is not installed.
 * The folders are looked through by hand because a package's `exports` may refuse `name/package.json`, and one that
 * is an ES module only may refuse `require.resolve(name)`.
 */
export function packageFolder(folder, name) {
  for (const modules of requireFrom(folder).resolve.paths(name) ?? []) {
    const candidate = path.join(modules, name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      // Links are followed as Node follows them; the package's own dependencies sit beside its real folder.
      return fs.realpathSync(candidate);
    }
  }
  return undefined;
}

/** Follows `names` from the project, each from the one before it: `['astro', 'vite']` is the Vite Astro runs. */
export function packageFolderThrough(projectPath, names) {
  let folder = projectPath;
  for (const name of names) {
    folder = packageFolder(folder, name);
    if (folder === undefined) {
      return undefined;
    }
  }
  return folder;
}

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

/** Every place a package of the project may bring a bundler, in the order they are tried after BUNDLER_SPECS. */
export function* ownedBundlers(projectPath) {
  for (const names of BUNDLER_OWNERS) {
    const owner = packageFolderThrough(projectPath, names);
    if (owner !== undefined) {
      const ownerRequire = requireFrom(owner);
      yield { kind: 'esbuild', require: ownerRequire, spec: 'esbuild' };
      yield { kind: 'rolldown', require: ownerRequire, spec: 'rolldown' };
    }
  }
}
