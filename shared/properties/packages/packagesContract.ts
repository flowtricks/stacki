// The Packages screen's contract between the screen and whoever holds the project (Electron's main process on
// Desktop; Studio shows status only and runs nothing). The host describes the project's packages, its health and
// what the public registry said when the person allowed asking; the screen sends back one change at a time — add,
// update or remove one package — which the host previews first ("Review changes") and then runs in the
// background, with a save point before and a test build after. Requests are parsed here; replies in
// packagesReplies.ts. Every name is checked by packageNames.ts before it can reach a command line.
import { boolean, digest, record, text } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import type { PackageManager } from '../packageManager';
import type { ChangePreview } from '../siteSettings/changePreview';
import type { LeftSetting } from './leftSetting';
import { exactVersion, packageName, type PackageSource } from './packageNames';
import { PACKAGES_LIMITS } from './packagesLimits';
import type { UpdateKind } from './semver';

// The names the glossary (packageGlossary.ts) can answer with. Declared here so whoever carries this contract
// does not carry the glossary with it.
export const GLOSSARY_IDS = [
  'astro',
  'alpinejs',
  'astroCheck',
  'cloudflare',
  'db',
  'eslint',
  'markdoc',
  'mdx',
  'netlify',
  'node',
  'partytown',
  'preact',
  'prettier',
  'prettierAstro',
  'react',
  'rss',
  'sharp',
  'sitemap',
  'solid',
  'svelte',
  'tailwind',
  'tailwindVite',
  'typesNode',
  'typescript',
  'vercel',
  'vue',
] as const;
export type GlossaryId = (typeof GLOSSARY_IDS)[number];

/** "Runs your website" (`site`), "Helps build it" (`build`) or "Not recognized" (`unknown`). */
export type PackageGroup = 'site' | 'build' | 'unknown';

export const PACKAGE_SECTIONS = ['dependencies', 'devDependencies'] as const;
/** Where package.json lists a package: needed to run the site, or only to build and check it. */
export type PackageSection = (typeof PACKAGE_SECTIONS)[number];

export const PACKAGE_USES = ['astro', 'integration', 'adapter', 'config', 'code', 'styles', 'scripts'] as const;
/**
 * What a package is found doing, read from the project's files: Astro itself, an integration or the adapter in
 * astro.config, imported by a config file, imported by the site's code or its styles, or run by a package.json
 * script. None found never means unused.
 */
export type PackageUse = (typeof PACKAGE_USES)[number];

export type PackageWarning =
  | { readonly kind: 'not-installed' }
  /** What is installed does not meet what package.json asks for. */
  | { readonly kind: 'mismatch'; readonly installed: string }
  | { readonly kind: 'peer-missing'; readonly peer: string; readonly range: string }
  | { readonly kind: 'peer-mismatch'; readonly peer: string; readonly range: string; readonly installed: string }
  /** The package says it needs another Node.js than this computer has. */
  | { readonly kind: 'node'; readonly range: string };

export type LatestState =
  | { readonly kind: 'not-checked' }
  /** Not from the public registry (a local, Git or workspace package): never sent anywhere. */
  | { readonly kind: 'private' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'checked'; readonly version: string; readonly update: UpdateKind; readonly deprecated: boolean };

export const ADVISORY_SEVERITIES = ['low', 'moderate', 'high', 'critical'] as const;
export type AdvisorySeverity = (typeof ADVISORY_SEVERITIES)[number];

/** One warning from npm's advisory service, shown as it is (English) and labelled so. */
export interface Advisory {
  readonly id: number;
  readonly package: string;
  readonly version: string;
  readonly title: string;
  readonly severity: AdvisorySeverity;
  /** The versions it affects, as the service writes them. */
  readonly range: string;
  /** A direct package of the project, or one a direct package pulls in. */
  readonly direct: boolean;
  /** Known when the newest version is outside the affected range; undefined when no newest version is known. */
  readonly fixKnown: boolean | undefined;
}

export const PART_KINDS = ['subpath', 'binding', 'plugin'] as const;
/**
 * How a part of a package is used: imported by a subpath (`gsap/SplitText`), imported by name (`{ gsap }`,
 * `SplitText`), or registered as a plugin (`gsap.registerPlugin(SplitText)`).
 */
export type PartKind = (typeof PART_KINDS)[number];

/**
 * Where in a file a package (or one of its parts) is named: the 1-based line and column of the import's specifier, the
 * imported name, or the script's command word. Opening a "Used in" row reveals it and puts the cursor there.
 */
export interface UseSpot {
  readonly line: number;
  readonly column: number;
}

