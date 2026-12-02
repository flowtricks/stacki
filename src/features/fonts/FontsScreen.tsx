// The Fonts screen (Settings > Fonts): the site's fonts as a designer sees them. Problems come first, and only
// when there are any; then the fonts set up in astro.config, each with where it is used; then fonts loaded some
// other way, shown as they are and never rewritten. "Add a font" opens a larger window that previews every
// change before it is made, and one undo reverses it.
import { useState } from 'react';
import type { FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { font as centralFont } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { PlusIcon } from '../../ui/Icons';
import { SeoChip, SeoSection, SeoSkeleton } from '../../ui/seo/SeoFrame';
import { AddFontDialog, type AddFontStart } from './AddFontDialog';
import { FontCard } from './FontCard';
import { FontProblems } from './FontProblems';
import { OtherSetups } from './OtherSetups';
import { blockText, lookOnlyText } from './fontsText';
import { useFontsScreen } from './useFontsScreen';
import './fonts.css';

const FontIcon = centralIcon(centralFont);

// Why the screen only looks: the project's reason and the role's, said once each. Two reasons that would show
// the same words share one chip, its tip giving both.
function lookChips(
  translate: ReturnType<typeof useTranslate>,
  state: FontsState,
  access: FontsHost['access'],
): readonly { readonly label: string; readonly help: string; readonly tone: 'plain' | 'warn' }[] {
  const chips: { label: string; help: string; tone: 'plain' | 'warn' }[] = [];
  if (state.block !== undefined) {
    chips.push({ ...blockText(translate, state.block, state.support.version), tone: 'warn' });
  }
  if (access.kind === 'look') {
    const label = translate('fonts.lookOnly');
    const help = lookOnlyText(translate, access);
    const same = chips.find((chip) => chip.label === label);
    if (same === undefined) {
      chips.push({ label, help, tone: 'plain' });
    } else {
      same.help = `${same.help} ${help}`;
    }
  }
  return chips;
}

export default function FontsScreen({ host, notify }: { readonly host: FontsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useFontsScreen(host);
  const [adding, setAdding] = useState<AddFontStart | undefined>(undefined);
  if (screen.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (screen.load.kind === 'failed') {
    return (
      <EmptyState
        icon={<FontIcon size={18} />}
        title={translate('fonts.loadFailed')}
        action={
          <button type="button" onClick={screen.reload}>
            {translate('fonts.retry')}
          </button>
        }
      />
    );
  }
  const state = screen.load.state;
  const canAdd = host.access.kind === 'change' && state.block === undefined;
  const families = state.families;
  const start = (from: AddFontStart): void => setAdding(from);
  return (
    <div className="seo fonts-screen" data-fonts-screen="">
      <div className="seo-head">
        <div className="seo-head-row">
          <span className="seo-made">{translate('fonts.summary', { count: families.length })}</span>
        </div>
        <div className="seo-chips">
          {state.support.version !== undefined && (
            <SeoChip label={translate('fonts.astroVersion', { version: state.support.version })} help={translate('fonts.astroVersionHelp')} />
          )}
          {lookChips(translate, state, host.access).map((chip) => (
            <SeoChip key={chip.label} tone={chip.tone} label={chip.label} help={chip.help} />
          ))}
        </div>
      </div>
      {canAdd && (
        <button type="button" className="primary seo-wide-button" onClick={() => start({ cssVariable: undefined, tag: 'add' })}>
          <PlusIcon size={13} />
          {translate('fonts.add')}
        </button>
      )}
      <FontProblems problems={state.problems} canFix={canAdd} onFix={start} />
      <SeoSection title={translate('fonts.yours')} help={translate('fonts.yoursHelp')}>
        {families.length === 0 ? (
          <div className="seo-empty-line">{translate('fonts.none')}</div>
        ) : (
          <div className="seo-list">
            {families.map((family, index) => (
              <FontCard key={family.kind === 'family' ? family.cssVariable : `code-${index}`} family={family} />
            ))}
          </div>
        )}
      </SeoSection>
      <OtherSetups other={state.other} />
      {adding !== undefined && (
        <AddFontDialog
          host={host}
          state={state}
          start={adding}
          onClose={() => setAdding(undefined)}
          onAdded={(family) => notify(translate('fonts.added', { family }))}
          run={screen.run}
        />
      )}
    </div>
  );
}
