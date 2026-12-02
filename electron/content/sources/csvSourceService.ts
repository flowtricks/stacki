// CSV sources in the content service (astroRemoteService.ts): the Add source dialog's reads (start, preview, plan),
// adding and removing a source, every table gesture on a CSV source's rows and columns, and undoing any of them. One
// object for Desktop main and Studio's server alike; each change is one step (sourceSteps.ts) and answers with the
// token its undo and redo are asked by. Every refusal is a DescribedError, so the panel says it in the person's
// language as a toast.
import path from 'node:path';

import { assert } from '../../../shared/core/assert';
import type {
  CsvGesture,
  CsvSourceSpec,
  PlanRefusal,
  SourcePlan,
  SourcePlanRequest,
  SourceStart,
  SourceStep,
  StepDirection,
  TablePreview,
  TablePreviewRequest,
} from '../../../shared/properties/cmsSources/csvSourceContract';
import { DescribedError } from '../../../shared/properties/describedError';
import { described, type Described } from '../../../shared/properties/i18n/messageRef';
import type { CsvProblem, CsvProblemCode } from '../../../shared/properties/dataSources/csv/csvTypes';
import type { ContentCollection } from '../contentEntries';
import { configPathOf } from '../contentConfig';
import { installedAstroVersion } from './astroInstalled';
import { sourceStart, tablePreview } from './csvProjectFiles';
import { keptFiles, planAddCsv, planRemove, planRevision, shownPlan, type PlanContext } from './csvSourcePlan';
import { csvSourceOptions, loaderFile, readCsvSource } from './csvTable';
import { planGesture, type GestureProblem } from './csvTableEdits';
import { readProjectFile, realChanges, recordStep, replayStep, writeStep, type FileChange, type StepProblem } from './sourceSteps';

export interface CsvSourceHost {
  /** Every collection the content config declares, as its reader saw them (listed or not). */
  readonly collections: () => Promise<readonly ContentCollection[]>;
  /** The id the panel names an entry of `collection` by. */
  readonly documentId: (collection: string, entryId: string) => string;
}

export interface CsvSourceService {
  readonly start: () => Promise<SourceStart>;
  readonly preview: (request: TablePreviewRequest) => TablePreview;
  readonly plan: (request: SourcePlanRequest) => Promise<SourcePlan>;
  readonly add: (spec: CsvSourceSpec, revision: string) => Promise<SourceStep>;
  readonly remove: (collection: string, revision: string) => Promise<SourceStep>;
  readonly edit: (collection: ContentCollection, gesture: CsvGesture) => SourceStep;
  readonly revert: (token: string, direction: StepDirection) => SourceStep;
}

export function csvSourceService(projectPath: string, host: CsvSourceHost): CsvSourceService {
  assert(path.isAbsolute(projectPath), 'A source service works on a project by its full path');
  const context = async (): Promise<PlanContext> => ({
    projectPath,
    astro: installedAstroVersion(projectPath),
    collections: await host.collections(),
    configPath: configPathOf(projectPath)?.rel,
  });
  const planned = async (request: SourcePlanRequest) => {
    const facts = await context();
    const changes = request.kind === 'add-csv' ? planAddCsv(facts, request.spec) : planRemove(facts, request.collection);
    return { changes, request };
  };
  return {
    start: async () => sourceStart(projectPath, await host.collections()),
    preview: (request) => tablePreview(projectPath, request),
    plan: async (request) => {
      const { changes } = await planned(request);
      if (!changes.ok) {
        return { kind: 'refused', reason: changes.error.reason, subject: changes.error.subject };
      }
      return shownPlan(request, changes.value, request.kind === 'add-csv' ? keptFiles(projectPath, changes.value) : []);
    },
    add: async (spec, revision) => {
      const request: SourcePlanRequest = { kind: 'add-csv', spec };
      const token = written(projectPath, await planned(request), revision);
      return { undo: token, row: undefined, collection: spec.collection };
    },
    remove: async (collection, revision) => {
      const token = written(projectPath, await planned({ kind: 'remove', collection }), revision);
      return { undo: token, row: undefined, collection };
    },
    edit: (collection, gesture) => editTable(projectPath, host, collection, gesture),
    revert: (token, direction) => {
      const replayed = replayStep(projectPath, token, direction);
      if (!replayed.ok) {
        throw new DescribedError(stepProblem(replayed.error));
      }
      return { undo: token, row: undefined, collection: undefined };
    },
  };
}

// Writes a plan exactly as reviewed: planned again now, refused when anything it rests on moved.
function written(
  projectPath: string,
  planned: { readonly changes: ReturnType<typeof planAddCsv>; readonly request: SourcePlanRequest },
  revision: string,
): string {
  const { changes, request } = planned;
  if (!changes.ok) {
    throw new DescribedError(planProblem(changes.error.reason, changes.error.subject));
  }
  if (planRevision(request, changes.value) !== revision) {
    throw new DescribedError(planProblem('changed', undefined));
  }
  const step = writeStep(projectPath, changes.value);
  if (!step.ok) {
    throw new DescribedError(stepProblem(step.error));
  }
  return recordStep(changes.value);
}

