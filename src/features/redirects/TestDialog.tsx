// "Test an address": type an address on the site and see, as it is typed, where a visitor who opens it ends up: each
// redirect on the way (old → new, with its status number and a "?" on what the numbers mean) and the end, a page, a
// link to another site, no page at all, or a loop. Worked out from the list as it stands, without a server
// (shared/properties/redirects/redirectMatch.ts), so it answers for the published site's rules, not the preview's.
import { useMemo, useState } from 'react';
import { traceRedirects, type TraceEnd } from '../../../shared/properties/redirects/redirectMatch';
import type { RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { CodeInline } from '../../ui/CodeBlock';
import HelpTip from '../../ui/HelpTip';
import { ArrowRightIcon, ExternalIcon, FileIcon, RepeatIcon, WarningTriangleIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import { markAutofocus } from './redirectsText';

function endText(translate: Translator, end: TraceEnd): string {
  switch (end.kind) {
    case 'page':
      return translate('redirects.test.page', { address: end.address });
    case 'external':
      return translate('redirects.test.external', { address: end.address });
    case 'missing':
      return translate('redirects.test.missing', { address: end.address });
    case 'loop':
      return translate('redirects.test.loop');
    default: {
      const exhaustive: never = end;
      return exhaustive;
    }
  }
}

function EndIcon({ end }: { readonly end: TraceEnd }) {
  switch (end.kind) {
    case 'page':
      return <FileIcon size={12} />;
    case 'external':
      return <ExternalIcon size={12} />;
    case 'missing':
      return <WarningTriangleIcon size={12} />;
    case 'loop':
      return <RepeatIcon size={12} />;
    default: {
      const exhaustive: never = end;
      return exhaustive;
    }
  }
}

export function TestDialog({ state, start, onClose }: { readonly state: RedirectsState; readonly start: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const [address, setAddress] = useState(start);
  const typed = address.trim();
  const path = typed.length === 0 ? '' : typed.startsWith('/') ? typed : `/${typed}`;
  const trace = useMemo(() => {
    if (path.length === 0) {
      return undefined;
    }
    const rules = state.rules.filter((rule) => rule.lock !== 'code' && rule.to.length > 0);
    return traceRedirects(rules, path, { pages: state.pages, routes: state.routes, winner: state.target.kind === 'file' ? 'first' : 'last' });
  }, [path, state]);
  const title = translate('redirects.test.title');
  return (
    <Popup className="modal redirects-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body redirects-dialog-body">
            <div className="redirects-field">
              <span className="redirects-label" data-help-for="test-address">
                <span className="redirects-label-text">{translate('redirects.test.address')}</span>
                <HelpTip text={translate('redirects.test.addressHelp')} />
              </span>
              <input
                type="text"
                className="redirects-input"
                data-control="test-address"
                value={address}
                placeholder="/old-page"
                spellCheck={false}
                aria-label={translate('redirects.test.address')}
                // A modal window gives its first focus to the element marked `autofocus` (showModal), else to its first
                // focusable one, which here is a "?" whose tip would open at once; React's autoFocus sets no attribute.
                ref={markAutofocus}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setAddress(event.target.value)}
              />
            </div>
            {trace !== undefined && (
              <ol className="redirects-trace" data-trace={trace.end.kind}>
                {trace.steps.map((step, index) => (
                  <li key={`${index}:${step.from}`} className="redirects-trace-step">
                    <CodeInline text={step.from} className="redirects-import-address" />
                    <ArrowRightIcon size={11} className="redirects-arrow" />
                    <CodeInline text={step.to} className="redirects-import-address" />
                    <span className="redirects-code" data-help-for="test-code">
                      {step.status}
                      {index === 0 && <HelpTip text={translate('redirects.test.codeHelp')} />}
                    </span>
                  </li>
                ))}
                <li className={`redirects-trace-end is-${trace.end.kind}`}>
                  <EndIcon end={trace.end} />
                  <span className="redirects-trace-text">{endText(translate, trace.end)}</span>
                </li>
              </ol>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" data-control="dialog-cancel" onClick={close}>
              {translate('redirects.dialog.close')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
