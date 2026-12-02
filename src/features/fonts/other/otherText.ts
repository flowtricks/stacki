// Why a "not set up" row's button is off, in plain words for its tip: the project's reason (an Astro Stacki has
// not tested, a config built by code), the person's (look only), or the files' (too large, a format Astro's
// local provider cannot use, too many at once). Pure: the rows and their tests share it.
import type { SetupBlocker } from '../../../../shared/properties/fonts/looseFiles';
import type { FontsState } from '../../../../shared/properties/fonts/fontsContract';
import type { FontsAccess } from '../../../lib/fontsHost';
import type { MessageKey, Translator } from '../../../lib/i18n/localeContext';
import { blockText, lookOnlyText } from '../fontsText';

const BLOCKER_KEYS: Readonly<Record<Exclude<SetupBlocker, 'blocked'>, MessageKey>> = {
  'too-large': 'fonts.other.blockedTooLarge',
  format: 'fonts.other.blockedFormat',
  'too-many': 'fonts.other.blockedTooMany',
};

/** The tip of a disabled "Set up" or "Move to Astro fonts"; undefined when the button is on. */
export function setupBlockedText(translate: Translator, state: FontsState, access: FontsAccess, blocker: SetupBlocker | undefined): string | undefined {
  if (access.kind === 'look') {
    return lookOnlyText(translate, access);
  }
  if (blocker === undefined) {
    return undefined;
  }
  if (blocker === 'blocked') {
    return state.block === undefined ? translate('fonts.error.blocked') : blockText(translate, state.block, state.support.version).help;
  }
  return translate(BLOCKER_KEYS[blocker]);
}