/** One project file a package or a part is found in, with the places in it, in order (the first few: spotsPerFileMax). */
export interface UseFile {
  /** Project-relative, with `/` separators. */
  readonly path: string;
  /** Empty when the file says the name somewhere Stacki does not point at (a config read as a tree). */
  readonly spots: readonly UseSpot[];
}

/** One part of a package the project's code imports, read from the files and never by running them. */
export interface PackagePart {
  readonly name: string;
  readonly kind: PartKind;
  /** Project files that use it, in the order found. */
  readonly files: readonly UseFile[];
  readonly filesMore: number;
  /** A subpath the installed version does not ship (its `exports` or its files say so); never a licence claim. */
  readonly missing: boolean;
}

export interface PackageRow {
  readonly name: string;
  readonly section: PackageSection;
  /** What package.json asks for, as written. */
  readonly wanted: string;
  /** What is installed, read from node_modules, else the lockfile; undefined when neither has it. */
  readonly installed: string | undefined;
  readonly source: PackageSource;
  readonly group: PackageGroup;
  readonly glossary: GlossaryId | undefined;
  /** The package's own description (installed files, or the registry once checked), untranslated. */
  readonly description: string | undefined;
  readonly uses: readonly PackageUse[];
  readonly useFiles: readonly UseFile[];
  readonly useFilesMore: number;
  /** What of the package the project imports, most used first; empty when only the package itself is imported. */
  readonly parts: readonly PackagePart[];
  readonly warnings: readonly PackageWarning[];
  readonly latest: LatestState;
  /** An Astro integration: Stacki's own list, or the package says so. */
  readonly integration: boolean;
}

export const CHANGE_BLOCKS = [
  'no-manifest',
  'manifest-unreadable',
  'other-manager',
  'no-lockfile',
  'lock-conflict',
  'lock-unreadable',
  'lock-binary',
  'workspace',
  'not-installed',
  'tool-missing',
  'tool-old',
] as const;
/** Why the screen offers no changes, whatever the person's role (plan 4.3: npm, pnpm and Bun with a lockfile). */
export type ChangeBlock = (typeof CHANGE_BLOCKS)[number];

export const PACKAGE_FILES_STATES = ['clean', 'changed', 'no-history'] as const;
/** package.json and the lockfile against saved history: changes need `clean` (or no history at all). */
export type PackageFilesState = (typeof PACKAGE_FILES_STATES)[number];

export const LOCK_READS = ['read', 'partial', 'binary', 'unreadable', 'missing'] as const;
export type LockRead = (typeof LOCK_READS)[number];

export interface ManagerFacts {
  readonly manager: PackageManager;
  /** How it was found: package.json's `packageManager`, a lockfile, or neither (npm, the default). */
  readonly source: 'field' | 'lockfile' | 'none';
  /** The lockfile, relative to the project (`../../pnpm-lock.yaml` in a workspace). */
  readonly lockfile: string | undefined;
  readonly lockRead: LockRead;
  /** Other managers whose lockfiles are there too. */
  readonly conflicts: readonly PackageManager[];
  /** The project is a member of a workspace (a monorepo). */
  readonly workspace: boolean;
  /** Its packages are installed (a node_modules folder). */
  readonly installed: boolean;
  /** The manager's own version on this computer; undefined when it cannot be found. */
  readonly toolVersion: string | undefined;
}

export interface NodeFacts {
  /** Node.js on this computer, as the preview runs it; undefined when it cannot be found. */
  readonly installed: string | undefined;
  /** What the installed Astro says it needs (`engines.node`). */
  readonly astroNeeds: string | undefined;
}

export interface AstroFacts {
  readonly installed: string | undefined;
  readonly wanted: string | undefined;
  /** The newest published Astro, once updates were checked. */
  readonly latest: string | undefined;
}

export const CONSENT_STATES = ['unasked', 'allowed', 'declined'] as const;
/** Per project and per computer; a project file can never give it (plan 4.1). */
export type ConsentState = (typeof CONSENT_STATES)[number];
export type OnlineCheck = 'updates' | 'security';

export interface OnlineFacts {
  readonly updates: ConsentState;
  readonly security: ConsentState;
  /** When updates were last checked (milliseconds since 1970); undefined: never. */
  readonly updatesCheckedAt: number | undefined;
  readonly updatesFailed: boolean;
  readonly securityCheckedAt: number | undefined;
  readonly securityFailed: boolean;
  readonly advisories: readonly Advisory[];
  readonly advisoriesMore: number;
  /** Installed packages left out of the security check (private, or the lockfile could not place them). */
  readonly securitySkipped: number;
}

