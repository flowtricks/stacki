// What the two editors share around their controls: the one status line saying how the site makes the file,
// with a single tip holding everything else (what the file is for, where it is made, the notes), a quiet tag for
// where a generated result came from, the `{}` toggle between the view and the text, and the shapes drawn while
// the first read is on its way.
import type { ReactNode } from 'react';
import type { SeoNote } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../EmptyState';
import { ErrorToast } from '../ErrorToast';
import InfoHint from '../InfoHint';
import TipAnchor from '../TipAnchor';
import type { Translator } from '../../lib/i18n/localeContext';
import type { OriginTag } from './generatedChoice';
import { BracesIcon } from '../Icons';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { SeoFileChip, type SeoFile } from './SeoFileChip';
import { noteText } from './seoText';
import './seo.css';

export interface SeoStatusProps {
  /** One line in plain words: how the site makes the file, and for a sitemap how many pages it lists. */
  readonly sentence: string;
  /** Everything else worth knowing, in the one tip beside the line: what the file is for, where it is made, notes. */
  readonly details: readonly string[];
  /** Something in the details needs a look (a conflict, no site address): the tip's mark is tinted. */
  readonly warn: boolean;
  /** Where the shown result came from (Live, Preview, Last build), when the file is made by code. */
  readonly tag?: OriginTag | undefined;
  /** Small tools before the `{}` toggle (Refresh). */
  readonly tools?: ReactNode;
  /** The `{}` toggle; undefined when there is nothing to show as text. */
  readonly code: { readonly on: boolean; readonly toggle: () => void; readonly show: string; readonly hide: string } | undefined;
  /** The file the editor reads and writes, named in place of the sentence (the robots.txt editor). */
  readonly file?: SeoFile | undefined;
}

export function SeoChip({ label, help, tone }: { readonly label: string; readonly help: string; readonly tone?: 'plain' | 'warn' }) {
  return (
    <span className={tone === 'warn' ? 'seo-chip seo-chip-warn' : 'seo-chip'}>
      {label}
      <InfoHint text={help} />
    </span>
  );
}

/** A quiet tag whose explanation is a tip, never a paragraph. */
export function SeoTag({ tag }: { readonly tag: OriginTag }) {
  return (
    <TipAnchor text={tag.tip} className="seo-tag-anchor">
      <span className={tag.tone === 'warn' ? 'seo-tag seo-tag-warn' : 'seo-tag'} tabIndex={0} data-seo-tag={tag.tone}>
        {tag.label}
      </span>
    </TipAnchor>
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

export function SeoStatus({ sentence, details, warn, tag, tools, code, file }: SeoStatusProps) {
  const text = details.filter((line) => line.length > 0).join(' ');
  return (
    <div className="seo-head" data-seo-status>
      <div className="seo-head-row">
        <div className="seo-heading">
          {file === undefined ? (
            <span className="seo-made" title={sentence} data-seo-sentence>
              {sentence}
            </span>
          ) : (
            <SeoFileChip file={file} />
          )}
          {text.length > 0 && (
            <span className={warn ? 'seo-status-tip seo-status-warn' : 'seo-status-tip'}>
              <InfoHint text={text} />
            </span>
          )}
          {tag !== undefined && <SeoTag tag={tag} />}
        </div>
        {tools}
        {code !== undefined && (
          <button
            type="button"
            className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
            aria-pressed={code.on}
            aria-label={code.show}
            title={code.on ? code.hide : code.show}
            data-seo-code-toggle
            onClick={code.toggle}
          >
            <BracesIcon size={13} />
          </button>
        )}
      </div>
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
