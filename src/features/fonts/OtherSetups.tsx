// "Not set up yet": fonts the site has that Astro's font setup does not manage. Font files nothing names are
// grouped into families (shared/properties/fonts/looseFiles.ts), each a row drawn in its own files with a
// visible "Set up"; `@font-face` rules, Google Fonts links, Fontsource imports and Tailwind themes are rows with
// "Move to Astro fonts" and their code behind `{}`. A button that cannot act is off, with the reason in its tip.
// The heading's explanation is the heading's own tip: one help affordance, no info icon. After a setup or a
// move, the next description lists the font under "Your site's fonts" and the row is gone.
import { groupLooseFiles } from '../../../shared/properties/fonts/looseFiles';
import { useTranslate } from '../../lib/i18n/useTranslate';
import TipAnchor from '../../ui/TipAnchor';
import type { CardContext } from './card/cardContext';
import { LooseGroupRow } from './other/LooseGroupRow';
import { OtherSetupRow } from './other/OtherSetupRow';

export function OtherSetups({ context }: { readonly context: CardContext }) {
  const translate = useTranslate();
  const state = context.state;
  if (state.other.length === 0) {
    return undefined;
  }
  const groups = groupLooseFiles(state.other);
  const others = state.other.filter((each) => each.kind !== 'loose-file');
  const title = translate('fonts.other');
  return (
    <section className="seo-section" aria-label={title} data-other-section="">
      <div className="seo-section-head">
        <TipAnchor text={translate('fonts.otherHelp')} className="fonts-section-title">
          <h4 tabIndex={0}>{title}</h4>
        </TipAnchor>
      </div>
      <div className="fonts-list">
        {groups.map((group) => (
          <LooseGroupRow key={`${group.family}:${group.files[0]?.file ?? ''}`} context={context} group={group} />
        ))}
        {others.map((each) => (
          <OtherSetupRow key={`${each.kind}:${each.family ?? ''}:${each.file}`} context={context} setup={each} />
        ))}
      </div>
    </section>
  );
}
