// Which version a setup installs. A package on the tested list (shared/properties/packages/testedVersions.ts) gets the
// newest release of the newest tested major that takes the site's own Astro, asked of the public npm registry; any other
// package gets what its manager calls the newest, as before. When npm cannot be reached nothing is installed: guessing a
// version here is how a site ends up with an adapter its Astro refuses.
import { err, ok, type Result } from '../../../shared/core/result';
import { described, type Described } from '../../../shared/properties/i18n/messageRef';
import { chooseTestedVersion, isTestedPackage, type PublishedVersion } from '../../../shared/properties/packages/testedVersions';
import type { SafeFetch } from '../../lib/safeFetch/safeFetch';
import { installedPackageVersion } from '../../lib/installFolders';
import { RegistryClient } from './registryClient';

/** Why a setup's package was not installed. `detail` is for the log: it is the installer's own English. */
export type SetupInstallProblem =
  | { readonly kind: 'failed'; readonly detail: string }
  | { readonly kind: 'offline'; readonly name: string }
  /** Every tested version asks for a newer (or older) Astro than the site has. */
  | { readonly kind: 'none-fits'; readonly name: string; readonly astro: string };

export type PublishedVersions = (name: string) => Promise<Result<readonly PublishedVersion[], unknown>>;

export function registryVersions(fetch: SafeFetch): PublishedVersions {
  const client = new RegistryClient(fetch);
  return (name) => client.publishedVersions(name);
}

/** The exact version to install, or undefined for a package without a tested list. */
export async function setupVersion(root: string, name: string, published: PublishedVersions): Promise<Result<string | undefined, SetupInstallProblem>> {
  if (!isTestedPackage(name)) {
    return ok(undefined);
  }
  const versions = await published(name);
  if (!versions.ok) {
    return err({ kind: 'offline', name });
  }
  const astro = installedPackageVersion(root, 'astro');
  const chosen = chooseTestedVersion(name, versions.value, astro);
  if (chosen !== undefined) {
    return ok(chosen);
  }
  return astro === undefined ? err({ kind: 'failed', detail: `npm lists no usable version of ${name}.` }) : err({ kind: 'none-fits', name, astro });
}

/** What the person is told; `failed` is the caller's own sentence, since only it knows what was being set up. */
export function setupInstallMessage(problem: SetupInstallProblem, failed: Described): Described {
  switch (problem.kind) {
    case 'failed':
      return failed;
    case 'offline':
      return described('packages.tested.offline', { name: problem.name });
    case 'none-fits':
      return described('packages.tested.noneFits', { name: problem.name, astro: problem.astro });
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
