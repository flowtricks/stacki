// The Add source dialog's step for a spreadsheet file (CSV or TSV): a file already in the site, or a new empty table
// in src/data/. For a file, its first rows are read the way the generated loader will read them (the shared codec,
// on the host), with the column types the codec guesses and the page address column it suggests; anything the
// codec refuses is a toast naming the line and column. The step hands the shell a spec to plan and review; nothing
// is written here.
import { useEffect, useState } from 'react';
import type { TablePreview } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { addCsvSource, tablePreview } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { SegmentedTabs } from '../../../../ui/SegmentedTabs';
import type { KindStepProps } from '../addSource/sourceSteps';
import { StepFooter } from '../addSource/StepFooter';
import { CollectionNameField, CsvAddressChoice, CsvFilePicker, CsvReadOptions } from './CsvFileOptions';
import { CsvNewTable } from './CsvNewTable';
import { CsvPreview } from './CsvPreview';
import { collectionNameOf, idColumnAfterPreview, specOf, START_EXISTING, START_NEW, typeOf, type CsvStepState } from './csvStepModel';
import { problemText } from './csvLabels';

export function CsvSourceStep(props: KindStepProps) {
  const translate = useTranslate();
  const [state, setState] = useState<CsvStepState>(() => restored(props));
  const preview = usePreview(props.projectPath, state, (next) =>
    setState((current) => (current.origin === 'existing' ? { ...current, idColumn: idColumnAfterPreview(current.idColumn, next) } : current)),
  );
  const shown = preview?.kind === 'table' ? preview : undefined;
  const spec = specOf(state, preview);
  return (
    <>
      <div className="modal-body add-source-body csv-step">
        <SegmentedTabs
          label={translate('cmsSources.csvStep.origin')}
          layout="equal"
          value={state.origin}
          tabs={[
            { value: 'existing', label: translate('cmsSources.csvStep.existing') },
            { value: 'new', label: translate('cmsSources.csvStep.new') },
          ]}
          onPick={(origin) => setState(origin === 'new' ? START_NEW : START_EXISTING)}
        />
        {state.origin === 'existing' ? (
          <>
            <CsvFilePicker
              files={props.start.files}
              value={state.file}
              onChange={(file) =>
                setState({
                  origin: 'existing',
                  file,
                  delimiter: 'detect',
                  header: 'first-row',
                  idColumn: undefined,
                  types: {},
                  collection: collectionNameOf(file) ?? '',
                })
              }
            />
            {state.file !== undefined && (
              <>
                <CsvReadOptions
                  preview={shown}
                  delimiter={state.delimiter}
                  header={state.header}
                  onDelimiter={(delimiter) => setState({ ...state, delimiter })}
                  onHeader={(header) => setState({ ...state, header, idColumn: undefined, types: {} })}
                />
                <CsvAddressChoice preview={shown} value={state.idColumn} onChange={(idColumn) => setState({ ...state, idColumn })} />
                <CollectionNameField
                  value={state.collection}
                  invalid={collectionNameOf(state.collection) === undefined}
                  onChange={(collection) => setState({ ...state, collection })}
                />
                <CsvPreview
                  preview={shown}
                  idColumn={state.idColumn}
                  typeOf={(column) => typeOf(state, column)}
                  onType={(column, type) => setState({ ...state, types: { ...state.types, [column]: type } })}
                />
              </>
            )}
          </>
        ) : (
          <CsvNewTable state={state} onChange={setState} />
        )}
      </div>
      <StepFooter
        primary={{
          label: translate('cmsSources.dialog.review'),
          disabled: spec === undefined,
          onClick: () => {
            if (spec !== undefined) {
              props.onReady({
                request: { kind: 'add-csv', spec },
                collection: spec.collection,
                add: (revision) => addCsvSource(props.projectPath, spec, revision),
              });
            }
          },
        }}
      />
    </>
  );
}

// Back from the review: the step opens as the person left it.
function restored(props: KindStepProps): CsvStepState {
  const request = props.previous?.request;
  if (request?.kind !== 'add-csv') {
    return START_EXISTING;
  }
  const { spec } = request;
  const types = Object.fromEntries(spec.fields.map((field) => [field.column, field.type]));
  if (spec.origin.kind === 'new') {
    return { origin: 'new', name: spec.collection, columns: spec.fields.map((field) => field.column), idColumn: spec.idColumn, types };
  }
  return { origin: 'existing', file: spec.file, delimiter: spec.delimiter, header: spec.header, idColumn: spec.idColumn, types, collection: spec.collection };
}

// The chosen file read again whenever how it is read changes. A file the codec refuses is a toast with its place.
function usePreview(projectPath: string, state: CsvStepState, onRead: (preview: TablePreview) => void): TablePreview | undefined {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [preview, setPreview] = useState<TablePreview | undefined>(undefined);
  const file = state.origin === 'existing' ? state.file : undefined;
  const delimiter = state.origin === 'existing' ? state.delimiter : 'detect';
  const header = state.origin === 'existing' ? state.header : 'first-row';
  useEffect(() => {
    setPreview(undefined);
    if (file === undefined) {
      return undefined;
    }
    let current = true;
    void tablePreview(projectPath, { file, delimiter, header }).then((result) => {
      if (!current) {
        return;
      }
      if (!result.ok) {
        reportErrorToast(translateDescribed(result));
        return;
      }
      setPreview(result.value);
      if (result.value.kind === 'problem') {
        reportErrorToast(problemText(result.value, translate));
      } else if (result.value.kind === 'missing') {
        reportErrorToast(translate('cmsSources.refusal.fileMissing', { subject: file }));
      }
      onRead(result.value);
    });
    return () => {
      current = false;
    };
    // Read again only when what is read changes; the callbacks are the step's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the file and how it is read decide the preview
  }, [projectPath, file, delimiter, header]);
  return preview;
}
