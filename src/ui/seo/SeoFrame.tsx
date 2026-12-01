// What the two editors share around their controls: the heading with the one line saying how the site makes
// the file, the `{}` toggle between the controls and the source, the short notes (each with its explanation in
// a tip, never a paragraph), and the shapes drawn while the first read is on its way.
import type { ReactNode } from 'react';
import type { SeoNote } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../EmptyState';
import { ErrorToast } from '../ErrorToast';
import InfoHint from '../InfoHint';
import { BracesIcon } from '../Icons';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { noteText } from './seoText';
import './seo.css';

export interface SeoHeaderProps {
  /** What the file is for. The panel's own header already names the view, so no title is repeated here. */
  readonly help: string;
  readonly madeBy: string;
  readonly notes: readonly SeoNote[];
  /** Further chips of the editor's own, before the notes. */
  readonly chips?: ReactNode;
  /** The `{}` toggle; undefined when the person may not see code or there is none. */
  readonly code: { readonly on: boolean; readonly toggle: () => void } | undefined;
}

export function SeoChip({ label, help, tone }: { readonly label: string; readonly help: string; readonly tone?: 'plain' | 'warn' }) {
  return (
    <span className={tone === 'warn' ? 'seo-chip seo-chip-warn' : 'seo-chip'}>
      {label}
      <InfoHint text={help} />
    </span>
  );
}

const QUIET_NOTES: ReadonlySet<SeoNote['code']> = new Set(['cloudflare', 'environments', 'not-enabled']);

export function SeoHeader({ help, madeBy, notes, chips, code }: SeoHeaderProps) {
  const translate = useTranslate();
  return (
    <div className="seo-head">
      <div className="seo-head-row">
        <div className="seo-heading">
          <span className="seo-made" title={madeBy}>
            {madeBy}
          </span>
          <InfoHint text={help} />
        </div>
        {code !== undefined && (
          <button
            type="button"
            className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
            aria-pressed={code.on}
            aria-label={translate('seo.code.show')}
            title={translate(code.on ? 'seo.code.hide' : 'seo.code.show')}
            onClick={code.toggle}
          >
            <BracesIcon size={13} />
          </button>
        )}
      </div>
      {(notes.length > 0 || chips !== undefined) && (
        <div className="seo-chips">
          {chips}
          {notes.map((note) => (
            <SeoChip key={`${note.code}:${note.detail}`} {...noteText(translate, note)} tone={QUIET_NOTES.has(note.code) ? 'plain' : 'warn'} />
          ))}
        </div>
      )}
    </div>
  );
}

export function SeoSection({
  title,
  help,
  action,
  children,
}: {
  readonly title: string;
  readonly help?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="seo-section" aria-label={title}>
      <div className="seo-section-head">
        <h4>
          {title}
          {help !== undefined && <InfoHint text={help} />}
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
