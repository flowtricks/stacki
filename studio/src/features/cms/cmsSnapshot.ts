import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { walk, safePath, editableSource, listedPath, readListedSource } from '../project/projectServer';
import type { createRooms } from '../collaboration/rooms';
import { batchedRead } from '../../shared/batchedRead';
import { string } from '../../shared/validation';
import { savedSource } from '../../shared/dataFileRefusal';
import { stopServiceAndWait } from '../../../vendor/stacki/electron/content/contentConfig';
import { extendedConfigs } from '../../../vendor/stacki/electron/lib/extendedConfigs';
import { installFolders } from '../../../vendor/stacki/electron/lib/installFolders';
import { isPathWithin } from '../../../vendor/stacki/electron/lib/platform';
import { createHash } from 'node:crypto';
import { PLATFORM_LIMITS } from '../../../vendor/stacki/shared/core/limits';
import { SerialQueue } from '../../shared/serialQueue';
import { PROJECT_FOLDERS_FILE } from '../../../vendor/stacki/shared/properties/projectFolders';

export const CMS_SOURCE = /\.(astro|json|md|mdx|mdoc|markdown|css|[cm]?[jt]sx?|yaml|yml|toml|csv|tsv|ndjson)$/i;
export async function cmsSources(root: string, rooms?: ReturnType<typeof createRooms>) {
  const paths = [...(await walk(root, 'src')), ...(await walk(root, 'public'))];
  const entries = await batchedRead(
    paths.filter((file) => CMS_SOURCE.test(file)),
    async (file) => {
      // A file Studio cannot edit is still read, so entries and references in it are seen. Saving one is refused (commitCms).
      const source = (await editableSource(root, file))
        ? rooms
          ? await rooms.read(file)
          : savedSource(file, await readFile(await safePath(root, file), 'utf8'))
        : await readListedSource(root, file, PLATFORM_LIMITS.stringUnitsMax);
      return [file, source] as const;
    },
  );
  const configuration = await cmsConfiguration(root);
  return { sources: new Map(entries), paths, configuration };
}

// Read-only panel requests share one immutable staging directory. Keeping its path
// stable also lets Desktop's content engine reuse its compiled configuration.
export class CmsReadWorkspace {
  private readonly queue = new SerialQueue();
  private current: { readonly stage: Stage; readonly signature: string } | undefined;
  private closed = false;
  constructor(private readonly root: string) {}
  read<T>(snapshot: Awaited<ReturnType<typeof cmsSources>>, run: (stage: string) => Promise<T>) {
    return this.queue.run(async () => {
      if (this.closed) {
        throw new Error('The collection workspace has closed.');
      }
      const surroundings = await stageSurroundings(this.root);
      // An install made while Studio runs changes where the packages are, and the workspace's config may be edited.
      const signature = JSON.stringify([cmsSignature(snapshot), surroundings]);
      if (this.current?.signature !== signature) {
        await this.dispose();
        const stage = stageIn(await mkdtemp(path.join(tmpdir(), 'studio-cms-read-')), surroundings);
        this.current = { stage, signature };
        try {
          await stageSources(stage, snapshot);
        } catch (error: unknown) {
          await this.dispose();
          throw error;
        }
      }
      return run(this.current.stage.project);
    });
  }
  close() {
    this.closed = true;
    return this.queue.run(() => this.dispose());
  }
  private async dispose() {
    const current = this.current;
    this.current = undefined;
    if (current) {
      await stopServiceAndWait(current.stage.project);
      await rm(current.stage.directory, { recursive: true, force: true });
    }
  }
}

function cmsSignature(snapshot: Awaited<ReturnType<typeof cmsSources>>) {
  const digest = createHash('sha256');
  for (const file of [...snapshot.paths].sort()) {
    digest.update(JSON.stringify([file, snapshot.sources.get(file)]));
  }
  digest.update(JSON.stringify(snapshot.configuration));
  return digest.digest('hex');
}

