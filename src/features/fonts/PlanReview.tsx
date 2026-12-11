// Every change, before it is made: the font files it adds or deletes, the code it adds to or takes out of
// astro.config, a head component or a stylesheet, highlighted; then what it leaves alone but the person should
// know (styles that still name a removed font, weights the site uses that a change takes away, an older setup
// that still loads). "Added" is what will be written; whether the site then builds is only known once a build
// has run, and the tip says so.
import type { FontChangeView, FontNote, FontPlan } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { CodeBlock } from '../../ui/CodeBlock';
import { useGrowingSlice } from '../../ui/growingSlice';
import InfoHint from '../../ui/InfoHint';
import { WarningTriangleIcon } from '../../ui/Icons';
import { weightWord } from './fontWords';
import { useScrollBoxRef } from './useFontsScreen';

/** Files and notes drawn first, and added per scroll step: a review of any size is read to its end. */
const REVIEW_BATCH = 30;

const TITLE_KEYS: Readonly<Record<FontChangeView['kind'], MessageKey>> = {
  'add-file': 'fonts.review.addFile',
  'remove-file': 'fonts.review.removeFile',
  'edit-config': 'fonts.review.editConfig',
  'edit-head': 'fonts.review.editHead',
  'edit-css': 'fonts.review.editCss',
};

function languageOf(change: FontChangeView): 'astro' | 'css' | 'javascript' {
  return change.kind === 'edit-head' ? 'astro' : change.kind === 'edit-css' ? 'css' : 'javascript';
}

function ChangeRow({ change }: { readonly change: FontChangeView }) {
  const translate = useTranslate();
  // An edit that also takes code out is a change, not an addition.
  const key = change.kind === 'edit-config' && change.removed !== undefined ? 'fonts.review.editCss' : TITLE_KEYS[change.kind];
  const title = translate(key, { file: change.file });
  return (
    <div className="fonts-change" data-change={change.kind}>
      <span className="fonts-change-title">{title}</span>
      {change.removed !== undefined && (
        <div className="fonts-change-code" data-code="removed">
          <span className="fonts-change-tag">{translate('fonts.review.takesOut')}</span>
          <CodeBlock text={change.removed} language={languageOf(change)} className="seo-preview" label={title} />
        </div>
      )}
      {change.added !== undefined && (
        <div className="fonts-change-code" data-code="added">
          {change.removed !== undefined && <span className="fonts-change-tag">{translate('fonts.review.puts')}</span>}
          <CodeBlock text={change.added} language={languageOf(change)} className="seo-preview" label={title} />
        </div>
      )}
    </div>
  );
}

function noteText(translate: ReturnType<typeof useTranslate>, note: FontNote): string {
  const where = note.file === undefined ? '' : `${note.file.split('/').at(-1) ?? note.file}${note.line === undefined ? '' : `:${note.line}`}`;
  switch (note.kind) {
    case 'css-use':
      return translate('fonts.note.cssUse', { subject: note.subject, where });
    case 'weight-in-use':
      return translate('fonts.note.weightInUse', { weight: weightWord(translate, Number(note.subject)), count: note.count });
    case 'italic-in-use':
      return translate('fonts.note.italicInUse', { count: note.count });
    case 'old-setup-stays':
      return translate('fonts.note.oldSetupStays', { family: note.subject, where });
    case 'file-kept':
      return translate('fonts.note.fileKept', { where });
    default: {
      const exhaustive: never = note.kind;
      return exhaustive;
    }
  }
}

export function PlanReview({ plan }: { readonly plan: FontPlan }) {
  const translate = useTranslate();
  // One list as it grows: every file the change writes, then every note.
  const total = plan.changes.length + plan.notes.length;
  const slice = useGrowingSlice('review', total, REVIEW_BATCH);
  const listRef = useScrollBoxRef(slice.rootRef);
  return (
    <div className="fonts-review" ref={listRef}>
      <span className="fonts-label">
        {translate('fonts.review.intro')}
        <InfoHint text={translate('fonts.review.buildHelp')} />
      </span>
      {plan.changes.slice(0, slice.shown).map((change) => (
        <ChangeRow key={`${change.kind}:${change.file}`} change={change} />
      ))}
      {plan.notes.slice(0, Math.max(0, slice.shown - plan.changes.length)).map((note, index) => (
        <div key={`${note.kind}:${note.subject}:${note.file ?? ''}:${note.line ?? index}`} className="fonts-note" data-note={note.kind}>
          <WarningTriangleIcon size={12} />
          <span>{noteText(translate, note)}</span>
        </div>
      ))}
      {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
    </div>
  );
}
