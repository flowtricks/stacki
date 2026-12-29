// A project's packages as files say them, offline and without running anything: package.json (what it asks for),
// the lockfile of the manager it uses (what is locked), node_modules (what is installed, and each package's own
// description, peers and Node.js range), and where each is used. The online half (newest versions, security) is
// added by the service from what the person allowed. Every read is bounded; a file that cannot be read is said to
// be so, never guessed past.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { glossaryOf, knownIntegration } from '../../../shared/properties/packages/packageGlossary';
import {
  parseInstalledManifest,
  parseProjectManifest,
  type InstalledManifest,
  type ProjectManifest,
} from '../../../shared/properties/packages/packageManifest';
import { sourceOfSpec } from '../../../shared/properties/packages/packageNames';
import type {
  ChangeBlock,
  LockRead,
  ManagerFacts,
  PackagePart,
  PackageRow,
  PackageSection,
  PackageWarning,
} from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { versionMeets } from '../../../shared/properties/packages/semver';
import { installFolders } from '../../lib/installFolders';
import { packageManagerOf } from '../packageManager';
import { readSiteConfig } from '../siteSettings/siteSettingsState';
import { readLockfile, LOCKFILE_NAMES, type LockfileName, type LockfileRead } from './lockfiles';
import { shipsSubpath } from './importParts';
import { packageUses, type PartUse } from './packageUses';
import { bunTooOld, bunWorkspaceAbove } from './bunProject';
import { pnpmWorkspaceAbove } from './pnpmProject';

const MANAGER_LOCKFILES: Readonly<Record<PackageManager, readonly LockfileName[]>> = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
};

export interface ProjectRead {
  readonly root: string;
  readonly revision: Digest;
  readonly manifest: { readonly kind: 'read'; readonly value: ProjectManifest } | { readonly kind: 'missing' } | { readonly kind: 'unreadable' };
  /** package.json's text as read, for the review's prediction. */
  readonly manifestText: string | undefined;
  readonly manager: Omit<ManagerFacts, 'toolVersion'>;
  /** The lockfile, absolute, when there is one. */
  readonly lockfilePath: string | undefined;
  readonly lock: LockfileRead | undefined;
  readonly rows: readonly PackageRow[];
  readonly rowsMore: number;
  readonly usesComplete: boolean;
  readonly astroInstalled: string | undefined;
  readonly astroNeeds: string | undefined;
  /** Installed manifests by name, for the change plan (bins, peers). */
  readonly installed: ReadonlyMap<string, InstalledManifest>;
}

function readBounded(
  file: string,
  bytesMax: number,
): { readonly kind: 'text'; readonly text: string } | { readonly kind: 'missing' } | { readonly kind: 'unreadable' } {
  try {
    const status = fs.lstatSync(file);
    if (!status.isFile() || status.size > bytesMax) {
      return { kind: 'unreadable' };
    }
    return { kind: 'text', text: fs.readFileSync(file, 'utf8') };
  } catch (error: unknown) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    return code === 'ENOENT' || code === 'ENOTDIR' ? { kind: 'missing' } : { kind: 'unreadable' };
  }
}

/** The installed copy of `name` that the project resolves: its own node_modules first, then the workspace's. */
function installedManifest(folders: readonly string[], name: string): InstalledManifest | undefined {
  for (const folder of folders) {
    const read = readBounded(path.join(folder, 'node_modules', ...name.split('/'), 'package.json'), PACKAGES_LIMITS.manifestBytesMax);
    if (read.kind === 'text') {
      const parsed = parseInstalledManifest(read.text);
      return parsed.ok ? parsed.value : undefined;
    }
  }
  return undefined;
}

/**
 * A package's parts as the row shows them: shown only when the code reaches into the package (a subpath or a
 * registered plugin), most used first, bounded; a subpath the installed copy does not ship is marked `missing`.
 */
