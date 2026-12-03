// A font's weights and styles as two fields, drawn as the Props panel draws a field (styles.css `.props-field`):
// "Weights" and "Styles", each a label above a full-width multi-select (src/ui/DropdownMulti.tsx), never a native
// select and never chips. A field lists only what the font comes in: an online font's weights from its provider's
// list (when that list is not known, the other named weights follow with a tip saying they may not exist), an
// uploaded font's weights and styles from its files. The closed field says the choice in words ("Regular, Medium",
// "4 weights"), on one line. Toggles collect while the menu is open; closing it opens Review changes once (the
// astro.config entry's `weights` and `styles`, or the uploaded files a choice leaves out), which writes one undo
// step. The last weight and the last style cannot be taken out: the row stays listed, its tip says why. A variable
// range is shown ("Light to Bold") and changed in the code view. Which rows show, and what a choice writes, is the
// pure weightsModel.ts.
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import type { FontFamilyView, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { DropdownOption } from '../../ui/Dropdown';
import DropdownMulti, { type DropdownMultiAction } from '../../ui/DropdownMulti';
import { ComponentPropertiesIcon, PlusIcon } from '../../ui/Icons';
import { FieldHelp } from './card/FieldHelp';
import type { FontAction } from './fontActions';
import { hasItalic, usesOfWeight, weightsOf, weightText, weightWord } from './fontWords';
import {
  droppedFiles,
  faceStyles,
  faceWeights,
  isLastChoice,
  isLoaded,
  loadedSpan,
  weightsStrip,
  type FaceChoice,
  type FaceStyle,
  type WeightsStrip,
} from './weightsModel';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;
type Translate = ReturnType<typeof useTranslate>;

/** Chosen values the closed field names one by one; past this it says how many. */
const NAMED_IN_SUMMARY_MAX = 2;

export function WeightsControl({
  state,
  family,
  catalog,
  canChange,
  act,
}: {
  readonly state: FontsState;
  readonly family: Family;
  /** The provider's own list for this family, when it is known. */
  readonly catalog: CatalogFamily | undefined;
  readonly canChange: boolean;
  readonly act: (action: FontAction) => void;
}) {
  if (family.provider === 'local') {
    return <LocalFields state={state} family={family} canChange={canChange} act={act} />;
  }
  return <OnlineFields state={state} family={family} catalog={catalog} canChange={canChange} act={act} />;
}

interface FieldsProps {
  readonly state: FontsState;
  readonly family: Family;
  readonly canChange: boolean;
  readonly act: (action: FontAction) => void;
}

/** "Regular, Medium" while it is short, "4 weights" past that (and for none, which only a written range shows). */
function summaryOf(labels: readonly string[], counted: string): string {
  if (labels.length > 0) {
    if (labels.length <= NAMED_IN_SUMMARY_MAX) {
      return labels.join(', ');
    }
  }
  return counted;
}

function usedTip(translate: Translate, state: FontsState, weight: number): string | undefined {
  const uses = usesOfWeight(state, weight);
  return uses === 0 ? undefined : translate('fonts.weights.used', { weight: weightWord(translate, weight), count: uses });
}

/** One field: its label with the kind icon above, as the Props panel's (`.props-field`), and its control below. */
function Field({ name, label, help, children }: { readonly name: string; readonly label: string; readonly help: string; readonly children: React.ReactNode }) {
  return (
    <div className="props-field fonts-choice-field" data-choice-field={name}>
      <label>
        <span className="prop-label">
          <ComponentPropertiesIcon size={12} className="prop-label-icon is-enum" />
          {label}
        </span>
        <FieldHelp text={help} />
      </label>
      {children}
    </div>
  );
}

// An uploaded font is its files: taking a weight or a style out takes out the files that hold it (Review changes
// offers to delete them), and "Add files" adds more.
function LocalFields({ state, family, canChange, act }: FieldsProps) {
  const translate = useTranslate();
  const faces: readonly FaceChoice[] = family.faces.map((face) => ({
    file: face.file,
    weight: face.weight ?? '400',
    style: face.style === 'italic' ? 'italic' : 'normal',
  }));
  const weights = faceWeights(faces);
  const styles = faceStyles(faces);
  const remove = (files: readonly string[]): void =>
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
        remove: files,
        deleteFiles: options.deleteFiles,
      }),
    });
  const addFiles: DropdownMultiAction | undefined = canChange
    ? {
        label: translate('fonts.weights.addFiles'),
        icon: <PlusIcon size={11} />,
        onSelect: () =>
          act({
            kind: 'add',
            start: {
              mode: { kind: 'faces', cssVariable: family.cssVariable, family: family.name },
              cssVariable: undefined,
              tag: 'exists',
              search: undefined,
              files: [],
            },
          }),
      }
    : undefined;
  const weightOptions = weights.map((weight) =>
    titled<string>({ value: weight, label: weightText(translate, weight) }, usedTip(translate, state, Number(weight.split(' ')[0]))),
  );
  const styleOptions = styles.map((style): DropdownOption<FaceStyle> => ({ value: style, label: styleLabel(translate, style) }));
  return (
    <div className="fonts-choice-fields" data-weights-fields="">
      <Field name="weights" label={translate('fonts.weights.field')} help={translate('fonts.help.weights')}>
        <DropdownMulti<string>
          ariaLabel={translate('fonts.weights.field')}
          values={weights}
          options={weightOptions}
          disabled={!canChange}
          action={addFiles}
          summary={(chosen) =>
            summaryOf(
              chosen.map((weight) => weightText(translate, weight)),
              translate('fonts.weights.count', { count: chosen.length }),
            )
          }
          lockedReason={(draft, value) => (isLastChoice(draft, value) ? translate('fonts.weights.last') : undefined)}
          onChange={(chosen) => remove(droppedFiles(faces, chosen, styles))}
        />
      </Field>
      <Field name="styles" label={translate('fonts.styles.field')} help={translate('fonts.help.styles')}>
        <DropdownMulti<FaceStyle>
          ariaLabel={translate('fonts.styles.field')}
          values={styles}
          options={styleOptions}
          disabled={!canChange}
          summary={(chosen) => chosen.map((style) => styleLabel(translate, style)).join(', ')}
          lockedReason={(draft, value) => (isLastChoice(draft, value) ? translate('fonts.styles.last') : undefined)}
          onChange={(chosen) => remove(droppedFiles(faces, weights, chosen))}
        />
      </Field>
    </div>
  );
}

