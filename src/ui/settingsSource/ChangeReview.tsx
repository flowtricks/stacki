// "Review changes": the lines a change takes out of a file and the lines it puts in, highlighted as code, before
// anything is written. Every other line of the file stays as it is, so this is the whole change. Shared by the
// Site settings and Redirects screens.
import type { ReactNode } from 'react';
import type { ChangePreview } from '../../../shared/properties/siteSettings/changePreview';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeBlock } from '../CodeBlock';
import { sourceLanguage } from './SourceCodeView';
import './settingsSource.css';

export function ChangeReview({ changes, children }: { readonly changes: readonly ChangePreview[]; readonly children?: ReactNode }) {
  const translate = useTranslate();
  return (
    <div className="source-review" data-review="">
      {changes.length === 0 && <div className="source-review-same">{translate('settingsSource.review.same')}</div>}
      {changes.map((change) => (
        <div key={change.file} className="source-change" data-file={change.file}>
          <span className="source-change-title">
            {change.created
              ? translate('settingsSource.review.creates', { file: change.file })
              : translate('settingsSource.review.edits', { file: change.file, line: change.line })}
          </span>
          {change.removed.length > 0 && (
            <CodeBlock
              text={change.removed.join('\n')}
              language={sourceLanguage(change.file)}
              className="source-lines source-lines-removed"
              label={translate('settingsSource.review.removed')}
            />
          )}
          {change.added.length > 0 && (
            <CodeBlock
              text={change.added.join('\n')}
              language={sourceLanguage(change.file)}
              className="source-lines source-lines-added"
              label={translate('settingsSource.review.added')}
            />
          )}
          {change.more > 0 && <span className="source-change-more">{translate('settingsSource.review.more', { count: change.more })}</span>}
        </div>
      ))}
      {children}
    </div>
  );
}
