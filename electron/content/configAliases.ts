// The import aliases a content config is bundled with, where a workspace's root config declares them.
//
// A site's tsconfig may extend one at the workspace's root that holds `paths`. TypeScript and the bundlers read a
// target there from the root config's folder: `./apps/site/src/*`. Astro reads it from the site's folder as well
// (astro's vite-plugin-config-alias), so `./src/*` in the root config works in every page, and the bundler alone
// would not find it. Such a site is bundled with a config of its own that extends the site's and names both places,
// TypeScript's first. Any other site is bundled with its own config, as it always was.
import fs from 'node:fs';
import path from 'node:path';
import { inheritedPaths } from '../lib/extendedConfigs';
import { installFolders } from '../lib/installFolders';

const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json'] as const;
const ALIASES_FILE = 'read-config.tsconfig.json';

/** The config file to bundle the project's content config with, made in `directory` when the site's own is not enough. */
export function bundleTsconfig(projectPath: string, directory: string): string | undefined {
  const own = CONFIG_NAMES.map((name) => path.join(projectPath, name)).find((candidate) => fs.existsSync(candidate));
  if (own === undefined) {
    return undefined;
  }
  // A project may be opened through a link; its workspace is around the real folder.
  const realRoot = fs.realpathSync.native(projectPath);
  const paths = inheritedPaths(path.join(realRoot, path.basename(own)), installFolders(realRoot).at(-1) ?? realRoot);
  if (paths === undefined) {
    return own;
  }
  const file = path.join(directory, ALIASES_FILE);
  fs.writeFileSync(file, JSON.stringify({ extends: toPosix(own), compilerOptions: { paths } }), 'utf8');
  return file;
}

const toPosix = (file: string): string => file.split(path.sep).join('/');
