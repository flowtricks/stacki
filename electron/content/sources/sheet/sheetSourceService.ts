// Sheet sources in the content service (astroRemoteService.ts): the Add source step's preview of a pasted link, a
// source's status, its plans (add, replace the link, remove) and their writes (one undo step each), and Refresh.
// One object for Desktop main and Studio's server; only a host with a fetcher (Desktop) fetches. Every refusal is a
// DescribedError, so the panel says it in the person's language as a toast.
//
// What was fetched for a preview is kept here for a few minutes, keyed by the address fetched, so the review and the
// add write exactly the rows the person saw instead of fetching again; the panel never sends rows.
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import type { PlanRefusal, SourcePlan, SourceStep, TablePreview } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { parseSheetLink, sheetTabOf, type SheetLink } from '../../../../shared/properties/cmsSources/sheet/sheetLink';
import { sheetLinkProblemText } from '../../../../shared/properties/cmsSources/sheet/sheetLinkWords';
import {
  SHEET_SOURCE_LIMITS,
  type SheetEdit,
  type SheetLinkSummary,
  type SheetPlanRequest,
  type SheetPreview,
  type SheetPreviewRequest,
  type SheetRefreshed,
  type SheetStatus,
} from '../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { SOURCE_LOADER_NAMES } from '../../../../shared/properties/cmsSources/sourceKinds';
import { csvEntries } from '../../../../shared/properties/dataSources/csv/csvEntries';
import { parseCsv } from '../../../../shared/properties/dataSources/csv/csvParse';
import { DescribedError } from '../../../../shared/properties/describedError';
import { described, type Described } from '../../../../shared/properties/i18n/messageRef';
import { describeFetchProblem } from '../../../../shared/properties/safeFetch/fetchProblem';
import type { SafeFetch } from '../../../lib/safeFetch/safeFetch';
import type { ContentCollection } from '../../contentEntries';
import { configPathOf } from '../../contentConfig';
import { installedAstroVersion } from '../astroInstalled';
import { previewOfTable } from '../csvProjectFiles';
import { planRevision, shownPlan, type PlanContext, type Planned } from '../csvSourcePlan';
import { csvProblemText, planProblem } from '../csvSourceService';
import { recordStep, writeStep, type FileChange } from '../sourceSteps';
import { fetchSheetText, type FetchedSheet, type SheetFetchProblem } from './sheetFetch';
import { sheetSourceOptions } from './sheetListing';
import { planAddSheet, planRemoveSheet, planReplaceSheetLink } from './sheetSourcePlan';
import { keepFetchedSheet, noteSheetFailure, readSheetState } from './sheetState';

export interface SheetSourceHost {
  /** Every collection the content config declares, as its reader saw them. */
  readonly collections: () => Promise<readonly ContentCollection[]>;
  /** The guarded fetch (safeFetch); undefined where this host does not fetch sources (Studio, plan decision 7). */
  readonly fetcher: SafeFetch | undefined;
  /** Asks the running dev server to sync these loaders' collections again; undefined without one. */
  readonly refreshDevServer: ((loaders: readonly string[]) => Promise<void>) | undefined;
  readonly now: () => number;
}

/** The plans this service answers: its own, and removing a collection that is a sheet source. */
export type SheetServicePlan = SheetPlanRequest | { readonly kind: 'remove'; readonly collection: string };

export interface SheetSourceService {
  readonly preview: (request: SheetPreviewRequest) => Promise<SheetPreview>;
  readonly status: (collection: string) => Promise<SheetStatus>;
  readonly plan: (request: SheetServicePlan) => Promise<SourcePlan>;
  readonly edit: (request: SheetEdit) => Promise<SourceStep | SheetRefreshed>;
  readonly remove: (collection: string, revision: string) => Promise<SourceStep>;
  /** Whether a collection is a sheet source (removing it is this service's). */
  readonly owns: (collection: string) => Promise<boolean>;
}

