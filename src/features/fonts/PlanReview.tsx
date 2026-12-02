// Every change a setup makes, before it is made: the font files it adds, the entry it appends to astro.config
// and the tag it adds to the head component, the code shown highlighted. "Added" here is what will be
// written; whether the site then builds is only known once a build has run, and the screen says so.
import type { FontChangeView, FontPlan } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeBlock } from '../../ui/CodeBlock';
import InfoHint from '../../ui/InfoHint';

function ChangeRow({ change }: { readonly change: FontChangeView }) {
  const translate = useTranslate();
  const title =
    change.kind === 'add-file'
      ? translate('fonts.review.addFile', { file: change.file })
      : change.kind === 'edit-config'
        ? translate('fonts.review.editConfig', { file: change.file })
        : translate('fonts.review.editHead', { file: change.file });
  return (
    <div className="fonts-change" data-change={change.kind}>
      <span className="fonts-change-title">{title}</span>
      {change.added !== undefined && (
        <CodeBlock text={change.added} language={change.kind === 'edit-head' ? 'astro' : 'javascript'} className="seo-preview" label={title} />
      )}
    </div>
  );
}

export function PlanReview({ plan }: { readonly plan: FontPlan }) {
  const translate = useTranslate();
  return (
    <div className="fonts-review">
      <span className="fonts-label">
        {translate('fonts.review.intro')}
        <InfoHint text={translate('fonts.review.buildHelp')} />
      </span>
      {plan.changes.map((change) => (
        <ChangeRow key={`${change.kind}:${change.file}`} change={change} />
      ))}
    </div>
  );
}
