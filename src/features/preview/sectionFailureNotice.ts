// The notice for sections of the canvas page that failed to render (shared/page/sectionFailure.ts), one model for
// Desktop (src/app/state/appSectionFailures.ts) and Studio (studio/src/features/preview/usePreview.ts), so both say
// the same words with the same action.
//
// The page itself is fine: every other section rendered and stays editable, and each failed one is a placeholder
// between its own canvas markers, so selecting it selects the component. The notice says so in the editor's
// language, with the error's own words, and opens the first failed file. It follows the frame's reports: the same
// failures again are no news (a reload, a patch that changed something else), different ones replace the notice,
// and a page with none takes it down.
import { assert } from '../../../shared/core/assert';
import { sectionFailuresKey, type SectionFailure } from '../../../shared/page/sectionFailure';
import type { Translator } from '../../lib/i18n/localeContext';
import { dismissErrorToast, reportActionToast } from '../../ui/errorNotices';

/** The toast key: a newer report replaces the older notice. */
export const SECTION_FAILURE_TOAST_KEY = 'canvas-section-failure';

export interface SectionFailureNotice {
  /** Hears one report from the frame. */
  readonly report: (failures: readonly SectionFailure[]) => void;
  /** Takes the notice down: the canvas went away. */
  readonly dismiss: () => void;
}

/** A notice owner. `open` opens a project-relative file where the editor edits it; absent, for a person whose role
 * may not open it, the notice has no action. */
export function createSectionFailureNotice(translate: Translator, open: ((file: string) => void) | undefined): SectionFailureNotice {
  let shown: { readonly key: string; readonly id: string | undefined } | undefined;
  const dismiss = (): void => {
    if (shown?.id !== undefined) {
      dismissErrorToast(shown.id);
    }
    shown = undefined;
  };
  const report = (failures: readonly SectionFailure[]): void => {
    const key = sectionFailuresKey(failures);
    if (shown?.key === key) {
      return;
    }
    dismiss();
    const first = failures[0];
    if (first === undefined) {
      return; // The page is whole.
    }
    const message = sectionFailureText(translate, failures);
    assert(message.length > 0, 'createSectionFailureNotice: the notice has words');
    const actions = open === undefined ? [] : [{ label: translate('shell.canvas.openFailedFile'), run: () => open(first.file) }];
    shown = { key, id: reportActionToast(message, 'warning', actions, { key: SECTION_FAILURE_TOAST_KEY }) };
  };
  return { report, dismiss };
}

/** The notice's words: the one section, or how many and the first. */
export function sectionFailureText(translate: Translator, failures: readonly SectionFailure[]): string {
  const first = failures[0];
  assert(first !== undefined, 'sectionFailureText: there is a failure to describe');
  if (failures.length === 1) {
    return translate('shell.canvas.sectionFailed', { name: first.name, message: first.message });
  }
  return translate('shell.canvas.sectionsFailed', { count: String(failures.length), name: first.name, message: first.message });
}
