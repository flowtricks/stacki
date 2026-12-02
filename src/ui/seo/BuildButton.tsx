// The one build button of an editor whose file is made by code, drawn from its step (buildStep.ts): what it does
// is in its words, why in its tip. While a build runs the button itself pulses and is off; nothing else on the
// screen says so, apart from the toast that can cancel it (useGenerated.ts).
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { RefreshIcon } from '../Icons';
import TipAnchor from '../TipAnchor';
import type { BuildStep, BuildStepKind } from './buildStep';

const WORDS: Readonly<Record<BuildStepKind, { readonly label: MessageKey; readonly tip: MessageKey }>> = {
  build: { label: 'seo.generated.build', tip: 'seo.generated.buildHelp' },
  building: { label: 'seo.generated.buildingShort', tip: 'seo.generated.building' },
  rebuild: { label: 'seo.generated.rebuild', tip: 'seo.generated.rebuildHelp' },
};

export function BuildButton({ step, onBuild }: { readonly step: BuildStep; readonly onBuild: () => void }) {
  const translate = useTranslate();
  const words = WORDS[step.kind];
  const classes = ['seo-button', 'seo-build'];
  if (step.emphasis === 'primary') {
    classes.push('primary');
  }
  if (step.kind === 'building') {
    classes.push('seo-build-busy');
  }
  return (
    <TipAnchor text={translate(words.tip)} className="seo-build-anchor">
      <button
        type="button"
        className={classes.join(' ')}
        disabled={step.kind === 'building'}
        aria-busy={step.kind === 'building'}
        data-seo-build={step.kind}
        onClick={onBuild}
      >
        {step.kind === 'rebuild' && <RefreshIcon size={12} />}
        {translate(words.label)}
      </button>
    </TipAnchor>
  );
}
