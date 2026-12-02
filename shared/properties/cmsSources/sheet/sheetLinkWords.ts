// Why a pasted sheet link is refused, in the person's words: one sentence per problem (sheetLink.ts), the same in the
// Add source step (before anything is sent) and in the host's refusal. The sentences never repeat the link.
import { described, type Described } from '../../i18n/messageRef';
import type { SheetLinkProblem } from './sheetLink';

export function sheetLinkProblemText(problem: SheetLinkProblem): Described {
  switch (problem) {
    case 'empty':
      return described('cmsSheet.link.empty');
    case 'too-long':
      return described('cmsSheet.link.tooLong');
    case 'not-a-link':
      return described('cmsSheet.link.notALink');
    case 'not-https':
      return described('cmsSheet.link.notHttps');
    case 'credentials':
      return described('cmsSheet.link.credentials');
    case 'private-address':
      return described('cmsSheet.link.privateAddress');
    case 'lookalike':
      return described('cmsSheet.link.lookalike');
    case 'not-a-sheet':
      return described('cmsSheet.link.notASheet');
    case 'unknown-sheet-link':
      return described('cmsSheet.link.unknownSheetLink');
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
