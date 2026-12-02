// The robots.txt and sitemap editors' one service, called by Desktop's IPC handlers and by hosted Studio's
// routes, so both describe a project and write to it the same way. It holds the rule that keeps the visual
// editors safe for people without code permission: such a request can only make a structured change to a data
// file (a public robots.txt or sitemap, or the sitemap settings file) or create one. Reading source, saving
// source, adding a package and changing astro.config all need code permission, checked here.
import { createHash } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { err, ok, type Result } from '../../../shared/core/result';
import {
  setupNeedsCode,
  type SeoChanged,
  type SeoChangeRequest,
  type SeoCodeFile,
  type SeoReadRequest,
  type SeoPlanned,
  type SeoResult,
  type SeoRevertRequest,
  type SeoSaveRequest,
  type SeoSetupRequest,
  type SeoSourceText,
  type SeoState,
  type SeoTarget,
  type SitemapDetection,
} from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { parseRobots } from '../../../shared/properties/seo/robots/robotsDocument';
import { parseSitemapSettings } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { parseSitemapFile } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { syntaxErrorsIn } from '../astroConfig/configAst';
import { describeRobots, sitemapDetection, type RobotsDescription } from './robotsState';
import { describeSitemap, type SitemapDescription } from './sitemapState';
import { readSiteModel, type SiteModel } from './siteModel';
import { planRobotsChange, planSitemapChange } from './seoChange';
import { planSetup } from './seoSetup';
import { projectPath, readProjectFile, textDigest, writeProjectFile, type SeoFileChange } from './seoFiles';
import { inverted, SeoUndoStore, UnreadableFileError, writeStep, type SeoFilePort } from './seoStore';

export interface SeoHost {
  /** Reads and writes for hosts that also hold files in memory; plain project files when absent. */
  readonly port?: (root: string) => SeoFilePort;
  /** Whether this host can save a file. Hosted Studio cannot save what publishing leaves out. */
  readonly canSave: (file: string) => boolean;
  /** Adds a package with the project's own package manager, leaving the project as it was if it fails. */
  readonly install?: ((root: string, name: string) => Promise<Result<void, string>>) | undefined;
}

export interface SeoCaller {
  /** The person may read and edit code, add packages and change astro.config. */
  readonly code: boolean;
}

export function projectFilePort(root: string): SeoFilePort {
  return {
    read: (file) => {
      const read = readProjectFile(root, file);
      if (read.kind === 'unreadable') {
        return Promise.reject(new UnreadableFileError(file));
      }
      return Promise.resolve(read.kind === 'text' ? read.text : undefined);
    },
    write: (file, text) => {
      writeProjectFile(root, file, text);
      return Promise.resolve();
    },
  };
}

type Description =
  | {
      readonly target: 'robots';
      readonly model: SiteModel;
      readonly robots: RobotsDescription;
      readonly detected: SitemapDetection;
      readonly revision: Digest;
    }
  | { readonly target: 'sitemap'; readonly model: SiteModel; readonly sitemap: SitemapDescription; readonly revision: Digest };

// Everything a change rests on: the config, and each file the description lists.
function revisionOf(model: SiteModel, files: readonly string[]): Digest {
  const hash = createHash('sha256').update(model.configText ?? '');
  for (const file of [...new Set(files)].sort()) {
    const read = readProjectFile(model.root, file);
    hash.update(`\0${file}\0${read.kind === 'text' ? read.text : read.kind}`);
  }
  return toDigest(hash.digest('hex'));
}

function describe(root: string, target: SeoTarget, file: string | undefined): Description {
  const model = readSiteModel(root);
  if (target === 'robots') {
    const robots = describeRobots(model);
    const sitemap = describeSitemap(model, undefined);
    return { target, model, robots, detected: sitemapDetection(model, sitemap), revision: revisionOf(model, robots.codeFiles) };
  }
  const sitemap = describeSitemap(model, file);
  return { target, model, sitemap, revision: revisionOf(model, sitemap.codeFiles) };
}

