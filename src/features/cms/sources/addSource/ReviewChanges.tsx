// Review changes: every file a source change writes, as highlighted code, before anything is written. The lines the
// change wrote sit on a green fill (a new file is all new), a removed file is named on a red fill, and a file kept as
// the person edited it says so in a tooltip. Fills, never borders (the app's rule). Long files scroll in their own
// box, which keeps its scrollbar's room, so nothing shifts as it appears.
import { assert } from '../../../../../shared/core/assert';
import type { PlannedFile } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import { CodeTokens, useCodeLines } from '../../../../ui/CodeBlock';
import { languageFor } from '../../../../ui/codeHighlight';
import { FileIcon } from '../../../../ui/Icons';
import { SkeletonRows } from '../../../../ui/Skeleton';
import TipAnchor from '../../../../ui/TipAnchor';

/** Placeholder rows while the plan is read. Every line of a planned file is drawn: a review hides nothing. */
const REVIEW_SKELETON_ROWS = 6;

export function ReviewChanges(props: { readonly files: readonly PlannedFile[] | undefined }) {
  const translate = useTranslate();
  if (props.files === undefined) {
    return (
      <div className="add-source-review" aria-busy="true">
        <SkeletonRows count={REVIEW_SKELETON_ROWS} />
      </div>
    );
  }
  return (
    <div className="add-source-review">
      {props.files.map((file) => (
        <ReviewFile key={file.path} file={file} translate={translate} />
      ))}
    </div>
  );
}

function ReviewFile(props: { readonly file: PlannedFile; readonly translate: Translator }) {
  const { file, translate } = props;
  return (
    <section className={`add-source-file is-${file.action}`} aria-label={file.path}>
      <TipAnchor text={file.action === 'keep' ? translate('cmsSources.review.keptTip') : undefined}>
        <header className="add-source-file-head">
          <FileIcon size={13} />
          <span className="add-source-file-path">{file.path}</span>
          <span className="add-source-file-action">{actionLabel(file.action, translate)}</span>
        </header>
      </TipAnchor>
      {file.action === 'create' || file.action === 'change' ? <ReviewCode file={file} /> : undefined}
    </section>
  );
}

function ReviewCode(props: { readonly file: PlannedFile }) {
  const { file } = props;
  const lines = useCodeLines(file.text, languageFor(file.path));
  const changed = new Set<number>();
  for (const range of file.changed) {
    assert(range.from <= range.to, 'A changed range runs forward');
    for (let line = range.from; line <= range.to; line += 1) {
      changed.add(line);
    }
  }
  const count = file.text.split('\n').length;
  return (
    <pre className="add-source-code" tabIndex={0} aria-label={file.path}>
      <code>
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={`add-source-line${changed.has(index + 1) ? ' is-new' : ''}`}>
            <span className="add-source-line-number" aria-hidden="true">
              {index + 1}
            </span>
            <span className="add-source-line-text">
              <CodeTokens line={lines[index]} />
              {lines[index] === undefined ? (file.text.split('\n')[index] ?? '') : undefined}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}

function actionLabel(action: PlannedFile['action'], translate: Translator): string {
  switch (action) {
    case 'create':
      return translate('cmsSources.review.create');
    case 'change':
      return translate('cmsSources.review.change');
    case 'keep':
      return translate('cmsSources.review.keep');
    case 'remove':
      return translate('cmsSources.review.remove');
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