export function sheetSourceService(projectPath: string, host: SheetSourceHost): SheetSourceService {
  assert(path.isAbsolute(projectPath), 'A sheet source service works on a project by its full path');
  const context = async (): Promise<PlanContext> => ({
    projectPath,
    astro: installedAstroVersion(projectPath),
    collections: await host.collections(),
    configPath: configPathOf(projectPath)?.rel,
  });
  const fetched = (link: SheetLink, reuse: 'kept' | 'again') => fetchedSheet(host, link, reuse);
  const planned = async (request: SheetServicePlan): Promise<Planned> => {
    const facts = await context();
    switch (request.kind) {
      case 'add-sheet': {
        const link = linkOf(request.spec.link);
        return planAddSheet(facts, request.spec, link, await fetched(link, 'kept'));
      }
      case 'replace-sheet-link': {
        const link = linkOf(request.link);
        return planReplaceSheetLink(facts, request.collection, link, await fetched(link, 'kept'));
      }
      case 'remove':
        return planRemoveSheet(facts, request.collection);
      default: {
        const exhaustive: never = request;
        return exhaustive;
      }
    }
  };
  const written = async (request: SheetServicePlan, revision: string, collection: string): Promise<SourceStep> => {
    const changes = refusedInWords(await planned(request));
    if (planRevision(request, changes) !== revision) {
      throw new DescribedError(planProblem('changed', undefined));
    }
    const step = writeStep(projectPath, changes);
    if (!step.ok) {
      throw new DescribedError(described(step.error === 'changed' ? 'cmsSources.step.changed' : 'cmsSources.step.failed'));
    }
    keepAfterWrite(projectPath, request, changes);
    return { undo: recordStep(changes), row: undefined, collection };
  };
  return {
    preview: async (request) => {
      const link = linkOf(request.link);
      const sheet = await fetched(link, request.fetch);
      const parsed = parseCsv(sheet.text, { delimiter: request.delimiter, header: request.header });
      const preview: TablePreview = parsed.ok
        ? previewOfTable(parsed.value)
        : { kind: 'problem', code: parsed.error.code, line: parsed.error.at?.line, field: parsed.error.at?.field };
      return { link: summaryOf(link), preview };
    },
    status: async (collection) => {
      const options = await optionsOf(host, projectPath, collection);
      const state = readSheetState(projectPath, collection);
      const failedAtMs =
        state.failedAtMs !== undefined && (state.fetchedAtMs === undefined || state.failedAtMs > state.fetchedAtMs) ? state.failedAtMs : undefined;
      return {
        link: summaryOf(linkOf(options.url)),
        fetchedAtMs: state.fetchedAtMs,
        failedAtMs,
        refresh: host.fetcher === undefined ? 'desktop' : 'here',
        snapshot: options.snapshot,
      };
    },
    plan: async (request) => {
      const changes = refusedInWords(await planned(request));
      return reviewed(request, changes);
    },
    edit: async (request) => {
      switch (request.kind) {
        case 'add':
          return written({ kind: 'add-sheet', spec: request.spec }, request.revision, request.spec.collection);
        case 'replace-link':
          return written({ kind: 'replace-sheet-link', collection: request.collection, link: request.link }, request.revision, request.collection);
        case 'refresh':
          return refreshSheet(projectPath, host, request.collection);
        default: {
          const exhaustive: never = request;
          return exhaustive;
        }
      }
    },
    remove: (collection, revision) => written({ kind: 'remove', collection }, revision, collection),
    owns: async (collection) => {
      const found = (await host.collections()).find((each) => each.name === collection);
      return found !== undefined && sheetSourceOptions(projectPath, found) !== undefined;
    },
  };
}

// --- refresh ---------------------------------------------------------------------------------

// When each source was last fetched in this process, by project and collection: one fetch per 30 s each.
const lastAttempts = new Map<string, number>();
const ATTEMPTS_TRACKED_MAX = 256;

async function refreshSheet(projectPath: string, host: SheetSourceHost, collection: string): Promise<SheetRefreshed> {
  const options = await optionsOf(host, projectPath, collection);
  if (host.fetcher === undefined) {
    throw new DescribedError(described('cmsSheet.desktopOnly'));
  }
  const key = `${projectPath}\0${collection}`;
  const nowMs = host.now();
  const last = lastAttempts.get(key);
  if (last !== undefined && nowMs - last < SHEET_SOURCE_LIMITS.refreshIntervalMsMin) {
    const seconds = Math.ceil((SHEET_SOURCE_LIMITS.refreshIntervalMsMin - (nowMs - last)) / 1000);
    throw new DescribedError(described('cmsSheet.refresh.wait', { seconds }));
  }
  lastAttempts.delete(key);
  lastAttempts.set(key, nowMs);
  for (const oldest of lastAttempts.keys()) {
    if (lastAttempts.size <= ATTEMPTS_TRACKED_MAX) {
      break;
    }
    lastAttempts.delete(oldest);
  }
  const link = linkOf(options.url);
  let sheet: FetchedSheet;
  try {
    sheet = await fetchedSheet(host, link, 'again');
  } catch (error: unknown) {
    noteSheetFailure(projectPath, collection, host.now());
    throw error;
  }
  // The rows must read as the build reads them before they replace the ones shown.
  const parsed = parseCsv(sheet.text, { delimiter: options.delimiter, header: options.header });
  const entries = parsed.ok ? csvEntries(parsed.value, options.idColumn) : parsed;
  if (!entries.ok) {
    noteSheetFailure(projectPath, collection, host.now());
    throw new DescribedError(csvProblemText(entries.error));
  }
  keepFetchedSheet(projectPath, { collection, snapshot: options.snapshot }, sheet);
  if (host.refreshDevServer !== undefined) {
    // The preview's own loader fetches the sheet again; a dev server that is not running is no failure of Refresh.
    await host.refreshDevServer([SOURCE_LOADER_NAMES['sheet-link']]).catch((error: unknown) => {
      console.warn('The dev server did not refresh the sheet source.', String(error));
    });
  }
  return { fetchedAtMs: sheet.fetchedAtMs, rowCount: entries.value.length };
}

// --- fetching, kept for the review --------------------------------------------------------------

interface Kept extends FetchedSheet {
  readonly keptAtMs: number;
}
const kept = new Map<string, Kept>();

