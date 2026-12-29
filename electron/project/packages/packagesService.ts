// The Packages screen's one service, called by Desktop's IPC handlers. It describes the project's packages and
// health from its files (offline), adds what the public registry said when the person allowed asking, searches and
// describes a package to add, plans one change at a time and runs it in the background (packageRun.ts), and undoes
// it. It holds the permission rule: looking needs the Packages permission; planning, running and undoing a change
// also need Code, because a change rewrites package.json, the lockfile and sometimes astro.config. Desktop gives
// its own person every permission and its screen offers only what a previewed role allows; a host that serves
// others passes theirs.
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import type { PackageManager } from '../../../shared/properties/packageManager';
import {
  changeNames,
  type Advisory,
  type JobOutcome,
  type JobStatus,
  type LatestState,
  type OnlineCheck,
  type PackageDetails,
  type PackageFlag,
  type PackageRow,
  type PackagesChangeRequest,
  type PackagesPlan,
  type PackagesResult,
  type PackagesStartRequest,
  type PackagesState,
  type SearchHit,
} from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { updateKindOf, versionMeets } from '../../../shared/properties/packages/semver';
import { convertWranglerConfig } from '../cloudflare/convertConfig';
import { unmovedWranglerFile, untestedAdapter } from '../cloudflare/siteVersion';
import { CF_PIN } from '../publishToolInstall';
import { clearTestBuilds } from './buildFolder';
import { planChange, type PlannedChange } from './packageChange';
import { PackageJobs } from './packageJobs';
import { KeepOffers } from './keepOffers';
import { PackageUndoStore, runChange, runKeep, runRevert } from './packageRun';
import type { PackagesHostDeps } from './packagesHost';
import { EMPTY_RECORD, type LatestRecord, type OnlineRecord } from './packagesMemory';
import { changeBlockOf, readProjectPackages, type ProjectRead } from './projectPackages';
import { REGISTRY_LIMITS, RegistryClient } from './registryClient';
import { changedSince, type InstallerContext } from './packageInstaller';

export interface PackagesCaller {
  readonly packages: boolean;
  readonly code: boolean;
}

/** How long a tool's version is trusted before it is asked again (an install of Node.js mid-session shows). */
const TOOL_VERSION_MS = 30_000;

interface Described {
  readonly state: PackagesState;
  readonly read: ProjectRead;
}

function latestOf(row: PackageRow, record: OnlineRecord): LatestState {
  if (row.source !== 'registry') {
    return { kind: 'private' };
  }
  if (record.updates !== 'allowed' || record.updatesCheckedAt === undefined) {
    return { kind: 'not-checked' };
  }
  const found = record.latest.get(row.name);
  if (found === undefined) {
    return { kind: 'failed' };
  }
  return {
    kind: 'checked',
    version: found.version,
    update: row.installed === undefined ? 'unknown' : updateKindOf(row.installed, found.version),
    deprecated: found.deprecated,
  };
}

/** A change that did not work out, with the untested version that may be why: one it brought, or the site's own adapter. */
function withUntested(root: string, plan: PackagesPlan, outcome: JobOutcome): JobOutcome {
  if (outcome.kind !== 'restored' || (outcome.reason !== 'build-failed' && outcome.reason !== 'config-failed')) {
    return outcome;
  }
  const notice = plan.notices.find((each) => each.kind === 'untested-version');
  const untested = notice === undefined ? untestedAdapter(root) : { name: notice.name, version: notice.version };
  return untested === undefined ? outcome : { ...outcome, untested };
}

export class PackagesService {
  private readonly jobs: PackageJobs;
  private readonly undo = new PackageUndoStore();
  private readonly offers = new KeepOffers();
  private readonly registry: RegistryClient;
  private readonly versions = new Map<string, { readonly at: number; readonly version: string | undefined }>();

  constructor(private readonly deps: PackagesHostDeps) {
    this.jobs = new PackageJobs(deps.now);
    this.registry = new RegistryClient(deps.fetch);
  }