function partsOf(folders: readonly string[], name: string, found: ReadonlyMap<string, PartUse> | undefined): readonly PackagePart[] {
  if (found === undefined || ![...found.values()].some((each) => each.kind !== 'binding')) {
    return [];
  }
  const folder = folders.map((each) => path.join(each, 'node_modules', ...name.split('/'))).find((each) => fs.existsSync(path.join(each, 'package.json')));
  const manifest = ((): unknown => {
    if (folder === undefined) {
      return undefined;
    }
    const read = readBounded(path.join(folder, 'package.json'), PACKAGES_LIMITS.manifestBytesMax);
    if (read.kind !== 'text') {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(read.text);
      return parsed;
    } catch {
      return undefined;
    }
  })();
  const exists = (relative: string): boolean => {
    if (folder === undefined || relative.split('/').includes('..')) {
      return false;
    }
    return fs.existsSync(path.join(folder, ...relative.split('/')));
  };
  const parts = [...found]
    .sort(([, left], [, right]) => right.fileCount - left.fileCount)
    .slice(0, PACKAGES_LIMITS.partsMax)
    .map(([part, use]): PackagePart => ({
      name: part,
      kind: use.kind,
      files: use.files.slice(0, PACKAGES_LIMITS.partFilesMax).map((file) => ({ path: file.path, spots: file.spots.slice(0, PACKAGES_LIMITS.spotsPerFileMax) })),
      filesMore: Math.max(0, use.fileCount - Math.min(use.files.length, PACKAGES_LIMITS.partFilesMax)),
      // Only a subpath can be missing, and only when the package is installed to look at.
      missing: use.kind === 'subpath' && manifest !== undefined && !shipsSubpath(manifest, part, exists),
    }));
  assert(parts.length <= PACKAGES_LIMITS.partsMax, 'partsOf: bounded');
  return parts;
}

/** A digest of package.json and the lockfile together: what a change was planned against. */
export function packagesRevision(manifestText: string | undefined, lockText: string | undefined): Digest {
  const hash = createHash('sha256');
  hash.update(`manifest:${manifestText ?? '<none>'}\n`);
  hash.update(`lock:${lockText ?? '<none>'}\n`);
  return toDigest(hash.digest('hex'));
}

