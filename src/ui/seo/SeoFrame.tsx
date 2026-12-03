// What the two editors share around their controls: the one status line saying how the site makes the file,
// with a single tip holding everything else (what the file is for, where it is made, the notes), the `{}` toggle
// between the view and the text and the `⋯` of quiet tools at its end; under it, for a file made by code, the pill
// saying what is shown and the one action that fits (generatedHeader.tsx); and the shapes drawn while the first
// read is on its way.
import type { ReactNode } from 'react';
import type { SeoNote } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../EmptyState';
import { ErrorToast } from '../ErrorToast';
import HelpTip from '../HelpTip';
import InfoHint from '../InfoHint';
import TipAnchor from '../TipAnchor';
import type { Translator } from '../../lib/i18n/localeContext';
import { BracesIcon } from '../Icons';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { FileChip, type ChipFile } from '../FileChip';
import { noteText } from './seoText';
import './seo.css';

export interface SeoStatusProps {
  /** One line in plain words: how the site makes the file, and for a sitemap how many pages it lists. */
  readonly sentence: string;
  /** What makes the file, as a small mark before the line (a package, code, a file). */
  readonly icon?: ReactNode;
  /** Everything else worth knowing, in the one tip beside the line: what the file is for, where it is made, notes. */
  readonly details: readonly string[];
  /** Something in the details needs a look (a conflict, no site address): the tip's mark is tinted. */
  readonly warn: boolean;
  /** What is shown, for a file made by code: the pill (GeneratedPill), on the line under the sentence. */
  readonly state?: ReactNode;
  /** The one action that fits the state (the build button), at the end of the pill's line. */
  readonly step?: ReactNode;
  /** The `⋯` of quiet tools, after the `{}` toggle. */
  readonly menu?: ReactNode;
  /** The `{}` toggle; undefined when there is nothing to show as text. */
  readonly code: { readonly on: boolean; readonly toggle: () => void; readonly show: string; readonly hide: string } | undefined;
  /** The file the editor reads and writes, named in place of the sentence (the robots.txt editor). */
  readonly file?: ChipFile | undefined;
}

export function SeoChip({ label, help, tone }: { readonly label: string; readonly help: string; readonly tone?: 'plain' | 'warn' }) {
  return (
    <span className={tone === 'warn' ? 'seo-chip seo-chip-warn' : 'seo-chip'}>
      {label}
      <InfoHint text={help} />
    </span>
  );
}

const QUIET_NOTES: ReadonlySet<SeoNote['code']> = new Set(['cloudflare', 'environments', 'not-enabled', 'base-path', 'site-computed']);

/** The notes as sentences for the status tip, and whether any of them asks for a look. */
export function notesDetails(translate: Translator, notes: readonly SeoNote[]): { readonly lines: readonly string[]; readonly warn: boolean } {
  const lines = notes.map((note) => {
    const text = noteText(translate, note);
    return `${text.label}: ${text.help}`;
  });
  return { lines, warn: notes.some((note) => !QUIET_NOTES.has(note.code)) };
}

export function SeoStatus({ sentence, icon, details, warn, state, step, menu, code, file }: SeoStatusProps) {
  const text = details.filter((line) => line.length > 0).join(' ');
  return (
    <div className="seo-head" data-seo-status>
      <div className="seo-head-row">
        <div className="seo-heading">
          {file === undefined ? (
            <>
              {icon !== undefined && (
                <span className="seo-source-icon" aria-hidden="true">
                  {icon}
                </span>
              )}
              <span className="seo-made" data-seo-sentence>
                {sentence}
              </span>
            </>
          ) : (
            <FileChip file={file} />
          )}
          {text.length > 0 && (
            <span className={warn ? 'seo-status-tip seo-status-warn' : 'seo-status-tip'}>
              <InfoHint text={text} />
            </span>
          )}
        </div>
        {code !== undefined && (
          <TipAnchor text={code.on ? code.hide : code.show}>
            <button
              type="button"
              className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
              aria-pressed={code.on}
              aria-label={code.show}
              data-seo-code-toggle
              onClick={code.toggle}
            >
              <BracesIcon size={13} />
            </button>
          </TipAnchor>
        )}
        {menu}
      </div>
      {(state !== undefined || step !== undefined) && (
        <div className="seo-head-state" data-seo-state>
          {state}
          {step}
        </div>
      )}
    </div>
  );
}

export function SeoSection({
  title,
  help,
  note,
  action,
  children,
}: {
  readonly title: string;
  readonly help?: string;
  /** A quiet word beside the title that holds for the whole section ("Set by code"), with why in its tip. */
  readonly note?: { readonly label: string; readonly tip: string } | undefined;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="seo-section" aria-label={title}>
      <div className="seo-section-head">
        <h4>
          {title}
          {help !== undefined && <HelpTip text={help} />}
          {note !== undefined && (
            <TipAnchor text={note.tip} className="seo-tag-anchor">
              <span className="seo-section-note" tabIndex={0} data-seo-section-note>
                {note.label}
              </span>
            </TipAnchor>
          )}
        </h4>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The project could not be described: the toast says so once, and the card offers another try. */
export function SeoUnavailable({ icon, reason, onRetry }: { readonly icon: ReactNode; readonly reason: string | undefined; readonly onRetry: () => void }) {
  const translate = useTranslate();
  return (
    <>
      <ErrorToast message={reason === undefined ? translate('seo.loadFailed') : undefined} />
      <EmptyState
        icon={icon}
        title={translate('seo.loadFailed')}
        {...(reason === undefined ? {} : { description: reason })}
        action={
          <button type="button" className="seo-button" onClick={onRetry}>
            {translate('seo.retry')}
          </button>
        }
      />
    </>
  );
}

export function SeoSkeleton() {
  return (
    <div className="seo">
      <div className="seo-head">
        <Skeleton width="45%" height="15px" />
        <Skeleton width="70%" height="11px" />
      </div>
      <SkeletonRows count={6} row={(width) => <Skeleton width={`${width}%`} height="28px" />} />
    </div>
  );
}
