import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { walk, safePath, editableSource, listedPath, readListedSource } from '../project/projectServer';
import type { createRooms } from '../collaboration/rooms';
import { batchedRead } from '../../shared/batchedRead';
import { string } from '../../shared/validation';
import { savedSource } from '../../shared/dataFileRefusal';
import { stopServiceAndWait } from '../../../vendor/stacki/electron/content/contentConfig';
import { installFolders } from '../../../vendor/stacki/electron/lib/installFolders';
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
      const packages = packageFolders(this.root);
      // An install made while Studio runs changes where the packages are.
      const signature = JSON.stringify([cmsSignature(snapshot), packages]);
      if (this.current?.signature !== signature) {
        await this.dispose();
        const stage = stageIn(await mkdtemp(path.join(tmpdir(), 'studio-cms-read-')), this.root, packages);
        this.current = { stage, signature };
        try {
          await stageSources(this.root, stage, snapshot);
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
  const stage = stageIn(await mkdtemp(path.join(tmpdir(), 'studio-cms-')), root, packageFolders(root));
  try {
    await stageSources(root, stage, snapshot);
    return await run(stage.project);
  } finally {
    await stopServiceAndWait(stage.project);
    await rm(stage.directory, { recursive: true, force: true });
  }
}

/** The folders whose packages the project uses, nearest first: its own, and in a workspace those above it. */
function packageFolders(root: string): readonly string[] {
  const above = installFolders(root)
    .slice(1)
    .filter((folder) => existsSync(path.join(folder, 'node_modules')));
  return [root, ...above];
}

/** A copy of the project's sources in a temporary folder, with its packages linked. */
interface Stage {
  /** The temporary folder, removed whole. */
  readonly directory: string;
  /** The project's copy: `directory` itself, or as deep below it as the project is below the packages it uses. */
  readonly project: string;
  readonly packages: readonly string[];
  readonly at: (file: string) => string;
}

function stageIn(directory: string, root: string, packages: readonly string[]): Stage {
  const top = packages.at(-1) ?? root;
  const at = (file: string): string => path.join(directory, path.relative(top, file));
  return { directory, project: at(root), packages, at };
}

async function stageSources(root: string, { project, packages, at }: Stage, snapshot: Awaited<ReturnType<typeof cmsSources>>) {
  await mkdir(project, { recursive: true });
  for (const folder of packages) {
    await symlink(path.join(folder, 'node_modules'), path.join(at(folder), 'node_modules'), 'dir');
    if (folder !== root) {
      // What tells a workspace's root, so that lookups upward from the copy end where the project's do.
      for (const marker of ['package.json', 'pnpm-workspace.yaml'].filter((name) => existsSync(path.join(folder, name)))) {
        await copyFile(path.join(folder, marker), path.join(at(folder), marker));
      }
    }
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