/** An option with its tip, when it has one (an absent tip is no `title` key at all). */
function titled<T>(option: DropdownOption<T>, title: string | undefined): DropdownOption<T> {
  return title === undefined ? option : { ...option, title };
}

function styleLabel(translate: Translate, style: FaceStyle): string {
  return translate(style === 'italic' ? 'fonts.card.italic' : 'fonts.styles.normal');
}

function OnlineFields({ state, family, catalog, canChange, act }: FieldsProps & { readonly catalog: CatalogFamily | undefined }) {
  const translate = useTranslate();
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
  // Why a field is off: a range is changed in the code view; a look-only role changes nothing.
  const offTip = rangeTip ?? (canChange ? undefined : translate('fonts.rename.readOnly'));
  // The fields look and open as every dropdown does; when the entry cannot be written from here (a variable range,
  // a provider Stacki does not write) every row stays as it is and its tip says why.
  const locked = strip.editable ? undefined : (rangeTip ?? translate('fonts.advanced.codeHelp'));
  const weightOptions = [
    ...strip.offered.map((weight) => titled<number>({ value: weight, label: weightWord(translate, weight) }, usedTip(translate, state, weight))),
    // The provider's list is not known: the other named weights are listed too, each with a tip saying it may not exist.
    ...strip.unknown.map((weight): DropdownOption<number> => ({
      value: weight,
      label: weightWord(translate, weight),
      title: translate('fonts.weights.unknownHelp'),
    })),
    // Lightest first, as a designer reads weights, whatever the provider's list says.
  ].sort((first, second) => first.value - second.value);
  const styleValues: readonly FaceStyle[] = strip.italic === 'on' ? ['normal', 'italic'] : ['normal'];
  const styleOptions: readonly DropdownOption<FaceStyle>[] = [
    { value: 'normal', label: styleLabel(translate, 'normal') },
    ...(strip.italic === 'unavailable'
      ? []
      : [titled<FaceStyle>({ value: 'italic', label: styleLabel(translate, 'italic') }, italicTip(translate, state, strip))]),
  ];
  return (
    <div className="fonts-choice-fields" data-weights-fields="">
      <Field name="weights" label={translate('fonts.weights.field')} help={translate('fonts.help.weights')}>
        <DropdownMulti<number>
          ariaLabel={translate('fonts.weights.field')}
          values={strip.offered.filter((weight) => isLoaded(strip, weight))}
          options={weightOptions}
          disabled={!canChange}
          title={offTip}
          summary={(chosen) => weightsSummary(translate, strip, chosen)}
          lockedReason={(draft, value) => locked ?? (isLastChoice(draft, value) ? translate('fonts.weights.last') : undefined)}
          onChange={(chosen) => write(chosen, { italic })}
        />
      </Field>
      <Field name="styles" label={translate('fonts.styles.field')} help={translate('fonts.help.styles')}>
        <DropdownMulti<FaceStyle>
          ariaLabel={translate('fonts.styles.field')}
          values={styleValues}
          options={styleOptions}
          disabled={!canChange}
          title={offTip}
          summary={(chosen) => chosen.map((style) => styleLabel(translate, style)).join(', ')}
          // Normal always loads: the entry's styles say only whether italic loads too.
          lockedReason={(_draft, value) => locked ?? (value === 'normal' ? translate('fonts.styles.normalKept') : undefined)}
          onChange={(chosen) => write(strip.loaded, { italic: chosen.includes('italic') })}
        />
      </Field>
    </div>
  );
}

/** The closed Weights field: the chosen weights in words, or a variable range's span ("Light to Bold"). */
function weightsSummary(translate: Translate, strip: WeightsStrip, chosen: readonly number[]): string {
  if (strip.ranges.length > 0) {
    const span = loadedSpan(strip);
    assert(span !== undefined, 'weightsSummary: a range has a span');
    return weightText(translate, span.low === span.high ? String(span.low) : `${String(span.low)} ${String(span.high)}`);
  }
  return summaryOf(
    chosen.map((weight) => weightWord(translate, weight)),
    translate('fonts.weights.count', { count: chosen.length }),
  );
}

function italicTip(translate: Translate, state: FontsState, strip: WeightsStrip): string | undefined {
  return strip.italic === 'on' && state.italicUses > 0 ? translate('fonts.weights.italicUsed', { count: state.italicUses }) : undefined;
}
