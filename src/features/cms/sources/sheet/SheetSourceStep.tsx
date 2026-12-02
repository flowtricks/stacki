// The Add source dialog's step for a Google Sheet or a CSV link: paste the link (its tooltip says the sheet must be
// shared "Anyone with the link can view" or published, and that only public data works), Load (or paste: it loads
// at once), then the same choices as a spreadsheet file, drawn by the same components: header row, delimiter, the
// page address column, the collection's name, each column's type over the first rows. "Save a copy in the project"
// (on by default) keeps the rows in the site so a build still works when the sheet cannot be reached. The host
// fetches; the step never sends rows. Every refusal is a toast; explanations are tooltips.
import { useEffect, useRef, useState } from 'react';
import type { SheetLinkSummary, SheetPreview } from '../../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { parseSheetLink } from '../../../../../shared/properties/cmsSources/sheet/sheetLink';
import { sheetLinkProblemText } from '../../../../../shared/properties/cmsSources/sheet/sheetLinkWords';
import type { Translator } from '../../../../lib/i18n/localeContext';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { addSheetSource, sheetPreview } from '../../../../ipc/sheetSource';
import { reportErrorToast } from '../../../../ui/errorNotices';
import InfoHint from '../../../../ui/InfoHint';
import { LinkIcon } from '../../../../ui/Icons';
import { SwitchRow } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import type { KindStepProps } from '../addSource/sourceSteps';
import { StepFooter } from '../addSource/StepFooter';
import { CollectionNameField, CsvAddressChoice, CsvReadOptions } from '../csv/CsvFileOptions';
import { CsvPreview } from '../csv/CsvPreview';
import { problemText } from '../csv/csvLabels';
import { collectionNameOf } from '../csv/csvStepModel';
import { afterPreview, linkReady, SHEET_START, sheetSpecOf, sheetTypeOf, snapshotFileOf, type SheetStepState } from './sheetStepModel';
import './sheetStep.css';

export function SheetSourceStep(props: KindStepProps) {
  const translate = useTranslate();
  const [state, setState] = useState<SheetStepState>(() => restored(props));
  const { preview, loading, load } = useSheetPreview(props.projectPath, state, setState);
  const shown = preview?.preview.kind === 'table' ? preview.preview : undefined;
  const spec = sheetSpecOf(state, preview?.preview);
  const snapshotFile = snapshotFileOf(state.collection) ?? 'src/data/<name>.snapshot.csv';
  return (
    <>
      <div className="modal-body add-source-body csv-step sheet-step">
        <SheetLinkField
          value={state.link}
          loading={loading}
          loaded={preview?.link}
          onChange={(link) => setState({ ...state, link })}
          onLoad={(link) => load(link, 'again')}
        />
        {(preview !== undefined || loading) && (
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
              invalid={state.collection !== '' && collectionNameOf(state.collection) === undefined}
              onChange={(collection) => setState({ ...state, collection })}
            />
            <TipAnchor text={translate('cmsSheet.step.snapshotTip', { file: snapshotFile })} className="sheet-snapshot">
              <SwitchRow
                label={translate('cmsSheet.step.snapshot')}
                checked={state.snapshot === 'save'}
                onToggle={() => setState({ ...state, snapshot: state.snapshot === 'save' ? 'none' : 'save' })}
              />
            </TipAnchor>
            <CsvPreview
              preview={shown}
              idColumn={state.idColumn}
              typeOf={(column) => sheetTypeOf(state, column)}
              onType={(column, type) => setState({ ...state, types: { ...state.types, [column]: type } })}
            />
          </>
        )}
      </div>
      <StepFooter
        primary={{
          label: translate('cmsSources.dialog.review'),
          disabled: spec === undefined,
          onClick: () => {
            if (spec !== undefined) {
              props.onReady({
                request: { kind: 'add-sheet', spec },
                collection: spec.collection,
                add: (revision) => addSheetSource(props.projectPath, spec, revision),
              });
            }
          },
        }}
      />
    </>
  );
}

/** The link field: a pasted link loads at once; Load (or Enter) loads a typed one. Its tooltip says which links work. */
export function SheetLinkField(props: {
  readonly value: string;
  readonly loading: boolean;
  readonly loaded: SheetLinkSummary | undefined;
  readonly onChange: (link: string) => void;
  readonly onLoad: (link: string) => void;
}) {
  const translate = useTranslate();
  const loadedHere = props.loaded !== undefined && props.loaded.exportUrl === exportOf(props.value);
  return (
    <div className="csv-field sheet-link-field">
      <span className="csv-field-label sheet-link-label">
        {translate('cmsSheet.step.link')}
        <InfoHint text={translate('cmsSheet.step.linkTip')} />
      </span>
      <span className="csv-field-control">
        <input
          type="url"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          aria-label={translate('cmsSheet.step.link')}
          placeholder={translate('cmsSheet.step.linkPlaceholder')}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text').trim();
            if (pasted !== '') {
              event.preventDefault();
              props.onChange(pasted);
              props.onLoad(pasted);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              props.onLoad(props.value);
            }
          }}
        />
        <button type="button" disabled={props.loading || props.value.trim() === ''} onClick={() => props.onLoad(props.value)}>
          {translate(loadedHere ? 'cmsSheet.step.loadAgain' : 'cmsSheet.step.load')}
        </button>
      </span>
      {props.loaded !== undefined && loadedHere && <LinkKind link={props.loaded} />}
    </div>
  );
}