  private async toolVersion(key: string, ask: () => Promise<string | undefined>): Promise<string | undefined> {
    const cached = this.versions.get(key);
    if (cached !== undefined && this.deps.now() - cached.at < TOOL_VERSION_MS) {
      return cached.version;
    }
    const version = await ask();
    this.versions.set(key, { at: this.deps.now(), version });
    return version;
  }

  private managerVersion(manager: PackageManager): Promise<string | undefined> {
    return this.toolVersion(`manager:${manager}`, () => this.deps.managerVersion(manager));
  }

  private async describe(root: string): Promise<Described> {
    const nodeVersion = await this.toolVersion('node', this.deps.nodeVersion);
    const read = readProjectPackages(root, { nodeVersion, ...(this.deps.homePath === undefined ? {} : { homePath: this.deps.homePath }) });
    const toolVersion = await this.managerVersion(read.manager.manager);
    const record = this.deps.memory.read(root);
    const files = ['package.json', ...(read.manager.lockfile !== undefined && !read.manager.lockfile.startsWith('../') ? [read.manager.lockfile] : [])];
    const packageFiles = read.manifest.kind === 'read' ? await this.deps.history.packageFiles(root, files) : 'no-history';
    const packages = read.rows.map((row) => ({
      ...row,
      latest: latestOf(row, record),
      description: row.description ?? (record.updates === 'allowed' ? record.latest.get(row.name)?.description : undefined),
    }));
    const unmoved = unmovedWranglerFile(root);
    const state: PackagesState = {
      revision: read.revision,
      manifest: read.manifest.kind,
      manager: { ...read.manager, toolVersion },
      node: { installed: nodeVersion, astroNeeds: read.astroNeeds },
      astro: {
        installed: read.astroInstalled,
        wanted: read.manifest.kind === 'read' ? (read.manifest.value.dependencies.get('astro') ?? read.manifest.value.devDependencies.get('astro')) : undefined,
        latest: record.updates === 'allowed' ? record.latest.get('astro')?.version : undefined,
      },
      packages,
      packagesMore: read.rowsMore,
      block: changeBlockOf(read, toolVersion),
      packageFiles,
      online: {
        updates: record.updates,
        security: record.security,
        updatesCheckedAt: record.updates === 'allowed' ? record.updatesCheckedAt : undefined,
        updatesFailed: record.updates === 'allowed' && record.updatesFailed,
        securityCheckedAt: record.security === 'allowed' ? record.securityCheckedAt : undefined,
        securityFailed: record.security === 'allowed' && record.securityFailed,
        advisories: record.security === 'allowed' ? record.advisories : [],
        advisoriesMore: record.security === 'allowed' ? record.advisoriesMore : 0,
        securitySkipped: record.security === 'allowed' ? record.securitySkipped : 0,
      },
      usesComplete: read.usesComplete,
      cloudflare: unmoved === undefined ? undefined : { wranglerFile: unmoved, cfVersion: CF_PIN.version },
      canRun: true,
    };
    return { state, read };
  }

