// A refused Frontmatter manager edit in the person's language: the shared planner returns a stable code with its
// parameters, and this is the one place each code becomes a sentence. Shown as a toast, never a paragraph.
import type { ManagerProblem } from '../../../../shared/engine/frontmatterManager/managerTypes';
import type { Translator } from '../../../lib/i18n/localeContext';
import { renameProblemText } from '../../../editor/renameProblems';

/** The sentence for `problem`, or undefined for one that needs no word (an edit that changed nothing). */
export function managerProblemText(problem: ManagerProblem, translate: Translator): string | undefined {
  switch (problem.code) {
    case 'invalid-name':
      return translate('frontmatter.problem.invalidName', { name: problem.name });
    case 'reserved-word':
      return translate('frontmatter.problem.reservedWord', { name: problem.name });
    case 'name-taken':
      return translate('frontmatter.problem.nameTaken', { name: problem.name });
    case 'tag-name-case':
      return translate('frontmatter.problem.tagNameCase', { name: problem.name });
    case 'rename-refused':
      return renameProblemText(problem.problem, translate);
    case 'frontmatter-invalid':
      return translate('frontmatter.problem.frontmatterInvalid');
    case 'not-found':
      return translate('frontmatter.problem.notFound');
    case 'uses-in-code':
      return translate('frontmatter.problem.usesInCode', { name: problem.name, lines: problem.lines.join(', ') });
    case 'order-dependency':
      return translate('frontmatter.problem.orderDependency', { reader: problem.reader, read: problem.read });
    case 'shared-declaration':
      return translate('frontmatter.problem.sharedDeclaration', { name: problem.name });
    case 'not-data':
      return translate('frontmatter.problem.notData', { name: problem.name });
    case 'not-an-asset':
      return translate('frontmatter.problem.notAnAsset', { path: problem.path });
    case 'same-source':
      return translate('frontmatter.problem.sameSource');
    case 'guard-frontmatter':
      return translate('frontmatter.problem.guardFrontmatter');
    case 'guard-dangling':
      return translate('frontmatter.problem.guardDangling', { name: problem.name });
    case 'guard-fence':
      return translate('frontmatter.problem.guardFence');
    case 'no-change':
      return undefined;
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
