// "Needs attention": only what is real and has a fix, one plain line each with its reason as a tip on the text and
// one button that fixes it. Shown only when there is something to show; what the finder could not check (a list
// or a tag built by code) is not a problem the person can act on here and is left to the `{}` view.
import type { FontProblem, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { choiceDialog } from '../../ui/ConfirmDialog';
import { useGrowingSlice } from '../../ui/growingSlice';
import { WarningTriangleIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import type { FontAction } from './fontActions';
import { ACTIONABLE_PROBLEMS, problemText } from './fontsText';
import { useScrollBoxRef } from './useFontsScreen';

/** Problems drawn first, and added per scroll step: every problem is reached. */
const PROBLEMS_BATCH = 100;

interface Fix {
  readonly label: MessageKey;
  readonly run: () => void;
}

function fixOf(problem: FontProblem, state: FontsState, translate: ReturnType<typeof useTranslate>, act: (action: FontAction) => void): Fix | undefined {
  const families = state.families.flatMap((family) => (family.kind === 'family' ? [family] : []));
  switch (problem.code) {
    case 'tag-not-configured':
      return {
        label: 'fonts.problem.fix',
        run: () => act({ kind: 'add', start: { mode: { kind: 'add' }, cssVariable: problem.subject, tag: 'exists', search: undefined, files: [] } }),
      };
    case 'no-tag': {
      const head = state.heads[0]?.file;
      return head === undefined
        ? undefined
        : {
            label: 'fonts.problem.fixTag',
            run: () =>
              act({
                kind: 'review',
                title: translate('fonts.change.tagTitle', { file: head }),
                deleteSwitch: false,
                state,
                changeOf: (current) => ({ kind: 'tag', revision: current.revision, cssVariable: problem.subject, head }),
              }),
          };
    }
    case 'file-missing': {
      const owner = families.find((family) => family.faces.some((face) => face.file === problem.subject));
      return owner === undefined
        ? undefined
        : {
            label: 'fonts.problem.fixReplace',
            run: () =>
              act({
                kind: 'add',
                start: {
                  mode: { kind: 'replace', cssVariable: owner.cssVariable, family: owner.name },
                  cssVariable: undefined,
                  tag: 'exists',
                  search: undefined,
                  files: [],
                },
              }),
          };
    }
    case 'name-not-loaded':
      return {
        label: 'fonts.problem.fixAdd',
        run: () => act({ kind: 'add', start: { mode: { kind: 'add' }, cssVariable: undefined, tag: 'add', search: problem.subject, files: [] } }),
      };
    case 'variable-undefined': {
      const role = state.roles.find((each) => each.variable === problem.subject);
      if (role === undefined || !role.editable || families.length === 0) {
        return undefined;
      }
      return {
        label: 'fonts.problem.fixConnect',
        run: () => {
          void choiceDialog({
            title: translate('fonts.problem.connectTitle', { role: role.variable }),
            choices: families.map((family, index) => ({ id: family.cssVariable, label: family.name, recommended: index === 0 })),
          }).then((chosen) => {
            if (chosen === undefined) {
              return;
            }
            act({
              kind: 'review',
              title: translate('fonts.change.connectTitle', {
                role: role.variable,
                family: families.find((each) => each.cssVariable === chosen)?.name ?? chosen,
              }),
              deleteSwitch: false,
              state,
              changeOf: (current) => ({ kind: 'connect', revision: current.revision, role: role.variable, cssVariable: chosen }),
            });
          });
        },
      };
    }
    case 'duplicate-variable':
    case 'tag-computed':
    case 'config-code':
    case 'config-unreadable':
      return undefined;
    default: {
      const exhaustive: never = problem.code;
      return exhaustive;
    }
  }
}

export function FontProblems({ state, canFix, act }: { readonly state: FontsState; readonly canFix: boolean; readonly act: (action: FontAction) => void }) {
  const translate = useTranslate();
  const problems = state.problems.filter((problem) => ACTIONABLE_PROBLEMS.has(problem.code));
  const slice = useGrowingSlice('problems', problems.length, PROBLEMS_BATCH);
  const listRef = useScrollBoxRef(slice.rootRef);
  if (problems.length === 0) {
    return undefined;
  }
  return (
    <SeoSection title={translate('fonts.attention')}>
      <div className="seo-list" ref={listRef}>
        {problems.slice(0, slice.shown).map((problem, index) => {
          const text = problemText(translate, problem);
          const fix = canFix ? fixOf(problem, state, translate, act) : undefined;
          const where =
            problem.file === undefined ? '' : ` · ${problem.file.split('/').at(-1) ?? problem.file}${problem.line === undefined ? '' : `:${problem.line}`}`;
          return (
            <div
              key={`${problem.code}:${problem.subject}:${problem.file ?? ''}:${problem.line ?? index}`}
              className="seo-notice fonts-finding"
              data-problem={problem.code}
            >
              <WarningTriangleIcon size={13} />
              <TipAnchor text={`${text.help}${where}`} className="fonts-finding-label seo-notice-text">
                {text.label}
              </TipAnchor>
              {fix !== undefined && (
                <button type="button" className="seo-button" onClick={fix.run}>
                  {translate(fix.label)}
                </button>
              )}
            </div>
          );
        })}
        {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
    </SeoSection>
  );
}
