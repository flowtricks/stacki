// "Import a list": paste many redirects at once, from a spreadsheet, another host's `_redirects` or a CSV export, and
// see each line read as it is pasted: the redirects it will add (old → new, a clock for a temporary one, a tip where a
// leading slash was added or a domain dropped) and, marked, the lines it will leave out, with why in the mark's tip.
// One press adds every redirect it read as one step, so one Undo takes them all back (shared/.../redirectImport.ts).
import { useScrolledSlice } from '../../ui/growingSlice';
import { useMemo, useState } from 'react';
import { readImport, type ImportRow } from '../../../shared/properties/redirects/redirectImport';
import type { RedirectEdit, RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import HelpTip from '../../ui/HelpTip';
import { centralIcon } from '../../ui/central/CentralIcon';
import { info as centralInfo } from '../../ui/central/centralGeometry';
import { ArrowRightIcon, ClockIcon, WarningTriangleIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import { markAutofocus } from './redirectsText';
import TipAnchor from '../../ui/TipAnchor';
import { IMPORT_NOTE_KEYS, IMPORT_SKIP_KEYS } from './redirectsText';

const InfoIcon = centralIcon(centralInfo);
const PLACEHOLDER = '/old-page  /new-page\n/blog/*  /news/:splat  temporary\nold-pricing, /pricing, 301';

export function ImportDialog({
  state,
  onSave,
  onClose,
}: {
  readonly state: RedirectsState;
  readonly onSave: (edit: RedirectEdit, count: number) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = useMemo(
    () =>
      readImport(
        text,
        state.rules.map((rule) => rule.from),
      ),
    [text, state.rules],
  );
  const rules = rows.flatMap((row) => (row.kind === 'ok' ? [row.rule] : []));
  const title = translate('redirects.import.title');
  return (
    <Popup className="modal redirects-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body redirects-dialog-body">
            <div className="redirects-field">
              <span className="redirects-label" data-help-for="import-paste">
                <span className="redirects-label-text">{translate('redirects.import.paste')}</span>
                <HelpTip text={translate('redirects.import.pasteHelp')} />
              </span>
              <textarea
                className="redirects-input redirects-paste"
                data-control="import-paste"
                value={text}
                rows={5}
                placeholder={PLACEHOLDER}
                spellCheck={false}
                aria-label={translate('redirects.import.paste')}
                // A modal window gives its first focus to the element marked `autofocus` (showModal), else to its first
                // focusable one, which here is a "?" whose tip would open at once; React's autoFocus sets no attribute.
                ref={markAutofocus}
                onChange={(event) => setText(event.target.value)}
              />
            </div>
            {rows.length === 0 ? <div className="redirects-quiet">{translate('redirects.import.empty')}</div> : <ImportRows rows={rows} />}
          </div>
          <div className="modal-footer">
            <button type="button" data-control="import-cancel" onClick={close}>
              {translate('redirects.dialog.cancel')}
            </button>
            <button
              type="button"
              className="primary"
              data-control="import-add"
              disabled={busy || rules.length === 0}
              onClick={() => {
                setBusy(true);
                void onSave({ kind: 'add-many', rules }, rules.length).then((written) => {
                  setBusy(false);
                  if (written) {
                    close();
                  }
                });
              }}
            >
              {translate('redirects.import.add', { count: rules.length })}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

/** What the pasted list reads as, drawn a batch at a time; every row is added, drawn or not. */
function ImportRows({ rows }: { readonly rows: readonly ImportRow[] }) {
  const { shown, more, sentinelRef } = useScrolledSlice('import', rows.length, IMPORT_ROWS_BATCH);
  return (
    <ul className="redirects-import-rows" data-import-rows="">
      {rows.slice(0, shown).map((row) => (
        <ImportLine key={row.line} row={row} />
      ))}
      {more && <li ref={sentinelRef} aria-hidden="true" />}
    </ul>
  );
}

const IMPORT_ROWS_BATCH = 200;

function ImportLine({ row }: { readonly row: ImportRow }) {
  const translate = useTranslate();
  switch (row.kind) {
    case 'ok':
      return (
        <li className="redirects-import-row" data-import="ok">
          <CodeInline text={row.rule.from} className="redirects-import-address" />
          <ArrowRightIcon size={11} className="redirects-arrow" />
          <CodeInline text={row.rule.to} className="redirects-import-address" />
          <span className="redirects-slot">
            {row.rule.status === 302 && (
              <TipAnchor text={translate('redirects.status.temporary')} className="redirects-mark-anchor">
                <span className="redirects-mark" tabIndex={0} data-control="import-row">
                  <ClockIcon size={12} />
                </span>
              </TipAnchor>
            )}
            {row.note !== undefined && (
              <TipAnchor text={translate(IMPORT_NOTE_KEYS[row.note])} className="redirects-mark-anchor">
                <span className="redirects-mark" tabIndex={0} data-note={row.note} data-control="import-row">
                  <InfoIcon size={12} />
                </span>
              </TipAnchor>
            )}
          </span>
        </li>
      );
    case 'skip':
      return (
        <li className="redirects-import-row is-skipped" data-import={row.reason}>
          <CodeInline text={row.text} className="redirects-import-address" />
          <span className="redirects-slot">
            <TipAnchor text={translate(IMPORT_SKIP_KEYS[row.reason])} className="redirects-mark-anchor">
              <span className="redirects-problem" tabIndex={0} data-control="import-row" role="img" aria-label={translate(IMPORT_SKIP_KEYS[row.reason])}>
                <WarningTriangleIcon size={12} />
              </span>
            </TipAnchor>
          </span>
        </li>
      );
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}