// What the pasted link turned out to be: a Google sheet (and which tab), a published sheet, or a CSV file on a host.
function LinkKind(props: { readonly link: SheetLinkSummary }) {
  const translate = useTranslate();
  const tab = tabText(props.link, translate);
  return (
    <TipAnchor text={props.link.kind === 'csv-link' ? undefined : translate('cmsSheet.step.tabTip')} className="sheet-link-kind">
      <LinkIcon size={11} />
      <span>{kindText(props.link, translate)}</span>
      {tab !== undefined && <span className="sheet-link-tab">{tab}</span>}
    </TipAnchor>
  );
}

function kindText(link: SheetLinkSummary, translate: Translator): string {
  switch (link.kind) {
    case 'google-sheet':
      return translate('cmsSheet.step.googleSheet');
    case 'google-published':
      return translate('cmsSheet.step.publishedSheet');
    case 'csv-link':
      return translate('cmsSheet.step.csvLink', { host: new URL(link.exportUrl).hostname });
    default: {
      const exhaustive: never = link.kind;
      return exhaustive;
    }
  }
}

function tabText(link: SheetLinkSummary, translate: Translator): string | undefined {
  if (link.kind === 'csv-link') {
    return undefined;
  }
  return link.tab === undefined ? translate('cmsSheet.step.firstTab') : translate('cmsSheet.step.tab', { tab: link.tab });
}

function exportOf(text: string): string | undefined {
  const link = parseSheetLink(text);
  return link.ok ? link.value.exportUrl : undefined;
}

// Back from the review: the step opens as the person left it, its preview fetched again from what the host kept.
function restored(props: KindStepProps): SheetStepState {
  const request = props.previous?.request;
  if (request?.kind !== 'add-sheet') {
    return SHEET_START;
  }
  const { spec } = request;
  return {
    link: spec.link,
    loadedLink: undefined,
    delimiter: spec.delimiter,
    header: spec.header,
    idColumn: spec.idColumn,
    types: Object.fromEntries(spec.fields.map((field) => [field.column, field.type])),
    collection: spec.collection,
    snapshot: spec.snapshot,
  };
}

// The preview: fetched when the person loads a link (`again`), and read again from the host's kept fetch (`kept`)
// when only how it is read changes. A link the parser refuses is a toast before anything is sent.
function useSheetPreview(
  projectPath: string,
  state: SheetStepState,
  setState: (update: (current: SheetStepState) => SheetStepState) => void,
): { readonly preview: SheetPreview | undefined; readonly loading: boolean; readonly load: (link: string, fetch: 'kept' | 'again') => void } {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [preview, setPreview] = useState<SheetPreview | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  // Each load is numbered: an answer to an older one is dropped.
  const round = useRef(0);
  const load = (typed: string, fetch: 'kept' | 'again') => {
    const link = typed.trim();
    const parsed = parseSheetLink(link);
    if (!parsed.ok) {
      reportErrorToast(translateDescribed(sheetLinkProblemText(parsed.error)));
      return;
    }
    round.current += 1;
    const mine = round.current;
    setLoading(true);
    if (fetch === 'again') {
      setPreview(undefined);
    }
    void sheetPreview(projectPath, { link, fetch, delimiter: state.delimiter, header: state.header }).then((result) => {
      if (mine !== round.current) {
        return;
      }
      setLoading(false);
      if (!result.ok) {
        reportErrorToast(translateDescribed(result));
        return;
      }
      setPreview(result.value);
      setState((current) => ({ ...afterPreview(current, result.value.preview, result.value.link), loadedLink: link }));
      if (result.value.preview.kind === 'problem') {
        reportErrorToast(problemText(result.value.preview, translate));
      }
    });
  };
  // How the rows are read changed: read the kept fetch again. Coming back from the review: load the link once.
  const loadedLink = state.loadedLink;
  useEffect(() => {
    if (loadedLink !== undefined) {
      load(loadedLink, 'kept');
    } else if (state.link !== '' && linkReady(state.link)) {
      load(state.link, 'kept');
    }
    // Read again only when how the rows are read changes; the link itself loads on paste, Enter or Load.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the delimiter and header decide the preview
  }, [state.delimiter, state.header]);
  return { preview, loading, load };
}