function editTable(projectPath: string, host: CsvSourceHost, collection: ContentCollection, gesture: CsvGesture): SourceStep {
  const options = csvSourceOptions(collection.loader);
  assert(options !== undefined, 'A table gesture is made on a CSV source');
  const file = loaderFile(collection.loader);
  const read = readCsvSource(projectPath, file, options);
  if (!read.ok) {
    throw new DescribedError(csvProblemText(read.error));
  }
  const configPath = configPathOf(projectPath)?.rel;
  const configText = configPath === undefined ? undefined : readProjectFile(projectPath, configPath);
  const planned = planGesture(
    {
      read: read.value,
      options,
      collection: collection.name,
      documentId: (entryId) => host.documentId(collection.name, entryId),
      config: configPath === undefined || configText === undefined ? undefined : { text: configText, path: configPath },
    },
    gesture,
  );
  if (!planned.ok) {
    throw new DescribedError(gestureProblem(planned.error));
  }
  const changes: FileChange[] = [{ file, before: read.value.text, after: planned.value.csv }];
  if (planned.value.config !== undefined && configPath !== undefined) {
    changes.push({ file: configPath, before: configText, after: planned.value.config });
  }
  const real = realChanges(changes);
  if (real.length === 0) {
    // Nothing changed (a cell set to what it held): no write, and an undo step that does nothing is not kept.
    return { undo: recordStep(changes), row: planned.value.addedRow, collection: collection.name };
  }
  const step = writeStep(projectPath, real);
  if (!step.ok) {
    throw new DescribedError(stepProblem(step.error));
  }
  return { undo: recordStep(real), row: planned.value.addedRow, collection: collection.name };
}

// --- refusals in words -------------------------------------------------------------------------

const PLAN_KEYS = {
  'needs-astro-5': 'cmsSources.support.needsAstro5',
  'astro-missing': 'cmsSources.support.astroMissing',
  'config-code': 'cmsSources.refusal.configCode',
  'name-taken': 'cmsSources.refusal.nameTaken',
  'already-added': 'cmsSources.refusal.alreadyAdded',
  'file-missing': 'cmsSources.refusal.fileMissing',
  'file-exists': 'cmsSources.refusal.fileExists',
  'file-unreadable': 'cmsSources.refusal.fileUnreadable',
  'not-a-source': 'cmsSources.refusal.notASource',
  'id-column-missing': 'cmsSources.csv.idColumnMissing',
  'address-problems': 'cmsSources.refusal.addressProblems',
  'columns-changed': 'cmsSources.refusal.columnsChanged',
  'loader-foreign': 'cmsSources.refusal.loaderForeign',
  changed: 'cmsSources.refusal.changed',
} as const satisfies Record<PlanRefusal, string>;

export function planProblem(reason: PlanRefusal, subject: string | undefined): Described {
  return described(PLAN_KEYS[reason], { subject: subject ?? '' });
}

function stepProblem(problem: StepProblem | 'gone'): Described {
  switch (problem) {
    case 'changed':
      return described('cmsSources.step.changed');
    case 'filesystem':
      return described('cmsSources.step.failed');
    case 'gone':
      return described('cmsSources.step.gone');
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

function gestureProblem(problem: GestureProblem): Described {
  switch (problem.kind) {
    case 'csv':
      return csvProblemText(problem.problem);
    case 'address-unsafe':
      return described('cmsSources.table.addressUnsafe', { suggestion: problem.suggestion === '' ? 'my-page' : problem.suggestion });
    case 'address-column':
      return described('cmsSources.table.addressColumn');
    case 'keys-change':
      return described('cmsSources.table.keysChange');
    case 'row-gone':
      return described('cmsSources.table.rowGone');
    case 'field-gone':
      return described('cmsSources.table.fieldGone');
    case 'config':
      return planProblem(problem.refusal === 'name-taken' ? 'name-taken' : 'config-code', undefined);
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

const CSV_KEYS = {
  'bytes-over-limit': 'cmsSources.csv.bytesOverLimit',
  'rows-over-limit': 'cmsSources.csv.rowsOverLimit',
  'columns-over-limit': 'cmsSources.csv.columnsOverLimit',
  'cell-over-limit': 'cmsSources.csv.cellOverLimit',
  'header-over-limit': 'cmsSources.csv.headerOverLimit',
  'blank-lines-over-limit': 'cmsSources.csv.blankLinesOverLimit',
  'quote-unclosed': 'cmsSources.csv.quoteUnclosed',
  'encoding-invalid': 'cmsSources.csv.encoding',
  'encoding-utf16': 'cmsSources.csv.encoding',
  'edit-row-missing': 'cmsSources.table.rowGone',
  'edit-column-missing': 'cmsSources.table.fieldGone',
  'edit-cells-count': 'cmsSources.csv.cellsCount',
  'edit-column-name-empty': 'cmsSources.csv.columnNameEmpty',
  'edit-column-name-taken': 'cmsSources.csv.columnNameTaken',
  'edit-last-column': 'cmsSources.csv.lastColumn',
  'edit-no-header': 'cmsSources.csv.noHeader',
  'edits-over-limit': 'cmsSources.csv.editsOverLimit',
  'id-column-missing': 'cmsSources.csv.idColumnMissing',
  'id-empty': 'cmsSources.csv.idEmpty',
  'id-duplicate': 'cmsSources.csv.idDuplicate',
} as const satisfies Record<CsvProblemCode, string>;

/** A codec problem in the person's words, with its line and column when it has a place. */
export function csvProblemText(problem: CsvProblem): Described {
  return described(CSV_KEYS[problem.code], { line: problem.at?.line ?? 0, column: problem.at?.field ?? 0 });
}
