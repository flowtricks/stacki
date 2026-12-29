// What must go with a package change beyond the packages themselves: edits to the project's own files (a new major version
// of an adapter can need another settings file, and the site builds with neither one alone), packages those edits import,
// and what the person should know before it runs. All are worked out from the project's files before anything runs and
// shown in the review. The edits are written, put back, undone and redone with the packages (packageRun.ts); nothing is
// written here.
//
// Cloudflare is the one case today: @astrojs/cloudflare 15 stops reading the Wrangler file and refuses to build while there
// is one without a cloudflare.config.ts, so that file is made in the same change (cloudflare/convertConfig.ts).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { PackageChange, PlanNotice } from '../../../shared/properties/packages/packagesContract';
import { untestedAgainst } from '../../../shared/properties/packages/testedVersions';
import type { TextChange } from '../changeSteps/textSteps';
import type { convertWranglerConfig } from '../cloudflare/convertConfig';
import { ignoreCloudflareFolder } from '../cloudflare/gitIgnore';
import { adapterVersion, CLOUDFLARE_ADAPTER, CLOUDFLARE_CONFIG, unmovedWranglerFile } from '../cloudflare/siteVersion';
import { CF_PIN } from '../publishToolInstall';
import type { ProjectRead } from './projectPackages';

export interface Companion {
  /** Each file once, project-relative, at most TEXT_STEP_LIMITS.filesMax with astro.config. */
  readonly edits: readonly TextChange[];
  readonly notices: readonly PlanNotice[];
  /** Development packages the edits need, not in package.json yet. */
  readonly packages: readonly { readonly name: string; readonly version: string }[];
}

const NOTHING: Companion = { edits: [], notices: [], packages: [] };

/** The versions a change asks for, by package; a removal asks for none. */
function versionsOf(change: PackageChange): readonly { readonly name: string; readonly version: string }[] {
  switch (change.kind) {
    case 'add':
    case 'update':
      return [{ name: change.name, version: change.version }];
    case 'update-many':
      return change.updates;
    case 'remove':
      return [];
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

/** What goes with `change`; nothing for nearly every one. */
export async function companionOf(read: ProjectRead, change: PackageChange, convert: typeof convertWranglerConfig): Promise<Companion> {
  const versions = versionsOf(change);
  const untested = versions.flatMap(({ name, version }): readonly PlanNotice[] => {
    const tested = untestedAgainst(name, version);
    return tested === undefined ? [] : [{ kind: 'untested-version', name, version, tested: String(tested) }];
  });
  const cloudflare = await cloudflareCompanion(read, versions, convert);
  return { ...cloudflare, notices: [...untested, ...cloudflare.notices] };
}

/**
 * The settings file of an adapter that needs one, made from the site's Wrangler file. It goes with the update that brings
 * such an adapter, and with adding `cf` to a site that has the adapter already: the file imports from that package, which
 * is how the Packages screen offers to put such a site right.
 */
async function cloudflareCompanion(
  read: ProjectRead,
  versions: readonly { readonly name: string; readonly version: string }[],
  convert: typeof convertWranglerConfig,
): Promise<Companion> {
  const moved = versions.find((each) => each.name === CLOUDFLARE_ADAPTER);
  const repaired = versions.some((each) => each.name === CF_PIN.name);
  if (moved === undefined && !repaired) {
    return NOTHING;
  }
  const source = unmovedWranglerFile(read.root, moved?.version ?? adapterVersion(read.root));
  if (source === undefined) {
    return NOTHING;
  }
  const converted = await convert(source, await readFile(path.join(read.root, source), 'utf8'));
  if (!converted.ok) {
    return { ...NOTHING, notices: [{ kind: 'cloudflare-config-failed', source, reason: converted.error }] };
  }
  const ignored = ignoreCloudflareFolder(read.root);
  const lists = read.manifest.kind === 'read' ? [read.manifest.value.dependencies, read.manifest.value.devDependencies] : [];
  const listed = lists.some((list) => list.has(CF_PIN.name));
  assert(converted.value.text.length > 0, 'A new settings file is never empty');
  return {
    edits: [{ file: CLOUDFLARE_CONFIG, before: undefined, after: converted.value.text }, ...(ignored === undefined ? [] : [ignored])],
    notices: [{ kind: 'cloudflare-config', source, left: converted.value.left }],
    packages: listed || repaired ? [] : [{ name: CF_PIN.name, version: CF_PIN.version }],
  };
}
