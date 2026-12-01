// The panel a change marker opens in the Files editor (fileChangeMarkers.ts): the change's old lines on red and its new
// lines on green, between a few unchanged ones, each row with its line number before and after, coloured as its file's
// language and with the changed words marked, as every diff in Stacki draws them (`history-diff-*`, ui/DiffCode.tsx).
// The editor gives the element; this component fills it through a portal, so it keeps the app's language and tooltips.
import { useMemo, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useCodeLines } from '../../ui/CodeBlock';
import { languageFor } from '../../ui/codeHighlight';
import { DiffCode } from '../../ui/DiffCode';
import { wordRangesByRow } from '../../ui/diffWords';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, ResetIcon } from '../../ui/Icons';
import type { FileChangeBridge, FileChangePanelState } from './fileChangeMarkers';
import { FilesTipButton } from './FilesTipButton';
// The markers' and the panel's own rules: the Code panel draws them too, without the Files views that also load them.
import './files.css';

export function FileChangePanelPortal({ bridge, path }: { readonly bridge: FileChangeBridge; readonly path: string }) {
  const panel = useSyncExternalStore(bridge.subscribe, bridge.panel);
  return panel === undefined ? undefined : createPortal(<FileChangePanel panel={panel} path={path} />, panel.host);
}

function FileChangePanel({ panel, path }: { readonly panel: FileChangePanelState; readonly path: string }) {
  const translate = useTranslate();
  const { rows } = panel;
  const words = useMemo(() => wordRangesByRow(rows), [rows]);
  // Both sides are coloured as one text, as the history diff does: a parser recovers past the seam between them.
  const lines = useCodeLines(rows.map((row) => row.text).join('\n'), languageFor(path));
  return (
    <div className="files-change-frame" data-kind={panel.kind}>
      <div className="files-change-head">
        <span className="files-change-title">{translate('workspace.files.changes.title')}</span>
        <span className="files-change-position">{translate('workspace.files.changes.position', { index: panel.index + 1, count: panel.count })}</span>
        <span className="files-change-actions">
          <FilesTipButton label={translate('workspace.files.changes.revert')} onClick={panel.revert}>
            <ResetIcon size={13} />
          </FilesTipButton>
          <FilesTipButton label={translate('workspace.files.changes.next')} disabled={panel.count < 2} onClick={() => panel.step('next')}>
            <ChevronDownIcon size={13} />
          </FilesTipButton>
          <FilesTipButton label={translate('workspace.files.changes.previous')} disabled={panel.count < 2} onClick={() => panel.step('previous')}>
            <ChevronUpIcon size={13} />
          </FilesTipButton>
          <FilesTipButton label={translate('workspace.files.changes.close')} onClick={panel.close}>
            <CloseIcon size={13} />
          </FilesTipButton>
        </span>
      </div>
      <div className="history-diff-scroll" tabIndex={0} aria-label={translate('workspace.files.changes.title')}>
        <div className="history-diff-lines">
          {rows.map((row, index) => (
            <div key={index} className={`history-diff-line ${row.kind}`}>
              <span className="history-diff-number">{row.kind === 'added' ? '' : row.before}</span>
              <span className="history-diff-number">{row.kind === 'deleted' ? '' : row.after}</span>
              <span className="history-diff-sign">{row.kind === 'added' ? '+' : row.kind === 'deleted' ? '−' : ' '}</span>
              <DiffCode text={row.text} line={lines[index]} marks={words.get(index)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