async function cmsConfiguration(root: string) {
  const entries: (readonly [string, string])[] = [];
  // The folder settings choose the CMS panel's data files (cms:list reads `cms.files`), so the stage carries them.
  for (const file of ['package.json', 'tsconfig.json', 'jsconfig.json', PROJECT_FOLDERS_FILE]) {
    try {
      entries.push([file, string(await readFile(path.join(root, file), 'utf8'))]);
    } catch (error: unknown) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
  }
  return entries;
}
export async function withCmsSnapshot<T>(root: string, snapshot: Awaited<ReturnType<typeof cmsSources>>, run: (stage: string) => Promise<T>) {
  const surroundings = await stageSurroundings(root);
  const stage = stageIn(await mkdtemp(path.join(tmpdir(), 'studio-cms-')), surroundings);
  try {
    await stageSources(stage, snapshot);
    return await run(stage.project);
  } finally {
    await stopServiceAndWait(stage.project);
    await rm(stage.directory, { recursive: true, force: true });
  }
}

/** What tells a workspace's root, so that lookups upward from a stage end where the project's do. */
const WORKSPACE_FILES = ['package.json', 'pnpm-workspace.yaml'] as const;

/** What a project uses beyond its own sources. Every path is whole, with links followed. */
interface Surroundings {
  readonly root: string;
  /** The outermost folder a stage mirrors: the project, or a folder of its workspace above it. */
  readonly top: string;
  /** The folders whose node_modules it uses: its own, and in a workspace those above it. */
  readonly packages: readonly string[];
  /** Files above the project, by path: what marks the workspace, and what the project's tsconfig extends. */
  readonly files: readonly (readonly [string, string])[];
}

async function stageSurroundings(projectRoot: string): Promise<Surroundings> {
  const root = realpathSync.native(projectRoot);
  const chain = installFolders(root);
  const packages = chain.filter((folder) => folder === root || existsSync(path.join(folder, 'node_modules')));
  const configs = extendedConfigs(root, chain.at(-1) ?? root);
  const used = [...packages, ...configs.map((config) => config.named)];
  const top = chain.find((folder) => used.every((file) => isPathWithin(folder, file))) ?? root;
  const above = chain.slice(1, chain.indexOf(top) + 1);
  const markers = above.flatMap((folder) => WORKSPACE_FILES.map((name) => path.join(folder, name))).filter((file) => existsSync(file));
  const sources = [...markers.map((file) => ({ named: file, real: file })), ...configs];
  const files = await batchedRead(sources, async ({ named, real }) => [named, await readFile(real, 'utf8')] as const);
  return { root, top, packages, files };
}

/** A copy of the project's sources in a temporary folder, with its packages linked. */
interface Stage {
  /** The temporary folder, removed whole. */
  readonly directory: string;
  /** The project's copy: `directory` itself, or as deep below it as the project is in its workspace. */
  readonly project: string;
  readonly surroundings: Surroundings;
}

const placeIn = (directory: string, { top }: Surroundings, file: string): string => path.join(directory, path.relative(top, file));

function stageIn(directory: string, surroundings: Surroundings): Stage {
  return { directory, project: placeIn(directory, surroundings, surroundings.root), surroundings };
}

async function stageSources({ directory, project, surroundings }: Stage, snapshot: Awaited<ReturnType<typeof cmsSources>>) {
  await mkdir(project, { recursive: true });
  for (const folder of surroundings.packages) {
    await symlink(path.join(folder, 'node_modules'), path.join(placeIn(directory, surroundings, folder), 'node_modules'), 'dir');
  }
  for (const [file, text] of surroundings.files) {
    const destination = placeIn(directory, surroundings, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, text);
  }
  for (const [file, source] of snapshot.configuration) {
    await mkdir(path.dirname(path.join(project, file)), { recursive: true });
    await writeFile(path.join(project, file), source);
  }
  // Asset placeholders allow import resolution without copying binary uploads.
  await batchedRead(snapshot.paths, async (file) => {
    const destination = await listedPath(project, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, snapshot.sources.get(file) ?? '');
  });
}