async function fetchedSheet(host: SheetSourceHost, link: SheetLink, reuse: 'kept' | 'again'): Promise<FetchedSheet> {
  const key = link.exportUrl;
  const held = kept.get(key);
  if (reuse === 'kept' && held !== undefined && host.now() - held.keptAtMs <= SHEET_SOURCE_LIMITS.fetchedKeptMsMax) {
    return held;
  }
  if (host.fetcher === undefined) {
    throw new DescribedError(described('cmsSheet.desktopOnly'));
  }
  const result = await fetchSheetText(host.fetcher, link, host.now);
  if (!result.ok) {
    throw new DescribedError(sheetFetchProblemText(result.error));
  }
  kept.delete(key);
  kept.set(key, { ...result.value, keptAtMs: host.now() });
  for (const oldest of kept.keys()) {
    if (kept.size <= SHEET_SOURCE_LIMITS.fetchedKeptMax) {
      break;
    }
    kept.delete(oldest);
  }
  assert(kept.size <= SHEET_SOURCE_LIMITS.fetchedKeptMax, 'Kept sheets stay bounded');
  return result.value;
}

// After an add or a new link, the rows just written become the source's cache, so the table opens with them.
function keepAfterWrite(projectPath: string, request: SheetServicePlan, changes: readonly FileChange[]): void {
  assert(changes.length > 0, 'A written sheet step changed something');
  if (request.kind === 'remove') {
    return;
  }
  const link = linkOf(request.kind === 'add-sheet' ? request.spec.link : request.link);
  const sheet = kept.get(link.exportUrl);
  const collection = request.kind === 'add-sheet' ? request.spec.collection : request.collection;
  if (sheet !== undefined) {
    // The saved copy was written by the step itself (and is undone with it); only the cache is written here.
    keepFetchedSheet(projectPath, { collection, snapshot: undefined }, sheet);
  }
}

// --- in words ----------------------------------------------------------------------------------

/** A pasted link as Stacki fetches it, or a refusal in words. */
function linkOf(text: string): SheetLink {
  const link = parseSheetLink(text);
  if (!link.ok) {
    throw new DescribedError(sheetLinkProblemText(link.error));
  }
  return link.value;
}

function summaryOf(link: SheetLink): SheetLinkSummary {
  return { kind: link.kind, exportUrl: link.exportUrl, openUrl: link.openUrl, tab: sheetTabOf(link) };
}

async function optionsOf(host: SheetSourceHost, projectPath: string, collection: string) {
  const found = (await host.collections()).find((each) => each.name === collection);
  const options = found === undefined ? undefined : sheetSourceOptions(projectPath, found);
  if (options === undefined) {
    throw new DescribedError(described('cmsSheet.notASheet', { collection }));
  }
  return options;
}

// The review shows the saved copy's first lines only (a sheet can be megabytes); the revision covers every byte.
function reviewed(request: SheetServicePlan, changes: readonly FileChange[]): SourcePlan {
  const plan = shownPlan(request, changes, []);
  assert(plan.kind === 'plan', 'A shown plan is a plan');
  const files = plan.files.map((file) => {
    if (!file.path.endsWith('.snapshot.csv')) {
      return file;
    }
    const lines = file.text.split('\n');
    const shown = lines.slice(0, SHEET_SOURCE_LIMITS.reviewSnapshotLinesMax).join('\n');
    const last = Math.min(lines.length, SHEET_SOURCE_LIMITS.reviewSnapshotLinesMax);
    return { ...file, text: shown, changed: file.action === 'create' || file.action === 'change' ? [{ from: 1, to: Math.max(1, last) }] : [] };
  });
  return { kind: 'plan', revision: planRevision(request, changes), files };
}

// Refusals the CSV words cannot name (no file to name for a fetched sheet) get the sheet's own sentences.
const SHEET_REFUSALS: Partial<Record<PlanRefusal, 'cmsSheet.refusal.columnsChanged' | 'cmsSheet.refusal.unreadable' | 'cmsSheet.refusal.addresses'>> = {
  'columns-changed': 'cmsSheet.refusal.columnsChanged',
  'file-unreadable': 'cmsSheet.refusal.unreadable',
  'address-problems': 'cmsSheet.refusal.addresses',
  'id-column-missing': 'cmsSheet.refusal.addresses',
};

function refusedInWords(planned: Planned): readonly FileChange[] {
  if (planned.ok) {
    return planned.value;
  }
  const own = SHEET_REFUSALS[planned.error.reason];
  throw new DescribedError(own === undefined ? planProblem(planned.error.reason, planned.error.subject) : described(own));
}

export function sheetFetchProblemText(problem: SheetFetchProblem): Described {
  switch (problem.kind) {
    case 'not-shared':
      return described('cmsSheet.problem.notShared');
    case 'not-found':
      return described('cmsSheet.problem.notFound');
    case 'web-page':
      return described('cmsSheet.problem.webPage');
    case 'moved-away':
      return described('cmsSheet.problem.movedAway');
    case 'csv':
      return csvProblemText(problem.problem);
    case 'fetch':
      return describeFetchProblem(problem.problem);
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
