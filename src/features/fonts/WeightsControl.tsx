// A font's weights and italic as chips, each drawn in its own weight: filled when the font loads it, faint when the
// provider has it but the site does not load it, off when the provider has none. Turning a chip on or off opens
// Review changes (the astro.config entry's `weights` and `styles`, or an uploaded font's files); a chip's tip says
// how often the site's styles ask for that weight ("Bold is used in 12 places"). The last weight cannot be turned
// off: a font always loads at least one.
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import type { FontFamilyView, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import TipAnchor from '../../ui/TipAnchor';
import { PlusIcon } from '../../ui/Icons';
import { SwitchRow } from '../../ui/Switch';
import type { FontAction } from './fontActions';
import { hasItalic, NAMED_WEIGHTS, usesOfWeight, weightsOf, weightText, weightWord } from './fontWords';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

interface ChipProps {
  readonly label: string;
  readonly on: boolean;
  readonly available: boolean;
  readonly locked: boolean;
  readonly tip: string | undefined;
  readonly fontFamily: string;
  readonly weight: string;
  readonly italic: boolean;
  readonly onToggle: () => void;
}

function Chip({ label, on, available, locked, tip, fontFamily, weight, italic, onToggle }: ChipProps) {
  const className = ['fonts-weight', on ? 'on' : '', available ? '' : 'missing'].filter((name) => name !== '').join(' ');
  return (
    <TipAnchor text={tip}>
      <button
        type="button"
        className={className}
        aria-pressed={on}
        disabled={!available || locked}
        data-weight={weight}
        style={{ fontFamily, fontWeight: weight.split(' ')[0], fontStyle: italic ? 'italic' : 'normal' }}
        onClick={onToggle}
      >
        {label}
      </button>
    </TipAnchor>
  );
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
  const loaded = weightsOf(family);
  const italic = hasItalic(family);
  const usedTip = (weight: number): string | undefined => {
    const uses = usesOfWeight(state, weight);
    return uses === 0 ? undefined : translate('fonts.weights.used', { weight: weightWord(translate, weight), count: uses });
  };
  if (family.provider === 'local') {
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
    return (
      <div className="fonts-weights" role="group" aria-label={translate('fonts.weights.label')}>
        {family.faces.map((face) => {
          const first = Number((face.weight ?? '400').split(' ')[0]);
          const label = `${weightText(translate, face.weight ?? '400')}${face.style === 'italic' ? ` ${translate('fonts.card.italic')}` : ''}`;
          return (
            <Chip
              key={face.file}
              label={label}
              on
              available
              locked={!canChange || only}
              tip={
                only
                  ? translate('fonts.weights.last')
                  : (usedTip(first) ?? translate('fonts.weights.removeFile', { file: face.file.split('/').at(-1) ?? face.file }))
              }
              fontFamily={fontFamily}
              weight={face.weight ?? '400'}
              italic={face.style === 'italic'}
              onToggle={() => remove(face.file)}
            />
          );
        })}
        {canChange && (
          <button
            type="button"
            className="fonts-weight fonts-weight-add"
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
    );
  }
  // A variable range (`"300 700"`) loads every weight between its ends. Chips cannot write a range back, so a
  // font that lists one shows it and leaves it to the code view: a chip would replace the range with single weights.
  const ranges = loaded.filter((weight) => weight.includes(' ')).map((weight) => weight.split(' ').map(Number));
  const inRange = (weight: number): boolean => ranges.some(([low, high]) => low !== undefined && high !== undefined && weight >= low && weight <= high);
  const numbers = loaded.flatMap((weight) => weight.split(' ').map(Number)).filter((weight) => NAMED_WEIGHTS.some((each) => each === weight));
  const rangeTip = ranges.length > 0 ? translate('fonts.weights.rangeHelp') : undefined;
  const editable = canChange && family.provider !== 'other' && numbers.length > 0 && ranges.length === 0;
  const write = (weights: readonly number[], styles: { readonly italic: boolean }): void =>
    act({
      kind: 'review',
      title: translate('fonts.change.stylesTitle', { family: family.name }),
      deleteSwitch: false,
      state,
      changeOf: (current) => ({ kind: 'styles', revision: current.revision, cssVariable: family.cssVariable, weights, italic: styles.italic }),
    });
  const italicAvailable = catalog === undefined || catalog.styles.includes('italic') || italic;
  return (
    <>
      <div className="fonts-weights" role="group" aria-label={translate('fonts.weights.label')}>
        {NAMED_WEIGHTS.map((weight) => {
          const on = numbers.includes(weight) || inRange(weight);
          const available = catalog === undefined || catalog.weights.includes(weight) || on;
          const last = on && numbers.length === 1;
          return (
            <Chip
              key={weight}
              label={weightWord(translate, weight)}
              on={on}
              available={available}
              locked={!editable || last}
              tip={rangeTip ?? (!available ? translate('fonts.weights.notAvailable') : last ? translate('fonts.weights.last') : usedTip(weight))}
              fontFamily={fontFamily}
              weight={String(weight)}
              italic={false}
              onToggle={() => write(on ? numbers.filter((each) => each !== weight) : [...numbers, weight].sort((first, second) => first - second), { italic })}
            />
          );
        })}
      </div>
      <TipAnchor
        text={
          rangeTip !== undefined
            ? rangeTip
            : !italicAvailable
              ? translate('fonts.weights.notAvailable')
              : italic && state.italicUses > 0
                ? translate('fonts.weights.italicUsed', { count: state.italicUses })
                : undefined
        }
        className="fonts-italic-row"
      >
        <SwitchRow
          label={translate('fonts.card.italic')}
          checked={italic}
          disabled={!editable || !italicAvailable}
          onToggle={() => write(numbers, { italic: !italic })}
        />
      </TipAnchor>
    </>
  );
}
