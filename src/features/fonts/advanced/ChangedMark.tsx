// The one changed indicator of the Advanced settings, the same on a group's header and on a field's name line: a
// small accent dot when a setting differs from Astro's default (purple when it is set in code), and beside it the
// undo that takes the written settings out through Review changes. Nothing is drawn while all is default.
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ResetIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { GroupStatus } from './advancedGroups';

export function ChangedMark({ status, name, onReset }: { readonly status: GroupStatus; readonly name: string; readonly onReset: (() => void) | undefined }) {
  const translate = useTranslate();
  if (status === 'default') {
    return undefined;
  }
  const mark = translate(status === 'code' ? 'fonts.advanced.codeHelp' : 'fonts.advanced.groupChanged');
  const undo = translate('fonts.advanced.groupReset', { group: name });
  return (
    <span className="fonts-changed">
      <TipAnchor text={mark}>
        <span className={status === 'code' ? 'fonts-group-mark is-code' : 'fonts-group-mark'} tabIndex={0} aria-label={mark} data-group-mark={status} />
      </TipAnchor>
      {onReset !== undefined && (
        <TipAnchor text={undo}>
          <button type="button" className="fonts-group-reset" aria-label={undo} data-group-reset="" onClick={onReset}>
            <ResetIcon size={12} />
          </button>
        </TipAnchor>
      )}
    </span>
  );
}
