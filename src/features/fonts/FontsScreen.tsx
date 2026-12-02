// The Fonts screen (Settings > Fonts): the site's fonts as a designer sees them, in plain words. A header line
// says how many fonts the site has (the installed Astro is in its tip) beside a plain "Add a font". A change a
// crash left half written comes first, then only the problems that are real and have a fix, then one card per
// font, each drawn in the font itself, then fonts loaded some other way with "Move to Astro fonts". Technical
// details (variables, roles, files) live inside an opened card. Every change is previewed as Review changes and
// is one undo; only that last step's button is the blue primary.
import { useCallback, useState } from 'react';
import type { FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { font as centralFont } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { PlusIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoChip, SeoSection, SeoSkeleton } from '../../ui/seo/SeoFrame';
import { AddFontDialog } from './AddFontDialog';
import { ChangeDialog } from './ChangeDialog';
import { ADD_NEW, type FontAction } from './fontActions';
import { FontCard, type CardContext } from './FontCard';
import { FontProblems } from './FontProblems';
import { hasOnlineConsent, loadOpenFont, loadSampleSize, loadSampleText, saveOpenFont, saveSampleSize, saveSampleText } from './fontsMemory';
import { OtherSetups } from './OtherSetups';
import { RecoveryBar } from './RecoveryBar';
import { RenameDialog } from './RenameDialog';
import { blockText, lookOnlyText } from './fontsText';
import { useCatalog } from './useCatalog';
import { useFontsScreen } from './useFontsScreen';
import '../../ui/rowSurface.css';
import './fonts.css';
import './fontsCards.css';
import './fontsRows.css';

const FontIcon = centralIcon(centralFont);

// Why the screen only looks: the project's reason and the role's, said once each.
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
  const catalog = useCatalog(host);
  const [action, setAction] = useState<FontAction | undefined>(undefined);
  const [sampleText, setSample] = useState(() => loadSampleText(host.project) ?? '');
  const setSampleText = useCallback(
    (text: string): void => {
      setSample(text);
      saveSampleText(host.project, text);
    },
    [host.project],
  );
  const [sampleSize, setSize] = useState(() => loadSampleSize(host.project));
  const setSampleSize = useCallback(
    (size: number): void => {
      setSize(size);
      saveSampleSize(host.project, size);
    },
    [host.project],
  );
  // One card open at a time, remembered per project: opening one closes the other.
  const [openFont, setOpen] = useState(() => loadOpenFont(host.project));
  const toggleFont = (cssVariable: string): void => {
    const next = openFont === cssVariable ? undefined : cssVariable;
    setOpen(next);
    saveOpenFont(host.project, next);
  };
  // A window closes only itself: one that opened another in its place leaves that one open.
  const closeOnly = (which: FontAction | undefined) => (): void => setAction((current) => (current === which ? undefined : current));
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
  const canChange = host.access.kind === 'change' && state.block === undefined;
  const families = state.families;
  const context: CardContext = {
    host,
    state,
    canChange,
    online: hasOnlineConsent(),
    catalog: catalog.load.kind === 'ready' ? catalog.load.catalog.families : undefined,
    sampleText,
    setSampleText,
    sampleSize,
    setSampleSize,
    act: setAction,
    notify,
  };
  const version = state.support.version === undefined ? undefined : translate('fonts.astroVersionHelp', { version: state.support.version });
  return (
    <div className="seo fonts-screen" data-fonts-screen="">
      <div className="fonts-header">
        <TipAnchor text={version} className="fonts-summary">
          {translate('fonts.summary', { count: families.filter((family) => family.kind === 'family').length })}
        </TipAnchor>
        {canChange && (
          <button type="button" className="seo-button fonts-add" data-action="add" onClick={() => setAction({ kind: 'add', start: ADD_NEW })}>
            <PlusIcon size={12} />
            {translate('fonts.add')}
          </button>
        )}
      </div>
      {lookChips(translate, state, host.access).length > 0 && (
        <div className="seo-chips">
          {lookChips(translate, state, host.access).map((chip) => (
            <SeoChip key={chip.label} tone={chip.tone} label={chip.label} help={chip.help} />
          ))}
        </div>
      )}
      {host.access.kind === 'change' && <RecoveryBar host={host} state={state} run={screen.run} />}
      <FontProblems state={state} canFix={canChange} act={setAction} />
      <SeoSection title={translate('fonts.yours')}>
        {families.length === 0 ? (
          <div className="seo-empty-line">{translate('fonts.none')}</div>
        ) : (
          <div className="fonts-list">
            {families.map((family, index) => (
              <FontCard
                key={family.kind === 'family' ? family.cssVariable : `code-${index}`}
                family={family}
                context={context}
                opening={{
                  open: family.kind === 'family' && openFont === family.cssVariable,
                  onToggle: () => (family.kind === 'family' ? toggleFont(family.cssVariable) : undefined),
                }}
              />
            ))}
          </div>
        )}
      </SeoSection>
      <OtherSetups context={context} />
      {action?.kind === 'add' && (
        <AddFontDialog
          host={host}
          state={state}
          start={action.start}
          catalog={catalog}
          sampleText={sampleText}
          onClose={closeOnly(action)}
          onAdded={(family) => notify(translate(action.start.mode.kind === 'add' ? 'fonts.added' : 'fonts.changed', { family }))}
          run={screen.run}
        />
      )}
      {action?.kind === 'rename' && (
        <RenameDialog
          family={action.family}
          onClose={closeOnly(action)}
          onReview={(name) =>
            setAction({
              kind: 'review',
              title: translate('fonts.change.renameTitle', { family: action.family, name }),
              deleteSwitch: false,
              state,
              changeOf: (current) => ({ kind: 'rename', revision: current.revision, cssVariable: action.cssVariable, family: name }),
            })
          }
        />
      )}
      {action?.kind === 'review' && (
        <ChangeDialog
          host={host}
          state={action.state}
          title={action.title}
          changeOf={action.changeOf}
          deleteSwitch={action.deleteSwitch}
          onClose={closeOnly(action)}
          onDone={() => notify(translate('fonts.changeDone'))}
          run={screen.run}
        />
      )}
    </div>
  );
}
