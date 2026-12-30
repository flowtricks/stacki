import { access, readdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { codeLiteral } from '../vendor/stacki/shared/core/codeLiteral';

/**
 * `packages`: the node_modules folders the site's packages are really in. A draft and a container only link to them,
 * and Vite refuses the browser every file outside its own root, so the islands' scripts need them allowed.
 */
export async function writeStudioConfig(root: string, packageRoot: string, port: number, packages: readonly string[] = []) {
  const files = await readdir(root);
  const configuration = files.find((file) => /^astro\.config\.(ts|mts|cts|js|mjs|cjs)$/.test(file));
  const integration = pathToFileURL(path.join(packageRoot, 'dist/integration.mjs')).href;
  const hosts = [process.env['STUDIO_PARENT_ORIGIN'], process.env['STUDIO_PREVIEW_ORIGIN']]
    .filter((value): value is string => !!value)
    .map((value) => new URL(value).hostname);
  const allowed = packages.map((folder) => folder.replaceAll('\\', '/'));
  const content = `${configuration ? `import config from './${configuration}';` : 'const config = {};'}
import studio from ${codeLiteral(integration)};
const installedPackages = { name: 'stacki-installed-packages', configResolved: (resolved) => void resolved.server.fs.allow.push(...${codeLiteral(allowed)}) };
export default { ...config, ${hosts.length ? `server: { ...config.server, allowedHosts: ${codeLiteral(hosts)} },` : ''} vite: { ...config.vite, plugins: [...(config.vite?.plugins ?? []), installedPackages] }, devToolbar: { enabled: false }, integrations: [...(config.integrations ?? []), studio(${codeLiteral({ root, assets: path.join(packageRoot, 'dist'), port })})] };
`;
  await writeFile(path.join(root, 'astro.studio.config.ts'), content);
}
export async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
