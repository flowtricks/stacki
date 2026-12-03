// Where a loop's list comes from when the page reads it through code: each
// layer from the name the loop uses down to the collection it reads, so
// `campusPastors` shows as Sanity's Campus documents, read by
// getCampusPastors() in src/sanity/queries.ts, filtered and sorted there.
// The trace is read from the files (loopTrace.ts); nothing here runs code.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { readSymbol } from '../../ipc/bridge';
import { TRACE_HOPS_MAX, traceFunction, type TraceStep } from '../../editor/loopTrace';
import type { LoopValueOrigin } from '../../editor/loopQueryRead';
import { ContentCollectionIcon } from '../../ui/ElementIcons';
import { BracesIcon, CodeIcon, LayersIcon, SanityIcon } from '../../ui/Icons';
import { assert } from '../../../shared/core/assert';
import type { CatalogField, LoopCatalog } from './loopCatalog';
import { titled } from './loopCatalog';
import { conditionSummary, sortSummary, sourceKey } from './loopSettingsModel';
import { useLocale, useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import PropTip from '../../ui/PropTip';

export interface LoopTrace {
  readonly steps: readonly TraceStep[];
  /** JS methods that change the list on its way (`map`, `filter`). */
  readonly reshaped: readonly string[];
}

export type TracedCollection = Extract<TraceStep, { readonly kind: 'collection' }>;

export function tracedCollection(trace: LoopTrace | undefined): TracedCollection | undefined {
  const last = trace?.steps[trace.steps.length - 1];
  return last?.kind === 'collection' ? last : undefined;
}

/** The trace of a value an import computes, read file by file. */
export function useLoopTrace(
  origin: LoopValueOrigin | undefined,
  location: { readonly projectPath: string | undefined; readonly filePath: string | undefined; readonly version: number },
): LoopTrace | undefined {
  const { projectPath, filePath, version } = location;
  const exportName = origin?.kind === 'call' ? origin.exportName : undefined;
  const spec = origin?.kind === 'call' ? origin.spec : undefined;
  // The version is bumped after the panel writes a traced file, so it is read again.
  const key = `${projectPath ?? ''}|${filePath ?? ''}|${spec ?? ''}|${exportName ?? ''}|${version}`;
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly trace: LoopTrace } | undefined>(undefined);
  useEffect(() => {
    if (!projectPath || !filePath || exportName === undefined || spec === undefined) {
      return undefined;
    }
    let live = true;
    void traceAcross(projectPath, { fromFile: filePath, name: exportName, spec }).then((trace) => {
      if (live) {
        setLoaded({ key, trace });
      }
    });
    return () => {
      live = false;
    };
  }, [projectPath, filePath, exportName, spec, key]);
  return loaded?.key === key ? loaded.trace : undefined;
}

// One file per hop: read the function, see where its data comes from, and
// follow the import it hands on to, up to the hop limit.
async function traceAcross(projectPath: string, start: { readonly fromFile: string; readonly name: string; readonly spec: string }): Promise<LoopTrace> {
  const steps: TraceStep[] = [];
  const reshaped: string[] = [];
  let hop: { readonly fromFile: string; readonly name: string; readonly spec: string } | undefined = start;
  for (let count = 0; hop !== undefined && count < TRACE_HOPS_MAX; count++) {
    const current: { readonly fromFile: string; readonly name: string; readonly spec: string } = hop;
    const result = await readSymbol(projectPath, current.fromFile, current.spec, current.name).catch(() => undefined);
    if (!result?.ok) {
      steps.push({ kind: 'function', name: current.name, file: current.spec });
      break;
    }
    const read = traceFunction(result.text, result.rel, current.name);
    steps.push(...read.steps);
    reshaped.push(...read.reshaped);
    hop = read.next === undefined ? undefined : { fromFile: `${projectPath}/${result.rel}`, name: read.next.name, spec: read.next.spec };
  }
  assert(steps.length <= TRACE_HOPS_MAX * 8, 'A trace is bounded by its hops');
  return { steps, reshaped: [...new Set(reshaped)] };
}

/** The layers, top (what the loop names) to bottom (the collection). */
export function LoopLineage(props: {
  readonly names: readonly string[];
  readonly trace: LoopTrace | undefined;
  readonly catalog: LoopCatalog | undefined;
  readonly fields: readonly CatalogField[] | undefined;
  /** Whether the filters below edit the traced query where it lives. */
  readonly editable: boolean;
}) {
  const { trace } = props;
  const collection = tracedCollection(trace);
  // Shown under the panel's Details: the Source menu already names the
  // collection, and the layers of code it passes through are for when asked.
  return <LineageBody {...props} trace={trace} collection={collection} />;
}

