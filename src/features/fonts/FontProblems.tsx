// "Needs attention": what the mismatch finder found, each as one plain line with its explanation in a tip and
// where it is. Shown only when there is something to show. A page that asks for a font that is not set up
// (Astro's FontFamilyNotFound) can be fixed here: "Set it up" opens Add a font with that variable chosen.
import type { FontProblem } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import InfoHint from '../../ui/InfoHint';
import { WarningTriangleIcon } from '../../ui/Icons';
import { SeoSection } from '../../ui/seo/SeoFrame';
import type { AddFontStart } from './AddFontDialog';
import { problemText } from './fontsText';

export function FontProblems({
  problems,
  canFix,
  onFix,
}: {
  readonly problems: readonly FontProblem[];
  readonly canFix: boolean;
  readonly onFix: (start: AddFontStart) => void;
}) {
  const translate = useTranslate();
  if (problems.length === 0) {
    return undefined;
  }
  return (
    <SeoSection title={translate('fonts.attention')}>
      <div className="seo-list">
        {problems.map((problem, index) => {
          const text = problemText(translate, problem);
          const fixable = canFix && problem.code === 'tag-not-configured';
          return (
            <div
              key={`${problem.code}:${problem.subject}:${problem.file ?? ''}:${problem.line ?? index}`}
              className="fonts-finding"
              data-problem={problem.code}
            >
              <WarningTriangleIcon size={13} />
              <div className="fonts-finding-text">
                <span className="fonts-finding-label">
                  {text.label}
                  <InfoHint text={text.help} />
                </span>
                {problem.file !== undefined && (
                  <span className="fonts-use-file" title={problem.file}>
                    {`${problem.file.split('/').at(-1) ?? problem.file}${problem.line === undefined ? '' : `:${problem.line}`}`}
                  </span>
                )}
              </div>
              {fixable && (
                <button type="button" className="seo-button" onClick={() => onFix({ cssVariable: problem.subject, tag: 'exists' })}>
                  {translate('fonts.problem.fix')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </SeoSection>
  );
}