  async read(root: string, caller: PackagesCaller): Promise<PackagesResult<PackagesState>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    if (!this.jobs.busy()) {
      clearTestBuilds(root); // Left by a Stacki that ended in the middle of one.
    }
    return ok((await this.describe(root)).state);
  }

  /** Allows or stops one online check for this project on this computer; stopping forgets what it found. */
  async consent(
    root: string,
    request: { readonly check: OnlineCheck; readonly allow: boolean },
    caller: PackagesCaller,
  ): Promise<PackagesResult<PackagesState>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    const record = this.deps.memory.read(root);
    const state = request.allow ? 'allowed' : 'declined';
    const next: OnlineRecord =
      request.check === 'updates'
        ? { ...record, updates: state, ...(request.allow ? {} : { updatesCheckedAt: undefined, updatesFailed: false, latest: EMPTY_RECORD.latest }) }
        : {
            ...record,
            security: state,
            ...(request.allow ? {} : { securityCheckedAt: undefined, securityFailed: false, advisories: [], advisoriesMore: 0, securitySkipped: 0 }),
          };
    this.deps.memory.write(root, next);
    return ok((await this.describe(root)).state);
  }

  private async checkUpdates(read: ProjectRead, record: OnlineRecord): Promise<OnlineRecord> {
    const names = [...new Set(['astro', ...read.rows.filter((row) => row.source === 'registry').map((row) => row.name)])].slice(
      0,
      PACKAGES_LIMITS.latestChecksMax,
    );
    const answers = await this.registry.latestMany(names, REGISTRY_LIMITS.checkMsMax, this.deps.now);
    const latest = new Map<string, LatestRecord>();
    for (const [name, manifest] of answers.found) {
      latest.set(name, { version: manifest.version, deprecated: manifest.deprecated, description: manifest.description });
    }
    const failed = answers.found.size === 0 && names.length > 0;
    return { ...record, updatesCheckedAt: failed ? record.updatesCheckedAt : this.deps.now(), updatesFailed: failed, latest: failed ? record.latest : latest };
  }

  private async checkSecurity(read: ProjectRead, record: OnlineRecord): Promise<OnlineRecord> {
    const lock = read.lock;
    if (lock?.kind !== 'read') {
      return { ...record, securityFailed: true };
    }
    const asked = new Map<string, string[]>();
    let sent = 0;
    for (const locked of lock.all) {
      if (locked.registry && sent < PACKAGES_LIMITS.advisoryPackagesMax) {
        asked.set(locked.name, [...(asked.get(locked.name) ?? []), locked.version]);
        sent += 1;
      }
    }
    const skipped = lock.all.length - sent + (lock.complete ? 0 : 1);
    const reply = await this.registry.advisories(asked);
    if (!reply.ok) {
      return { ...record, securityFailed: true };
    }
    const advisories: Advisory[] = [];
    let more = 0;
    const directNames = new Set(read.rows.map((row) => row.name));
    for (const [name, found] of reply.value) {
      for (const version of asked.get(name) ?? []) {
        for (const advisory of found) {
          if (versionMeets(version, advisory.range) === false) {
            continue;
          }
          if (advisories.length >= PACKAGES_LIMITS.advisoriesMax) {
            more += 1;
            continue;
          }
          const newest = record.latest.get(name)?.version;
          const fixed = newest === undefined ? undefined : versionMeets(newest, advisory.range);
          advisories.push({
            id: advisory.id,
            package: name,
            version,
            title: advisory.title,
            severity: advisory.severity,
            range: advisory.range,
            direct: directNames.has(name) && lock.direct.get(name) === version,
            fixKnown: fixed === undefined ? undefined : !fixed,
          });
        }
      }
    }
    return { ...record, securityCheckedAt: this.deps.now(), securityFailed: false, advisories, advisoriesMore: more, securitySkipped: Math.max(0, skipped) };
  }

  /** Runs the online checks the person allowed for this project; nothing is sent for one not allowed. */
  async check(root: string, caller: PackagesCaller): Promise<PackagesResult<PackagesState>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    let record = this.deps.memory.read(root);
    if (record.updates !== 'allowed' && record.security !== 'allowed') {
      return err({ code: 'consent-needed' });
    }
    const { read } = await this.describe(root);
    if (record.updates === 'allowed') {
      record = await this.checkUpdates(read, record);
    }
    if (record.security === 'allowed') {
      record = await this.checkSecurity(read, record);
    }
    this.deps.memory.write(root, record);
    return ok((await this.describe(root)).state);
  }

  async search(root: string, request: { readonly text: string }, caller: PackagesCaller): Promise<PackagesResult<readonly SearchHit[]>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    if (this.deps.memory.read(root).updates !== 'allowed') {
      return err({ code: 'consent-needed' });
    }
    const found = await this.registry.search(request.text);
    return found.ok ? ok(found.value) : err({ code: found.error });
  }

  /** Whether each search result on screen is deprecated, looked up a few at a time within a short bound. */
  async flags(root: string, request: { readonly names: readonly string[] }, caller: PackagesCaller): Promise<PackagesResult<readonly PackageFlag[]>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    if (this.deps.memory.read(root).updates !== 'allowed') {
      return err({ code: 'consent-needed' });
    }
    const answers = await this.registry.latestMany(request.names, PACKAGES_LIMITS.flagsMsMax, this.deps.now);
    if (answers.offline) {
      return err({ code: 'offline' });
    }
    const flags = request.names.flatMap((name) => {
      const manifest = answers.found.get(name);
      return manifest === undefined ? [] : [{ name, deprecated: manifest.deprecated }];
    });
    assert(flags.length <= request.names.length, 'flags: one answer per name at most');
    return ok(flags);
  }

  async details(root: string, request: { readonly name: string }, caller: PackagesCaller): Promise<PackagesResult<PackageDetails>> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    if (this.deps.memory.read(root).updates !== 'allowed') {
      return err({ code: 'consent-needed' });
    }
    const [latest, hits, downloads, created] = await Promise.all([
      this.registry.latest(request.name),
      this.registry.search(request.name),
      this.registry.weeklyDownloads(request.name),
      this.registry.packument(request.name, this.deps.now()),
    ]);
    if (!latest.ok) {
      return err({ code: latest.error });
    }
    const hit = hits.ok ? hits.value.find((each) => each.name === request.name) : undefined;
    const manifest = latest.value;
    return ok({
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      license: manifest.license,
      unpackedBytes: manifest.unpackedBytes,
      maintainers: manifest.maintainers,
      maintainersCount: manifest.maintainersCount,
      published: hit?.version === manifest.version ? hit.published : undefined,
      firstPublished: created.ok ? created.value.created : undefined,
      downloadsWeekly: downloads.ok ? downloads.value : hit?.downloadsWeekly,
      installScripts: manifest.installScripts,
      deprecated: manifest.deprecated,
      integration: manifest.integration,
      nodeRange: manifest.nodeRange,
      peers: manifest.peers,
      homepage: manifest.homepage,
      repository: manifest.repository,
      readme: created.ok ? created.value.readme : undefined,
    });
  }

  private async planFor(
    root: string,
    request: PackagesChangeRequest,
    caller: PackagesCaller,
  ): Promise<PackagesResult<{ readonly planned: PlannedChange; readonly read: ProjectRead; readonly unsaved: boolean | undefined }>> {
    if (!caller.packages || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const { state, read } = await this.describe(root);
    if (state.block !== undefined || !state.canRun) {
      return err({ code: 'blocked' });
    }
    if (state.revision !== request.revision) {
      return err({ code: 'changed' });
    }
    if (state.packageFiles === 'changed') {
      return err({ code: 'package-files-changed' });
    }
    const unsaved = state.packageFiles === 'no-history' ? undefined : await this.deps.history.unsaved(root);
    const planned = await planChange(read, request, {
      unsaved,
      homePath: this.deps.homePath,
      packageManagerField: read.manifest.kind === 'read' ? read.manifest.value.packageManager : undefined,
      convertCloudflare: this.deps.convertCloudflare ?? convertWranglerConfig,
    });
    return planned.ok ? ok({ planned: planned.value, read, unsaved }) : planned;
  }

  async plan(root: string, request: PackagesChangeRequest, caller: PackagesCaller): Promise<PackagesResult<PackagesPlan>> {
    const planned = await this.planFor(root, request, caller);
    return planned.ok ? ok(planned.value.planned.plan) : planned;
  }

  /** Starts a reviewed change, or an undo or redo, in the background; the screen follows it with `job`. */
  async start(root: string, request: PackagesStartRequest, caller: PackagesCaller): Promise<PackagesResult<{ readonly id: string }>> {
    if (!caller.packages || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    if (this.jobs.busy()) {
      return err({ code: 'busy' });
    }
    if (request.kind === 'revert') {
      const step = this.undo.get(request.token);
      if (step === undefined || step.root !== root) {
        return err({ code: 'undo-gone' });
      }
      this.offers.close(root);
      const id = this.jobs.start(root, request.direction, { name: step.name, count: step.count }, (control) =>
        runRevert(step, request.direction, this.deps, control),
      );
      return id === undefined ? err({ code: 'busy' }) : ok({ id });
    }
    if (request.kind === 'keep') {
      return this.keep(root, request.token);
    }
    const planned = await this.planFor(root, request.request, caller);
    if (!planned.ok) {
      return planned;
    }
    if (planned.value.planned.plan.digest !== request.plan) {
      return err({ code: 'changed' });
    }
    const { read, unsaved } = planned.value;
    const installer: Omit<InstallerContext, 'onLog'> = {
      root,
      manager: read.manager.manager,
      run: this.deps.run,
      ...(this.deps.homePath === undefined ? {} : { homePath: this.deps.homePath }),
      packageManagerField: read.manifest.kind === 'read' ? read.manifest.value.packageManager : undefined,
      reviewedManifest: planned.value.planned.reviewedManifest,
    };
    const change = request.request.change;
    const names = changeNames(change);
    const first = names[0];
    assert(first !== undefined, 'start: a change names a package');
    this.offers.close(root); // A new change is an answer to an open question about an earlier one.
    const id = this.jobs.start(root, change.kind, { name: first, count: names.length }, (control) =>
      runChange(planned.value.planned, { installer, unsaved, deps: this.deps, undo: this.undo, offers: this.offers }, control).then((outcome) =>
        withUntested(root, planned.value.planned.plan, outcome),
      ),
    );
    assert(id !== undefined || this.jobs.busy(), 'A start is refused only while another run is out');
    return id === undefined ? err({ code: 'busy' }) : ok({ id });
  }

  /** Makes the change again that the person was asked about, while the package files are still as they were then. */
  private async keep(root: string, token: string): Promise<PackagesResult<{ readonly id: string }>> {
    const offer = this.offers.get(root);
    if (offer?.token !== token) {
      return err({ code: 'undo-gone' });
    }
    if (changedSince(offer.before).length > 0) {
      this.offers.close(root);
      return err({ code: 'changed' });
    }
    const unsaved = await this.deps.history.unsaved(root); // The site may have been edited since the question.
    if (this.offers.get(root) !== offer) {
      return err({ code: 'undo-gone' }); // Answered with no while history was read.
    }
    const names = changeNames(offer.planned.plan.change);
    const first = names[0];
    assert(first !== undefined, 'keep: a change names a package');
    const id = this.jobs.start(root, 'keep', { name: first, count: names.length }, (control) =>
      runKeep(offer, { installer: offer.installer, unsaved, deps: this.deps, undo: this.undo, offers: this.offers }, control),
    );
    if (id === undefined) {
      return err({ code: 'busy' });
    }
    this.offers.close(root);
    return ok({ id });
  }

  job(root: string, caller: PackagesCaller): PackagesResult<JobStatus> {
    if (!caller.packages) {
      return err({ code: 'needs-permission' });
    }
    const status = this.jobs.status(root);
    const job = status.job;
    if (job?.state !== 'finished' || job.outcome.kind !== 'broken-before') {
      return ok(status);
    }
    if (job.outcome.offer === this.offers.get(root)?.token) {
      return ok(status);
    }
    // The question was answered or is out of date: what remains is that everything was put back.
    return ok({ ...status, job: { ...job, outcome: { kind: 'restored', reason: 'build-failed', buildBefore: 'failed' } } });
  }

  /** Stops the run that is out, or answers an open question with no: either way everything stays, or goes, back. */
  cancel(root: string, caller: PackagesCaller): PackagesResult<{ readonly cancelled: true }> {
    if (!caller.packages || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    this.offers.close(root);
    this.jobs.cancel(root);
    return ok({ cancelled: true });
  }

  /** Resolves when no run is out (tests, shutdown). */
  idle(): Promise<void> {
    return this.jobs.idle();
  }
}