function LineageBody(props: {
  readonly names: readonly string[];
  readonly trace: LoopTrace | undefined;
  readonly collection: TracedCollection | undefined;
  readonly catalog: LoopCatalog | undefined;
  readonly fields: readonly CatalogField[] | undefined;
  readonly editable: boolean;
}) {
  const translate = useTranslate();
  const { trace, collection } = props;
  const functionName = firstFunction(trace);
  return (
    <>
      <div className="loop-lineage-title">
        {translate('props.loop.lineage.comesFrom')}
        <PropTip text={collection === undefined ? undefined : lineageNote(props, functionName, translate)} />
      </div>
      {props.names.map((name) => (
        <LineageRow key={`value:${name}`} icon={<LayersIcon size={12} />} name={name} detail={translate('props.loop.lineage.thisPage')} />
      ))}
      {trace === undefined && <div className="loop-settings-empty">{translate('props.loop.lineage.following')}</div>}
      {trace?.steps.map((step, index) => (
        <LineageStep key={`${index}:${step.kind}`} step={step} catalog={props.catalog} fields={props.fields} editable={props.editable} />
      ))}
      {trace !== undefined && collection === undefined && <div className="loop-settings-empty">{translate('props.loop.lineage.unrecognised')}</div>}
    </>
  );
}

function firstFunction(trace: LoopTrace | undefined): string | undefined {
  const step = trace?.steps.find((candidate) => candidate.kind === 'function');
  return step?.kind === 'function' ? `${step.name}()` : undefined;
}

function LineageStep(props: {
  readonly step: TraceStep;
  readonly catalog: LoopCatalog | undefined;
  readonly fields: readonly CatalogField[] | undefined;
  readonly editable: boolean;
}) {
  const translate = useTranslate();
  const { locale } = useLocale();
  const { step } = props;
  switch (step.kind) {
    case 'value':
      return <LineageRow icon={<LayersIcon size={12} />} name={step.name} detail={translate('props.loop.lineage.thisPage')} />;
    case 'function':
      return <LineageRow icon={<CodeIcon size={12} />} name={`${step.name}()`} detail={step.file} />;
    case 'query':
      return (
        <LineageRow
          icon={<BracesIcon size={12} />}
          name={step.name ?? translate('props.loop.lineage.query')}
          detail={translate('props.loop.lineage.groqQuery')}
        />
      );
    case 'collection': {
      const title = props.catalog?.collections.find((entry) => sourceKey(entry.source) === sourceKey(step.source))?.title ?? titled(step.source.collection);
      const groq = step.groq;
      const details = props.editable
        ? []
        : [
            ...(groq?.conditions ?? []).map((condition) => conditionSummary(condition, props.fields, [], translate, locale)),
            ...(groq?.sorts ?? []).map((sort) => translate('props.loop.lineage.sortedBy', { sort: sortSummary(sort, props.fields, translate) })),
            ...(groq?.limit === undefined ? [] : [translate('props.loop.lineage.first', { count: groq.limit })]),
          ];
      return (
        <div className="loop-lineage-collection">
          <LineageRow
            icon={step.source.kind === 'sanity' ? <SanityIcon size={12} /> : <ContentCollectionIcon size={12} />}
            name={title}
            // i18n-ignore: Sanity is a brand name.
            detail={step.source.kind === 'sanity' ? 'Sanity' : translate('props.loop.lineage.contentCollection')}
          />
          {details.map((detail) => (
            <div key={detail} className="loop-lineage-detail">
              {detail}
            </div>
          ))}
        </div>
      );
    }
    default: {
      const exhaustive: never = step;
      return exhaustive;
    }
  }
}

function LineageRow(props: { readonly icon: ReactNode; readonly name: string; readonly detail: string }) {
  return (
    <div className="loop-lineage-row">
      <span className="loop-lineage-icon">{props.icon}</span>
      <span className="loop-lineage-name">{props.name}</span>
      <span className="loop-lineage-detail-inline">{props.detail}</span>
    </div>
  );
}

// Where the list is saved, and what a method after it reshaped: a tooltip on the title, not a paragraph under the rows.
function lineageNote(
  props: { readonly trace: LoopTrace | undefined; readonly collection: TracedCollection | undefined; readonly editable: boolean },
  functionName: string | undefined,
  translate: Translator,
): string | undefined {
  const { trace, collection } = props;
  if (collection === undefined) {
    return undefined;
  }
  const reshaped =
    trace !== undefined && trace.reshaped.length > 0
      ? `${translate('props.loop.lineage.reshaped', { methods: trace.reshaped.map((method) => `.${method}`).join(', ') })} `
      : '';
  if (!props.editable) {
    return `${reshaped}${translate('props.loop.lineage.liveIn', { file: collection.file })}`;
  }
  return functionName === undefined
    ? `${reshaped}${translate('props.loop.lineage.savedIt', { file: collection.file })}`
    : `${reshaped}${translate('props.loop.lineage.savedFunction', { file: collection.file, name: functionName })}`;
}
