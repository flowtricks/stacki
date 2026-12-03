// The advanced settings that are a set of names: `subsets` (the provider's character sets, from the catalog when
// known, each with a plain-words tip such as "English and most Western European languages") and `formats` (the
// file formats a remote provider is asked for, only those it serves). Each is a row of compact toggle chips,
// chosen ones in the accent fill; the set is a draft until "Review changes", and it never goes empty (Astro
// requires at least one).
import { useState } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { type FontFileFormat } from '../../../../shared/properties/fonts/fontAdvanced';
import TipAnchor from '../../../ui/TipAnchor';
import type { FontProvider } from '../../../../shared/properties/fonts/fontsContract';
import { ROW_KEYS, sameList, subsetChoices } from './advancedModel';
import { formatChoices, subsetHint } from './fontChipModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';

function useDraft<T>(written: readonly T[]): readonly [readonly T[], (next: readonly T[]) => void] {
  const [draft, setDraft] = useState<{ readonly from: readonly T[]; readonly values: readonly T[] } | undefined>(undefined);
  const values = draft !== undefined && sameList(draft.from, written) ? draft.values : written;
  return [values, (next) => setDraft({ from: written, values: next })];
}

function Chips<T extends string>({
  label,
  choices,
  chosen,
  editable,
  tipOf,
  onToggle,
}: {
  readonly label: string;
  readonly choices: readonly T[];
  readonly chosen: readonly T[];
  readonly editable: boolean;
  /** A choice's tip in plain words; undefined for none. */
  readonly tipOf: (value: T) => string | undefined;
  readonly onToggle: (value: T) => void;
}) {
  return (
    <div className="fonts-toggles" role="group" aria-label={label}>
      {choices.map((choice) => {
        const on = chosen.includes(choice);
        return (
          <TipAnchor key={choice} text={tipOf(choice)}>
            <button
              type="button"
              className={on ? 'fonts-toggle on' : 'fonts-toggle'}
              aria-pressed={on}
              // The last chosen one stays: Astro needs at least one.
              disabled={!editable || (on && chosen.length === 1)}
              data-choice={choice}
              onClick={() => onToggle(choice)}
            >
              {choice}
            </button>
          </TipAnchor>
        );
      })}
    </div>
  );
}

const toggled = <T,>(values: readonly T[], value: T, order: readonly T[]): readonly T[] =>
  values.includes(value) ? values.filter((each) => each !== value) : order.filter((each) => each === value || values.includes(each));

export function SubsetsRow({
  setting,
  editable,
  version,
  send,
  catalogSubsets,
}: RowProps<readonly string[]> & { readonly catalogSubsets: readonly string[] | undefined }) {
  const translate = useTranslate();
  // Astro asks for latin when nothing is written.
  const written = valueOr(setting, ['latin']);
  const [values, change] = useDraft(written);
  const choices = subsetChoices(catalogSubsets, written);
  return (
    <SettingRow name="subsets" status={statusOf(setting)} version={version} layout="stacked">
      <Chips
        label={translate(ROW_KEYS.subsets.label)}
        choices={choices}
        chosen={values}
        editable={editable}
        tipOf={(value) => {
          const hint = subsetHint(value);
          return hint === undefined ? undefined : translate(hint);
        }}
        onToggle={(value) => change(toggled(values, value, choices))}
      />
      {editable && (
        <div className="fonts-setting-add">
          <DraftReview problem={undefined} changed={!sameList(values, written)} onReview={() => send({ key: 'subsets', value: values })} />
        </div>
      )}
    </SettingRow>
  );
}

export function FormatsRow({ setting, editable, version, send, provider }: RowProps<readonly FontFileFormat[]> & { readonly provider: FontProvider }) {
  const translate = useTranslate();
  // Astro asks for WOFF2 when nothing is written.
  const written = valueOr<readonly FontFileFormat[]>(setting, ['woff2']);
  const [values, change] = useDraft(written);
  const choices = formatChoices(provider, written);
  return (
    <SettingRow name="formats" status={statusOf(setting)} version={version} layout="stacked">
      <Chips
        label={translate(ROW_KEYS.formats.label)}
        choices={choices}
        chosen={values}
        editable={editable}
        tipOf={(value) => (value === 'woff2' ? translate('fonts.advanced.formatWoff2') : undefined)}
        onToggle={(value) => change(toggled(values, value, choices))}
      />
      {editable && (
        <div className="fonts-setting-add">
          <DraftReview problem={undefined} changed={!sameList(values, written)} onReview={() => send({ key: 'formats', value: values })} />
        </div>
      )}
    </SettingRow>
  );
}