/** One package moved to one exact version, inside an "Update all" change. */
export interface PackageUpdate {
  readonly name: string;
  readonly version: string;
}

export type PackageChange =
  | { readonly kind: 'add'; readonly name: string; readonly version: string; readonly section: PackageSection; readonly integration: boolean }
  | { readonly kind: 'update'; readonly name: string; readonly version: string }
  /**
   * "Update all", as the person ticked it in its review: two or more packages in one run, so one save point, one
   * test build and one undo step cover them all, and a failure puts every one of them back.
   */
  | { readonly kind: 'update-many'; readonly updates: readonly PackageUpdate[] }
  | { readonly kind: 'remove'; readonly name: string };

/** Every package a change names, in the order the person chose them; never empty. */
export function changeNames(change: PackageChange): readonly string[] {
  switch (change.kind) {
    case 'add':
    case 'update':
    case 'remove':
      return [change.name];
    case 'update-many':
      return change.updates.map((update) => update.name);
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

export const JOB_PHASES = ['saving', 'installing', 'configuring', 'building', 'restoring', 'checking'] as const;
export type JobPhase = (typeof JOB_PHASES)[number];
export const JOB_KINDS = ['add', 'update', 'update-many', 'remove', 'undo', 'redo', 'keep'] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export type FailureReason = 'install-failed' | 'build-failed' | 'config-failed' | 'cancelled' | 'timeout' | 'save-failed';

export interface UntestedVersion {
  readonly name: string;
  readonly version: string;
}

export type JobOutcome =
  /** `failed`: the person kept it knowing that the site builds neither with nor without it. */
  | { readonly kind: 'kept'; readonly undo: string | undefined; readonly build: 'passed' | 'failed' }
  /** Everything was put back as it was; `buildBefore` says whether the site built without the change either. */
  | {
      readonly kind: 'restored';
      readonly reason: FailureReason;
      readonly buildBefore: 'passed' | 'failed' | 'not-checked';
      /** A version Stacki has not been tested with, in the change or the site: a likely cause, and said as no more than that. */
      readonly untested?: UntestedVersion;
    }
  /**
   * The site failed to build with the change and, once it was put back, without it too: both were really built. The
   * person is asked whether to keep the change; until `offer` is started with `keep`, the site is as it was before.
   */
  | { readonly kind: 'broken-before'; readonly offer: string; readonly error: 'same' | 'different' }
  /** Putting things back did not finish: the files named differ, and the person is shown what to run. */
  | { readonly kind: 'recovery'; readonly reason: FailureReason; readonly files: readonly string[] }
  | { readonly kind: 'reverted' };

export type PackageJob =
  | {
      readonly id: string;
      readonly kind: JobKind;
      /** The first package the run changes; `count` says how many it changes in all. */
      readonly name: string;
      readonly count: number;
      readonly state: 'running';
      readonly phase: JobPhase;
      readonly startedAt: number;
    }
  | {
      readonly id: string;
      readonly kind: JobKind;
      readonly name: string;
      readonly count: number;
      readonly state: 'finished';
      readonly outcome: JobOutcome;
      readonly startedAt: number;
    };

/** A test build that failed: the site with the change, or the site as it was, built once more after the put back. */
export interface FailedBuild {
  readonly site: 'changed' | 'unchanged';
  /** The error on its own, without the progress before it and the stack trace after it. */
  readonly error: string;
  /** The end of what the build printed. */
  readonly output: string;
}

export interface JobStatus {
  readonly job: PackageJob | undefined;
  /** The end of the run's output, for the output view. */
  readonly log: string;
  /** The run's failed test builds, in the order they ran: none, the changed site's, or both. */
  readonly failedBuilds: readonly FailedBuild[];
}

export interface PackagesState {
  /** package.json and the lockfile together: a change is refused if either moved since. */
  readonly revision: Digest;
  readonly manifest: 'read' | 'missing' | 'unreadable';
  readonly manager: ManagerFacts;
  readonly node: NodeFacts;
  readonly astro: AstroFacts;
  readonly packages: readonly PackageRow[];
  readonly packagesMore: number;
  /** Why changes are not offered; undefined when they are. */
  readonly block: ChangeBlock | undefined;
  readonly packageFiles: PackageFilesState;
  readonly online: OnlineFacts;
  /** The search for uses stopped at its bound: "No direct use found" is said more carefully. */
  readonly usesComplete: boolean;
  /** The adapter needs cloudflare.config.ts and the site still has only this Wrangler file: `cf` is what the new one imports. */
  readonly cloudflare: { readonly wranglerFile: string; readonly cfVersion: string } | undefined;
  /** Changes run on this host (Desktop); a host that only shows status (Studio) says false. */
  readonly canRun: boolean;
}

export interface SearchHit {
  readonly name: string;
  readonly version: string;
  readonly description: string | undefined;
  /** When the newest version was published, as the registry dates it (ISO 8601). */
  readonly published: string | undefined;
  readonly publisher: string | undefined;
  readonly maintainers: number;
  readonly downloadsWeekly: number | undefined;
  readonly license: string | undefined;
  readonly integration: boolean;
}

export interface PackageDetails {
  readonly name: string;
  readonly version: string;
  readonly description: string | undefined;
  readonly license: string | undefined;
  /** Size once unpacked, as the registry reports it. */
  readonly unpackedBytes: number | undefined;
  readonly maintainers: readonly string[];
  readonly maintainersCount: number;
  readonly published: string | undefined;
  /**
   * When the package was first published (ISO 8601), from the registry's full document for the name, which only
   * that document holds; undefined when it was not known or too large to read (a long history: never "very new").
   */
  readonly firstPublished: string | undefined;
  readonly downloadsWeekly: number | undefined;
  /** It runs a setup step of its own when installed (blocked unless allowed). */
  readonly installScripts: boolean;
  readonly deprecated: boolean;
  readonly integration: boolean;
  readonly nodeRange: string | undefined;
  readonly peers: readonly { readonly name: string; readonly range: string }[];
  /** The package's own website, an `https:` address; undefined when it names none or another kind. */
  readonly homepage: string | undefined;
  /** Where its source code lives, as an `https:` address (a `git+https:` or `github:` form is rewritten). */
  readonly repository: string | undefined;
  /**
   * The README's opening paragraph as plain text (headings, badges, images, HTML and code left out), bounded by
   * readmeCharsMax; undefined when the registry's document has none or was too large to read.
   */
  readonly readme: string | undefined;
}

/** Something to know before a change runs, said in its review. A change with a notice never runs without that review. */
export type PlanNotice =
  | {
      /** The change goes to a major version Stacki has not been tested with. */
      readonly kind: 'untested-version';
      readonly name: string;
      readonly version: string;
      /** The newest major version it was tested with. */
      readonly tested: string;
    }
  | {
      /** The new @astrojs/cloudflare reads cloudflare.config.ts; the change makes it from `source`, the Wrangler file. */
      readonly kind: 'cloudflare-config';
      readonly source: string;
      /** Settings of `source` the new file does not have. */
      readonly left: readonly LeftSetting[];
    }
  | {
      /** The same, but the file could not be made: `unreadable` when `source` is not valid, `failed` when the tool was not to be had. */
      readonly kind: 'cloudflare-config-failed';
      readonly source: string;
      readonly reason: 'unreadable' | 'failed';
    };

export interface PackagesPlan {
  /** Names the plan; a start must name the plan it was shown. */
  readonly digest: Digest;
  readonly change: PackageChange;
  /** What the package manager is asked to install or remove, `name@version` each. */
  readonly targets: readonly string[];
  /** The exact command, as it will run. */
  readonly command: string;
  /** package.json as the change will leave it, and astro.config when an integration is switched on. */
  readonly files: readonly ChangePreview[];
  readonly major: boolean;
  /** `added`: switched on in astro.config; `code`: astro.config cannot be safely extended, `snippet` shows how. */
  readonly integration: 'none' | 'added' | 'code';
  readonly snippet: string | undefined;
  readonly notices: readonly PlanNotice[];
  /** Earlier unsaved work is saved first as one commit (`will-save`), or there is none (`clean`) or no history. */
  readonly savePoint: 'will-save' | 'clean' | 'no-history';
  /** Uses found, for a removal: removing a package something still uses breaks the build. */
  readonly uses: readonly PackageUse[];
  readonly useFiles: readonly string[];
}

export const PACKAGES_ERROR_CODES = [
  'changed',
  'invalid',
  'blocked',
  'needs-permission',
  'busy',
  'package-files-changed',
  'not-found',
  'in-use',
  'offline',
  'registry',
  'consent-needed',
  'undo-gone',
  'filesystem',
] as const;
export type PackagesErrorCode = (typeof PACKAGES_ERROR_CODES)[number];

export interface PackagesError {
  readonly code: PackagesErrorCode;
}

export type PackagesResult<T> = Result<T, PackagesError>;

export type ScriptsChoice = 'blocked' | 'allowed';

export interface PackagesChangeRequest {
  readonly revision: Digest;
  readonly change: PackageChange;
  readonly scripts: ScriptsChoice;
}

export type PackagesStartRequest =
  | { readonly kind: 'change'; readonly request: PackagesChangeRequest; readonly plan: Digest }
  | { readonly kind: 'revert'; readonly token: string; readonly direction: 'undo' | 'redo' }
  /** Keeps a change the person was asked about (`broken-before`); a cancel says no. */
  | { readonly kind: 'keep'; readonly token: string };

// ---------------------------------------------------------------------------
// Request parsers
// ---------------------------------------------------------------------------

function oneOf<const T extends readonly string[]>(values: T, input: unknown, what: string): T[number] {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error(`Unknown ${what}`);
  }
  return found;
}

export function parsePackageSection(input: unknown): PackageSection {
  return oneOf(PACKAGE_SECTIONS, input, 'package section');
}

/** "Update all"'s list: two or more packages, as many as the project has, each named once, each to an exact version. */
function parsePackageUpdates(input: unknown): readonly PackageUpdate[] {
  if (!Array.isArray(input)) {
    throw new Error('Update all names a list of packages');
  }
  const items: readonly unknown[] = input;
  if (items.length < 2 || items.length > PACKAGES_LIMITS.updateNamesMax) {
    throw new Error('Update all names two or more packages');
  }
  const updates = items.map((item) => {
    const entry = record(item);
    return { name: packageName(entry['name']), version: exactVersion(entry['version']) };
  });
  if (new Set(updates.map((update) => update.name)).size !== updates.length) {
    throw new Error('Update all names each package once');
  }
  return updates;
}

export function parsePackageChange(input: unknown): PackageChange {
  const value = record(input);
  const kind = oneOf(['add', 'update', 'update-many', 'remove'] as const, value['kind'], 'change');
  if (kind === 'update-many') {
    return { kind, updates: parsePackageUpdates(value['updates']) };
  }
  const name = packageName(value['name']);
  switch (kind) {
    case 'add':
      return {
        kind,
        name,
        version: exactVersion(value['version']),
        section: parsePackageSection(value['section']),
        integration: boolean(value['integration']),
      };
    case 'update':
      return { kind, name, version: exactVersion(value['version']) };
    case 'remove':
      return { kind, name };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function parsePackagesChangeRequest(input: unknown): PackagesChangeRequest {
  const value = record(input);
  return {
    revision: digest(value['revision']),
    change: parsePackageChange(value['change']),
    scripts: oneOf(['blocked', 'allowed'] as const, value['scripts'], 'scripts choice'),
  };
}

export function parseUndoToken(input: unknown): string {
  const token = text(input);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(token)) {
    throw new Error('Unknown undo step');
  }
  return token;
}

export function parsePackagesStartRequest(input: unknown): PackagesStartRequest {
  const value = record(input);
  const kind = oneOf(['change', 'revert', 'keep'] as const, value['kind'], 'start');
  if (kind === 'change') {
    return { kind, request: parsePackagesChangeRequest(value['request']), plan: digest(value['plan']) };
  }
  if (kind === 'keep') {
    return { kind, token: parseUndoToken(value['token']) };
  }
  return { kind, token: parseUndoToken(value['token']), direction: oneOf(['undo', 'redo'] as const, value['direction'], 'direction') };
}

export function parsePackagesConsentRequest(input: unknown): { readonly check: OnlineCheck; readonly allow: boolean } {
  const value = record(input);
  return { check: oneOf(['updates', 'security'] as const, value['check'], 'check'), allow: boolean(value['allow']) };
}

export function parsePackagesSearchRequest(input: unknown): { readonly text: string } {
  const value = record(input);
  const query = text(value['text']).trim();
  if (query.length === 0 || query.length > PACKAGES_LIMITS.searchCharsMax) {
    throw new Error('A search is 1 to 120 characters');
  }
  return { text: query };
}

export function parsePackagesDetailsRequest(input: unknown): { readonly name: string } {
  return { name: packageName(record(input)['name']) };
}

/** What the registry says about a search result once looked up: for now, whether its newest version is deprecated. */
export interface PackageFlag {
  readonly name: string;
  readonly deprecated: boolean;
}

/** The search results on screen to look up: names only, at most one search page, no repeats. */
export function parsePackagesFlagsRequest(input: unknown): { readonly names: readonly string[] } {
  const value = record(input)['names'];
  if (!Array.isArray(value)) {
    throw new Error('Flags are asked for a list of names');
  }
  const items: readonly unknown[] = value;
  if (items.length === 0 || items.length > PACKAGES_LIMITS.searchResultsMax) {
    throw new Error('Flags are asked for 1 to 20 names');
  }
  const names = items.map(packageName);
  if (new Set(names).size !== names.length) {
    throw new Error('Each name is asked for once');
  }
  return { names };
}