function relativeTo(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function warningsOf(input: {
  readonly wanted: string;
  readonly installed: InstalledManifest | undefined;
  readonly installedVersion: string | undefined;
  readonly modulesPresent: boolean;
  readonly nodeVersion: string | undefined;
  readonly versionOf: (name: string) => string | undefined;
}): readonly PackageWarning[] {
  const warnings: PackageWarning[] = [];
  if (input.installedVersion === undefined) {
    return input.modulesPresent ? [{ kind: 'not-installed' }] : [];
  }
  if (sourceOfSpec(input.wanted) === 'registry' && versionMeets(input.installedVersion, input.wanted) === false) {
    warnings.push({ kind: 'mismatch', installed: input.installedVersion });
  }
  const manifest = input.installed;
  if (manifest !== undefined) {
    for (const [peer, range] of manifest.peerDependencies) {
      const peerVersion = input.versionOf(peer);
      if (peerVersion === undefined) {
        if (!manifest.optionalPeers.has(peer)) {
          warnings.push({ kind: 'peer-missing', peer, range });
        }
      } else if (versionMeets(peerVersion, range) === false) {
        warnings.push({ kind: 'peer-mismatch', peer, range, installed: peerVersion });
      }
    }
    if (manifest.nodeRange !== undefined && input.nodeVersion !== undefined && versionMeets(input.nodeVersion, manifest.nodeRange) === false) {
      warnings.push({ kind: 'node', range: manifest.nodeRange });
    }
  }
  return warnings.slice(0, PACKAGES_LIMITS.warningsMax);
}

function managerFacts(
  root: string,
  homePath: string,
  manifest: { readonly read: boolean },
): { readonly facts: Omit<ManagerFacts, 'toolVersion'>; readonly lockfile: string | undefined } {
  const finding = packageManagerOf(root, homePath);
  const folders = installFolders(root, homePath);
  const lockfile = folders
    .flatMap((folder) => MANAGER_LOCKFILES[finding.manager].map((name) => path.join(folder, name)))
    .find((candidate) => fs.existsSync(candidate));
  const installed = folders.some((folder) => fs.existsSync(path.join(folder, 'node_modules')));
  return {
    facts: {
      manager: finding.manager,
      source: finding.source,
      lockfile: lockfile === undefined ? undefined : relativeTo(root, lockfile),
      lockRead: 'missing' satisfies LockRead,
      conflicts: finding.conflicts,
      // For a workspace, pnpm and Bun look higher than Stacki does, and would write that folder's lockfile.
      workspace: folders.length > 1 || (finding.manager === 'pnpm' && pnpmWorkspaceAbove(root)) || (finding.manager === 'bun' && bunWorkspaceAbove(root)),
      installed: manifest.read && installed,
    },
    lockfile,
  };
}

/** Why changes are not offered here, in the order a person should fix them. */
export function changeBlockOf(read: Pick<ProjectRead, 'manifest' | 'manager'>, toolVersion: string | undefined): ChangeBlock | undefined {
  if (read.manifest.kind === 'missing') {
    return 'no-manifest';
  }
  if (read.manifest.kind === 'unreadable') {
    return 'manifest-unreadable';
  }
  const manager = read.manager;
  // Yarn is look only until its runs are tried end to end, as the others' are.
  if (manager.manager === 'yarn') {
    return 'other-manager';
  }
  if (manager.conflicts.length > 0) {
    return 'lock-conflict';
  }
  if ((manager.manager === 'pnpm' || manager.manager === 'bun') && manager.workspace) {
    // Before the lockfile: this site has none of its own, and an install here would write the workspace's.
    return 'workspace';
  }
  if (manager.lockfile === undefined) {
    return 'no-lockfile';
  }
  if (manager.lockRead === 'binary') {
    return 'lock-binary';
  }
  if (manager.lockRead !== 'read') {
    return 'lock-unreadable';
  }
  if (manager.workspace) {
    return 'workspace';
  }
  if (!manager.installed) {
    return 'not-installed';
  }
  if (toolVersion === undefined) {
    return 'tool-missing';
  }
  return manager.manager === 'bun' && bunTooOld(toolVersion) ? 'tool-old' : undefined;
}

export function readProjectPackages(root: string, options: { readonly nodeVersion: string | undefined; readonly homePath?: string }): ProjectRead {
  assert(path.isAbsolute(root), 'Packages are read from an absolute project folder');
  const homePath = options.homePath ?? os.homedir();
  const manifestRead = readBounded(path.join(root, 'package.json'), PACKAGES_LIMITS.manifestBytesMax);
  const parsedManifest = manifestRead.kind === 'text' ? parseProjectManifest(manifestRead.text) : undefined;
  const manifest: ProjectRead['manifest'] =
    manifestRead.kind === 'missing'
      ? { kind: 'missing' }
      : parsedManifest === undefined || !parsedManifest.ok
        ? { kind: 'unreadable' }
        : { kind: 'read', value: parsedManifest.value };
  const { facts, lockfile } = managerFacts(root, homePath, { read: manifest.kind === 'read' });
  const lockRead = lockfile === undefined ? undefined : readBounded(lockfile, PACKAGES_LIMITS.lockfileBytesMax);
  const specs = manifest.kind === 'read' ? new Map([...manifest.value.devDependencies, ...manifest.value.dependencies]) : new Map<string, string>();
  const lockName = lockfile === undefined ? undefined : LOCKFILE_NAMES.find((name) => name === path.basename(lockfile));
  const importer = lockfile === undefined ? '' : relativeTo(path.dirname(lockfile), root);
  const lock = lockRead?.kind === 'text' && lockName !== undefined ? readLockfile(lockName, lockRead.text, { specs, importer }) : undefined;
  const lockState: LockRead =
    lockfile === undefined ? 'missing' : lock === undefined ? 'unreadable' : lock.kind === 'read' ? (lock.complete ? 'read' : 'partial') : lock.kind;
  const revision = packagesRevision(manifestRead.kind === 'text' ? manifestRead.text : undefined, lockRead?.kind === 'text' ? lockRead.text : undefined);
  const manager = { ...facts, lockRead: lockState };
  const manifestText = manifestRead.kind === 'text' ? manifestRead.text : undefined;
  if (manifest.kind !== 'read') {
    return {
      root,
      revision,
      manifest,
      manifestText,
      manager,
      lockfilePath: lockfile,
      lock,
      rows: [],
      rowsMore: 0,
      usesComplete: true,
      astroInstalled: undefined,
      astroNeeds: undefined,
      installed: new Map(),
    };
  }
  const folders = installFolders(root, homePath);
  const installed = new Map<string, InstalledManifest>();
  const sections: readonly { readonly section: PackageSection; readonly specs: ReadonlyMap<string, string> }[] = [
    { section: 'dependencies', specs: manifest.value.dependencies },
    { section: 'devDependencies', specs: manifest.value.devDependencies },
  ];
  const entries = sections.flatMap(({ section, specs: listed }) => [...listed].map(([name, wanted]) => ({ name, wanted, section })));
  const shown = entries.slice(0, PACKAGES_LIMITS.directPackagesMax);
  for (const entry of shown) {
    const found = installedManifest(folders, entry.name);
    if (found !== undefined) {
      installed.set(entry.name, found);
    }
  }
  const lockedDirect = lock?.kind === 'read' ? lock.direct : new Map<string, string>();
  const lockEntries = lock?.kind === 'read' ? lock.entries : new Map<string, string>();
  // `owner` is the package that asks: in Bun's isolated layout a peer Bun added itself is only beside its owner, and
  // bun.lock names it as the owner's own or as the shared one.
  const versionOf = (name: string, owner: string): string | undefined =>
    installed.get(name)?.version ??
    installedManifest(folders, name)?.version ??
    lockedDirect.get(name) ??
    lockEntries.get(`${owner}/${name}`) ??
    lockEntries.get(name);
  const config = readSiteConfig(root);
  const uses = packageUses({
    root,
    names: new Set(shown.map((entry) => entry.name)),
    config: { tree: config.tree, file: config.configFile },
    scripts: manifest.value.scripts,
    bins: new Map([...installed].map(([name, value]) => [name, value.bins])),
  });
  const rows = shown.map((entry): PackageRow => {
    const own = installed.get(entry.name);
    const installedVersion = own?.version ?? lockedDirect.get(entry.name);
    const glossary = glossaryOf(entry.name);
    const found = uses.uses.get(entry.name) ?? new Set();
    const files = uses.files.get(entry.name) ?? [];
    const runsSite = found.has('integration') || found.has('adapter') || found.has('code') || found.has('styles') || found.has('astro');
    return {
      name: entry.name,
      section: entry.section,
      wanted: entry.wanted,
      installed: installedVersion,
      source: sourceOfSpec(entry.wanted),
      group: glossary?.group ?? (runsSite ? 'site' : entry.section === 'devDependencies' ? 'build' : 'unknown'),
      glossary: glossary?.id,
      description: own?.description,
      uses: [...found],
      useFiles: files.slice(0, PACKAGES_LIMITS.useFilesMax),
      useFilesMore: Math.max(0, (uses.fileCounts.get(entry.name) ?? files.length) - Math.min(files.length, PACKAGES_LIMITS.useFilesMax)),
      parts: partsOf(folders, entry.name, uses.parts.get(entry.name)),
      warnings: warningsOf({
        wanted: entry.wanted,
        installed: own,
        installedVersion: own?.version,
        modulesPresent: facts.installed,
        nodeVersion: options.nodeVersion,
        versionOf: (name) => versionOf(name, entry.name),
      }),
      latest: sourceOfSpec(entry.wanted) === 'registry' ? { kind: 'not-checked' } : { kind: 'private' },
      integration: knownIntegration(entry.name) !== undefined || (own?.keywords.includes('astro-integration') ?? false),
    };
  });
  const astro = installed.get('astro');
  return {
    root,
    revision,
    manifest,
    manifestText,
    manager,
    lockfilePath: lockfile,
    lock,
    rows,
    rowsMore: entries.length - shown.length,
    usesComplete: uses.complete,
    astroInstalled: astro?.version ?? installedManifest(folders, 'astro')?.version,
    astroNeeds: astro?.nodeRange ?? installedManifest(folders, 'astro')?.nodeRange,
    installed,
  };
}
