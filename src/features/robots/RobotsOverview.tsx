// The robots.txt panel's first and last word (owner request, 2026-12-03). First, one sentence that says what the file
// asks of each kind of crawler ("Open to Search engines and AI search. Closed to AI training."), with what that means
// behind its "?", tinted as a warning with why in its tip when search engines are shut out. Last, a button that shows
// the robots.txt the panel writes, exactly, highlighted as code, in a dialog.
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { CodeBlock } from '../../ui/CodeBlock';
import HelpTip from '../../ui/HelpTip';
import { CodeIcon, WarningTriangleIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { useState } from 'react';
import { ROBOTS_HELP } from './robotsHelp';
import { summarize, type KindOpenness } from './robotsSummary';

const KIND_NAMES: Readonly<Record<CrawlerKind, MessageKey>> = {
  search: 'seo.robots.search',
  'ai-training': 'seo.robots.aiTraining',
  'ai-search': 'seo.robots.aiSearch',
};

const CLAUSES: readonly { readonly openness: KindOpenness; readonly key: MessageKey }[] = [
  { openness: 'open', key: 'seo.robots.summary.open' },
  { openness: 'partly', key: 'seo.robots.summary.partly' },
  { openness: 'closed', key: 'seo.robots.summary.closed' },
];

export function RobotsSummary({ outline }: { readonly outline: RobotsOutline }) {
  const translate = useTranslate();
  const format = useFormat();
  const summaries = summarize(outline);
  const clauses = CLAUSES.flatMap(({ openness, key }) => {
    const names = summaries.filter((each) => each.openness === openness).map((each) => translate(KIND_NAMES[each.kind]));
    return names.length === 0 ? [] : [translate(key, { names: format.formatList(names, 'and') })];
  });
  assert(clauses.length > 0, 'RobotsSummary: every kind of crawler lands in one clause');
  const searchClosed = summaries.some((each) => each.kind === 'search' && each.openness === 'closed');
  const sentence = <span className="robots-summary-text">{clauses.join(' ')}</span>;
  return (
    <div className={searchClosed ? 'robots-summary robots-summary-warn' : 'robots-summary'} data-robots-summary data-robots-setting="summary">
      {searchClosed && (
        <TipAnchor text={translate('seo.robots.summary.searchClosed')} className="robots-warn-tip">
          <span className="robots-warn" tabIndex={0} role="img" aria-label={translate('seo.robots.summary.searchClosed')}>
            <WarningTriangleIcon size={13} />
          </span>
        </TipAnchor>
      )}
      {sentence}
      <HelpTip text={translate(ROBOTS_HELP.summary.key)} />
    </div>
  );
}

/** "Preview robots.txt": the exact text the panel writes, highlighted, in a dialog. Nothing in it can be changed. */
export function RobotsPreview({ file, text }: { readonly file: string; readonly text: string }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const title = translate('seo.robots.preview');
  return (
    <>
      <button
        type="button"
        className="robots-text-button robots-preview-button"
        data-robots-setting="preview"
        data-robots-preview-open
        onClick={() => setOpen(true)}
      >
        <CodeIcon size={12} />
        {title}
      </button>
      {open && (
        <Popup className="modal robots-preview-dialog" role="dialog" label={title} onClose={() => setOpen(false)}>
          {({ close }) => (
            <>
              <div className="modal-header">{title}</div>
              <div className="modal-body robots-preview-body" data-robots-preview={file}>
                <CodeBlock text={text} language="robots" filename={file} label={file} />
              </div>
              <div className="modal-footer">
                <button type="button" className="primary" onClick={close}>
                  {translate('seo.robots.preview.done')}
                </button>
              </div>
            </>
          )}
        </Popup>
      )}
    </>
  );
}
