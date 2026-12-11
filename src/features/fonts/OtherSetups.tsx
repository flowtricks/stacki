// "Not set up yet": fonts the site has that Astro's font setup does not manage. Font files nothing names are
// grouped into families (shared/properties/fonts/looseFiles.ts), each a row drawn in its own files with a
// visible "Set up"; `@font-face` rules, Google Fonts links, Fontsource imports and Tailwind themes are rows with
// "Move to Astro fonts" and their code behind `{}`. A button that cannot act is off, with the reason in its tip.
// The heading's explanation is the heading's own tip: one help affordance, no info icon. After a setup or a
// move, the next description lists the font under "Your site's fonts" and the row is gone.
import { groupLooseFiles } from '../../../shared/properties/fonts/looseFiles';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useGrowingSlice } from '../../ui/growingSlice';
import TipAnchor from '../../ui/TipAnchor';
import type { CardContext } from './card/cardContext';
import { LooseGroupRow } from './other/LooseGroupRow';
import { OtherSetupRow } from './other/OtherSetupRow';
import { useScrollBoxRef } from './useFontsScreen';

/** Rows drawn first, and added per scroll step: every setup is reached. */
const ROWS_BATCH = 60;

export function OtherSetups({ context }: { readonly context: CardContext }) {
  const translate = useTranslate();
  const state = context.state;
  const groups = groupLooseFiles(state.other);
  const others = state.other.filter((each) => each.kind !== 'loose-file');
  // The loose files' rows come first, then the rest; the two are one list as it grows.
  const slice = useGrowingSlice(context.host.project, groups.length + others.length, ROWS_BATCH);
  const listRef = useScrollBoxRef(slice.rootRef);
  if (state.other.length === 0) {
    return undefined;
  }
  const title = translate('fonts.other');
  return (
    <section className="seo-section" aria-label={title} data-other-section="">
      <div className="seo-section-head">
        <TipAnchor text={translate('fonts.otherHelp')} className="fonts-section-title">
          <h4 tabIndex={0}>{title}</h4>
        </TipAnchor>
      </div>
      <div className="fonts-list" ref={listRef}>
        {groups.slice(0, slice.shown).map((group) => (
          <LooseGroupRow key={`${group.family}:${group.files[0]?.file ?? ''}`} context={context} group={group} />
        ))}
        {others.slice(0, Math.max(0, slice.shown - groups.length)).map((each) => (
          <OtherSetupRow key={`${each.kind}:${each.family ?? ''}:${each.file}`} context={context} setup={each} />
        ))}
        {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
    </section>
  );
}
