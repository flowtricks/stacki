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