export class SeoService {
  private readonly undo = new SeoUndoStore();
  // One write at a time: two requests must not both pass the same "unchanged" check.
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: SeoHost) {}

  private port(root: string): SeoFilePort {
    return this.host.port?.(root) ?? projectFilePort(root);
  }

  private serial<T>(work: () => Promise<SeoResult<T>>): Promise<SeoResult<T>> {
    const run = (): Promise<SeoResult<T>> =>
      work().catch((failure: unknown) => {
        if (failure instanceof UnreadableFileError) {
          return err({ code: 'unreadable' });
        }
        throw failure;
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private codeFiles(files: readonly string[]): readonly SeoCodeFile[] {
    return files.map((file) => ({ file, writable: this.host.canSave(file) }));
  }

  read(root: string, request: SeoReadRequest): SeoState {
    const found = describe(root, request.target, request.file);
    const { model } = found;
    const part = found.target === 'robots' ? found.robots : found.sitemap;
    // A setup that changes the config is offered only where the host can save it.
    const setups = part.setups.filter((setup) => !setupNeedsCode(setup) || this.host.canSave(model.configFile ?? 'astro.config.mjs'));
    const shared = {
      revision: found.revision,
      site: model.site,
      base: model.base,
      sources: part.sources,
      notes: part.notes,
      pages: model.pages,
      setups,
      codeFiles: this.codeFiles(part.codeFiles),
    };
    return found.target === 'robots'
      ? { ...shared, target: 'robots', view: found.robots.view, sitemap: found.detected }
      : { ...shared, target: 'sitemap', view: found.sitemap.view, lastBuild: found.sitemap.lastBuild };
  }

  // The one path to disk. A change outside the data files is a code change, whoever asked and however.
  private async commit(
    root: string,
    target: SeoTarget,
    step: { readonly changes: readonly SeoFileChange[]; readonly dataFiles: readonly string[]; readonly caller: SeoCaller; readonly shown: string | undefined },
  ): Promise<SeoResult<SeoChanged>> {
    const changes = step.changes.filter((change) => change.before !== change.after);
    if (changes.length === 0) {
      return ok({ state: this.read(root, { target, file: step.shown }), undo: undefined, planned: undefined });
    }
    const needsCode = changes.some((change) => !step.dataFiles.includes(change.file));
    if (needsCode && !step.caller.code) {
      return err({ code: 'needs-code' });
    }
    if (changes.some((change) => !this.host.canSave(change.file) || projectPath(root, change.file) === undefined)) {
      return err({ code: 'config-desktop' });
    }
    const written = await writeStep(this.port(root), changes);
    if (!written.ok) {
      return written;
    }
    const undo = this.undo.record({ root, target, changes, needsCode });
    return ok({ state: this.read(root, { target, file: step.shown }), undo, planned: undefined });
  }

  change(root: string, request: SeoChangeRequest, caller: SeoCaller): Promise<SeoResult<SeoChanged>> {
    return this.serial(async () => {
      const found = describe(root, request.target, request.file);
      if (found.revision !== request.revision) {
        return err({ code: 'changed' });
      }
      const port = this.port(root);
      let planned: SeoResult<readonly SeoFileChange[]>;
      let dataFiles: readonly string[];
      if (found.target === 'robots' && request.target === 'robots') {
        const robots = await planRobotsChange(port, found.model, found.robots, request.edit);
        planned = robots.ok ? ok([robots.value]) : robots;
        // An endpoint's code is not data: changing it, even visually, needs code permission.
        dataFiles = found.robots.dataFile === undefined || found.robots.dataIsCode ? [] : [found.robots.dataFile];
      } else if (found.target === 'sitemap' && request.target === 'sitemap') {
        planned = await planSitemapChange(port, found.model, found.sitemap, request.edit);
        dataFiles = found.sitemap.dataFiles;
      } else {
        return err({ code: 'invalid' });
      }
      if (!planned.ok) {
        return planned;
      }
      const step = { changes: planned.value, dataFiles, caller, shown: request.file };
      return request.dryRun ? this.planned(root, request.target, step) : this.commit(root, request.target, step);
    });
  }

  // A dry run: what the change would write, checked as a write would be, and nothing written.
  private planned(
    root: string,
    target: SeoTarget,
    step: { readonly changes: readonly SeoFileChange[]; readonly dataFiles: readonly string[]; readonly caller: SeoCaller; readonly shown: string | undefined },
  ): SeoResult<SeoChanged> {
    assert(step.changes.length <= SEO_LIMITS.sourcesMax, 'A structured change writes a few files');
    const state = this.read(root, { target, file: step.shown });
    // A file a change removes is never planned by a structured change; one it creates is shown from nothing.
    const planned = step.changes.flatMap((change): readonly SeoPlanned[] =>
      change.before === change.after || change.after === undefined ? [] : [{ file: change.file, before: change.before ?? '', after: change.after }],
    );
    const [first, ...more] = planned;
    if (first === undefined) {
      return ok({ state, undo: undefined, planned: undefined });
    }
    if (planned.some((change) => !step.dataFiles.includes(change.file)) && !step.caller.code) {
      return err({ code: 'needs-code' });
    }
    if (planned.some((change) => !this.host.canSave(change.file) || projectPath(root, change.file) === undefined)) {
      return err({ code: 'config-desktop' });
    }
    assert(planned.length <= step.changes.length, 'Only planned files are shown');
    return ok({ state, undo: undefined, planned: first, ...(more.length === 0 ? {} : { plannedMore: more }) });
  }

  setUp(root: string, request: SeoSetupRequest, caller: SeoCaller): Promise<SeoResult<SeoChanged>> {
    return this.serial(async () => {
      if (setupNeedsCode(request.setup) && !caller.code) {
        return err({ code: 'needs-code' });
      }
      const state = this.read(root, { target: request.target, file: undefined });
      if (state.revision !== request.revision) {
        return err({ code: 'changed' });
      }
      if (!state.setups.includes(request.setup)) {
        return err({ code: 'exists' });
      }
      const found = describe(root, request.target, undefined);
      const sitemaps = found.target === 'robots' && found.detected.kind === 'found' ? found.detected.addresses : [];
      const planned = await planSetup(this.port(root), found.model, request, sitemaps);
      if (!planned.ok) {
        return planned;
      }
      const { changes, install } = planned.value;
      if (install !== undefined) {
        if (this.host.install === undefined) {
          return err({ code: 'config-desktop' });
        }
        const installed = await this.host.install(root, install);
        if (!installed.ok) {
          console.warn('Installing a package failed.', installed.error);
          return err({ code: 'install-failed' });
        }
      }
      const dataFiles = setupNeedsCode(request.setup) ? [] : changes.map((change) => change.file);
      return this.commit(root, request.target, { changes, dataFiles, caller, shown: undefined });
    });
  }

  revert(root: string, request: SeoRevertRequest, caller: SeoCaller): Promise<SeoResult<SeoChanged>> {
    return this.serial(async () => {
      const step = this.undo.get(request.token);
      if (step === undefined || step.root !== root) {
        return err({ code: 'undo-gone' });
      }
      if (step.needsCode && !caller.code) {
        return err({ code: 'needs-code' });
      }
      const written = await writeStep(this.port(root), request.direction === 'undo' ? inverted(step.changes) : step.changes);
      return written.ok ? ok({ state: this.read(root, { target: step.target, file: undefined }), undo: request.token, planned: undefined }) : written;
    });
  }

  /** The text of one of the files the editor listed, for its code view. */
  readSource(root: string, request: { readonly target: SeoTarget; readonly file: string }, caller: SeoCaller): SeoResult<SeoSourceText> {
    if (!caller.code) {
      return err({ code: 'needs-code' });
    }
    const listed = this.read(root, { target: request.target, file: request.file }).codeFiles.find((each) => each.file === request.file);
    if (listed === undefined) {
      return err({ code: 'denied' });
    }
    const read = readProjectFile(root, request.file);
    if (read.kind !== 'text') {
      return err({ code: read.kind === 'missing' ? 'not-found' : 'unreadable' });
    }
    return ok({ file: request.file, text: read.text, revision: textDigest(read.text), writable: listed.writable });
  }

  saveSource(root: string, request: SeoSaveRequest, caller: SeoCaller): Promise<SeoResult<SeoChanged>> {
    return this.serial(async () => {
      const current = this.readSource(root, request, caller);
      if (!current.ok) {
        return current;
      }
      if (current.value.revision !== request.revision) {
        return err({ code: 'changed' });
      }
      if (!current.value.writable) {
        return err({ code: 'config-desktop' });
      }
      if (!validSource(request.file, request.text)) {
        return err({ code: 'invalid' });
      }
      const change = { file: request.file, before: current.value.text, after: request.text };
      return this.commit(root, request.target, { changes: [change], dataFiles: [], caller, shown: request.file });
    });
  }
}

/** Whether text saved from the code view would still be read as the kind of file it is. */
export function validSource(file: string, text: string): boolean {
  try {
    if (/\.(?:[cm]?[jt]s)$/i.test(file)) {
      return !syntaxErrorsIn(text, file);
    }
    if (file.endsWith('sitemap.settings.json')) {
      parseSitemapSettings(text);
    } else if (file.endsWith('.json')) {
      JSON.parse(text);
    } else if (file.endsWith('.xml')) {
      parseSitemapFile(text);
    } else if (file.endsWith('.txt')) {
      parseRobots(text);
    }
    return true;
  } catch {
    return false;
  }
}
