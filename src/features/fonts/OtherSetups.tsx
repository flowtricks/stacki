// "Set up another way": fonts found outside Astro's font system (`@font-face` rules, Google Fonts links,
// Fontsource packages, a Tailwind config, font files nothing names). Shown as they are; nothing is rewritten
// unless the person asks. "Move to Astro fonts" (Astro 7.3+) sets one family up in Astro's system, keeping the
// original, with Review changes and one undo; the rest say why in a tip.
import type { FontsState, OtherSetup } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import type { FontAction } from './fontActions';
import { OTHER_KEYS } from './fontsText';

export function OtherSetups({ state, canMove, act }: { readonly state: FontsState; readonly canMove: boolean; readonly act: (action: FontAction) => void }) {
  const translate = useTranslate();
  if (state.other.length === 0) {
    return undefined;
  }
  const move = (setup: OtherSetup, family: string): void =>
    act({
      kind: 'review',
      title: translate('fonts.change.moveTitle', { family }),
      deleteSwitch: false,
      state,
      changeOf: (current) => ({
        kind: 'migrate',
        revision: current.revision,
        setup: { kind: setup.kind, file: setup.file, family },
        head: current.heads[0]?.file,
        connectRoles: true,
      }),
    });
  return (
    <SeoSection title={translate('fonts.other')} help={translate('fonts.otherHelp')}>
      <div className="seo-list">
        {state.other.map((each) => {
          const family = each.family;
          return (
            <div key={`${each.kind}:${family ?? ''}:${each.file}`} className="seo-row fonts-other" data-other={each.kind}>
              <span className="seo-row-name">
                <TipAnchor text={`${translate(OTHER_KEYS[each.kind])} · ${each.file}`} className="seo-row-text">
                  {family ?? translate(OTHER_KEYS[each.kind])}
                </TipAnchor>
              </span>
              {canMove && each.movable && family !== undefined ? (
                <button type="button" className="seo-button" data-action="move" onClick={() => move(each, family)}>
                  {translate('fonts.other.move')}
                </button>
              ) : (
                <span className="fonts-use-file">{each.file.split('/').at(-1)}</span>
              )}
            </div>
          );
        })}
      </div>
    </SeoSection>
  );
}
