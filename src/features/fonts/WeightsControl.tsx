// A font's weights and italic as one compact strip, each chip drawn in its own weight: filled blue when the site
// loads it, a quiet grey fill when the font comes in it but the site does not load it. Weights the font does not
// come in are not shown at all; when the provider's list is unknown, the other named weights wait behind one
// "+N" chip. Italic is the last chip of the same strip, drawn in italic, and hidden when the font has none. One quiet line above sums it up in
// words ("3 of 9 weights · Light to Bold · with italic"). Pressing a chip opens Review changes (the astro.config
// entry's `weights` and `styles`, or an uploaded font's files); a chip's tip says how often the site's styles ask
// for that weight ("Bold is used in 12 places"). The last weight cannot be turned off: a font always loads one.
// Which weights show, and what a press writes, is the pure weightsModel.ts.
import { useState } from 'react';
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import type { FontFamilyView, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { PlusIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import type { FontAction } from './fontActions';
import { hasItalic, usesOfWeight, weightsOf, weightText, weightWord } from './fontWords';
import { isLastWeight, isLoaded, loadedCount, loadedSpan, toggledWeights, weightsStrip, type WeightsStrip } from './weightsModel';
import './weights.css';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;
type Translate = ReturnType<typeof useTranslate>;

interface ChipProps {
  readonly label: string;
  readonly on: boolean;
  readonly locked: boolean;
  readonly tip: string | undefined;
  readonly fontFamily: string;
  readonly weight: string;
  readonly italic: boolean;
  /** `style`: the strip's italic chip, which stands for a style rather than one weight. */
  readonly part: 'weight' | 'style';
  readonly onToggle: () => void;
}

function Chip({ label, on, locked, tip, fontFamily, weight, italic, part, onToggle }: ChipProps) {
  return (
    <TipAnchor text={tip}>
      <button
        type="button"
        className={on ? 'fonts-strip-chip on' : 'fonts-strip-chip'}
        aria-pressed={on}
        aria-disabled={locked || undefined}
        data-weight={part === 'weight' ? weight : undefined}
        data-style={part === 'style' ? 'italic' : undefined}
        style={{ fontFamily, fontWeight: weight.split(' ')[0], fontStyle: italic ? 'italic' : 'normal' }}
        // A locked chip stays focusable so its tip ("A font keeps at least one weight") is reachable by keyboard.
        onClick={locked ? undefined : onToggle}
      >
        {label}
      </button>
    </TipAnchor>
  );
}

/** "3 of 9 weights · Light to Bold · with italic", or "Variable · Thin to Black" for a range. */
function summaryOf(translate: Translate, strip: WeightsStrip): string {
  const span = loadedSpan(strip);
  const spanText =
    span === undefined ? undefined : weightText(translate, span.low === span.high ? String(span.low) : `${String(span.low)} ${String(span.high)}`);
  const head =
    strip.ranges.length > 0
      ? translate('fonts.weights.variable')
      : translate('fonts.weights.summary', { loaded: loadedCount(strip), count: strip.offered.length });
  const parts = [head, spanText, strip.italic === 'on' ? translate('fonts.weights.withItalic') : undefined];
  return parts.filter((part): part is string => part !== undefined).join(' · ');
}

export function WeightsControl({
  state,
  family,
  fontFamily,
  catalog,
  canChange,
  act,
}: {
  readonly state: FontsState;
  readonly family: Family;
  readonly fontFamily: string;
  /** The provider's own list for this family, when it is known. */
  readonly catalog: CatalogFamily | undefined;
  readonly canChange: boolean;
  readonly act: (action: FontAction) => void;
}) {
  const translate = useTranslate();
  const usedTip = (weight: number): string | undefined => {
    const uses = usesOfWeight(state, weight);
    return uses === 0 ? undefined : translate('fonts.weights.used', { weight: weightWord(translate, weight), count: uses });
  };
  if (family.provider === 'local') {
    return <LocalFaces state={state} family={family} fontFamily={fontFamily} canChange={canChange} act={act} usedTip={usedTip} />;
  }
  return <OnlineStrip state={state} family={family} fontFamily={fontFamily} catalog={catalog} canChange={canChange} act={act} usedTip={usedTip} />;
}

interface StripProps {
  readonly state: FontsState;
  readonly family: Family;
  readonly fontFamily: string;
  readonly canChange: boolean;
  readonly act: (action: FontAction) => void;
  readonly usedTip: (weight: number) => string | undefined;
}

// An uploaded font is its files: one chip per file, a press takes that file out (through Review changes).
function LocalFaces({ state, family, fontFamily, canChange, act, usedTip }: StripProps) {
  const translate = useTranslate();
  const remove = (file: string): void =>
    act({
      kind: 'review',
      title: translate('fonts.change.facesTitle', { family: family.name }),
      deleteSwitch: true,
      state,
      changeOf: (current, options) => ({
        kind: 'faces',
        revision: current.revision,
        cssVariable: family.cssVariable,
        add: [],
        remove: [file],
        deleteFiles: options.deleteFiles,
      }),
    });
  const only = family.faces.length <= 1;
  const italic = hasItalic(family);
  const summary = translate('fonts.weights.files', { count: family.faces.length });
  return (
    <div className="fonts-strip" data-weights-strip="">
      <span className="fonts-strip-summary" data-weights-summary="">
        {italic ? `${summary} · ${translate('fonts.weights.withItalic')}` : summary}
      </span>
      <div className="fonts-strip-chips" role="group" aria-label={translate('fonts.weights.label')}>
        {family.faces.map((face) => {
          const weight = face.weight ?? '400';
          const first = Number(weight.split(' ')[0]);
          const label = `${weightText(translate, weight)}${face.style === 'italic' ? ` ${translate('fonts.card.italic')}` : ''}`;
          const file = face.file.split('/').at(-1) ?? face.file;
          return (
            <Chip
              key={face.file}
              label={label}
              on
              locked={!canChange || only}
              tip={only ? translate('fonts.weights.last') : (usedTip(first) ?? translate('fonts.weights.removeFile', { file }))}
              fontFamily={fontFamily}
              weight={weight}
              italic={face.style === 'italic'}
              part="weight"
              onToggle={() => remove(face.file)}
            />
          );
        })}
        {canChange && (
          <button
            type="button"
            className="fonts-strip-chip fonts-strip-add"
            onClick={() =>
              act({
                kind: 'add',
                start: {
                  mode: { kind: 'faces', cssVariable: family.cssVariable, family: family.name },
                  cssVariable: undefined,
                  tag: 'exists',
                  search: undefined,
                  files: [],
                },
              })
            }
          >
            <PlusIcon size={11} />
            {translate('fonts.weights.addFiles')}
          </button>
        )}
      </div>
    </div>
  );
}

function OnlineStrip({ state, family, fontFamily, catalog, canChange, act, usedTip }: StripProps & { readonly catalog: CatalogFamily | undefined }) {
  const translate = useTranslate();
  const [all, setAll] = useState(false);
  const italic = hasItalic(family);
  const strip = weightsStrip({ written: weightsOf(family), italic, catalog, canChange: canChange && family.provider !== 'other' });
  const write = (weights: readonly number[], styles: { readonly italic: boolean }): void =>
    act({
      kind: 'review',
      title: translate('fonts.change.stylesTitle', { family: family.name }),
      deleteSwitch: false,
      state,
      changeOf: (current) => ({ kind: 'styles', revision: current.revision, cssVariable: family.cssVariable, weights, italic: styles.italic }),
    });
  const rangeTip = strip.ranges.length > 0 ? translate('fonts.weights.rangeHelp') : undefined;
  const shown = all ? [...strip.offered, ...strip.unknown].sort((first, second) => first - second) : strip.offered;
  const tipOf = (weight: number): string => {
    if (rangeTip !== undefined) {
      return rangeTip;
    }
    if (isLastWeight(strip, weight)) {
      return translate('fonts.weights.last');
    }
    return usedTip(weight) ?? weightWord(translate, weight);
  };
  const italicTip =
    rangeTip ?? (strip.italic === 'on' && state.italicUses > 0 ? translate('fonts.weights.italicUsed', { count: state.italicUses }) : undefined);
  return (
    <div className="fonts-strip" data-weights-strip="">
      <span className="fonts-strip-summary" data-weights-summary="">
        {summaryOf(translate, strip)}
      </span>
      <div className="fonts-strip-chips" role="group" aria-label={translate('fonts.weights.label')}>
        {shown.map((weight) => (
          <Chip
            key={weight}
            label={weightWord(translate, weight)}
            on={isLoaded(strip, weight)}
            locked={!strip.editable || isLastWeight(strip, weight)}
            tip={tipOf(weight)}
            fontFamily={fontFamily}
            weight={String(weight)}
            italic={false}
            part="weight"
            onToggle={() => write(toggledWeights(strip, weight), { italic })}
          />
        ))}
        {!all && strip.unknown.length > 0 && (
          <TipAnchor text={translate('fonts.weights.moreHelp')}>
            <button type="button" className="fonts-strip-chip fonts-strip-more" data-weights-more="" onClick={() => setAll(true)}>
              {translate('fonts.card.plusMore', { count: strip.unknown.length })}
            </button>
          </TipAnchor>
        )}
        {strip.italic !== 'unavailable' && (
          // Italic pairs with the weights in the same strip, set a little apart; a font with no italic shows no chip.
          <>
            <span className="fonts-strip-gap" aria-hidden="true" />
            <Chip
              label={translate('fonts.card.italic')}
              on={strip.italic === 'on'}
              locked={!strip.editable}
              tip={italicTip}
              fontFamily={fontFamily}
              weight="400"
              italic
              part="style"
              onToggle={() => write(strip.loaded, { italic: !italic })}
            />
          </>
        )}
      </div>
    </div>
  );
}
