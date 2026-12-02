// The advanced settings that are a set of names: `subsets` (the provider's character sets, from the catalog when
// known) and `formats` (the file formats a remote provider is asked for). Each is a row of toggle chips, chosen
// ones in the accent fill; the set is a draft until "Review changes", and it never goes empty (Astro requires
// at least one). A unicode range is typed (`U+0000-00FF, U+0131`), checked as it is typed, its problem in a tip.
import { useState } from 'react';
import { FONT_FILE_FORMATS, type FontFileFormat } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import TipAnchor from '../../../ui/TipAnchor';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, subsetChoices, unicodeDraft } from './advancedModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';

const RANGE_EXAMPLE = 'U+0000-00FF, U+0131'; // i18n-ignore: CSS syntax, the same in every language.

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
  onToggle,
}: {
  readonly label: string;
  readonly choices: readonly T[];
  readonly chosen: readonly T[];
  readonly editable: boolean;
  readonly onToggle: (value: T) => void;
}) {
  return (
    <div className="fonts-toggles" role="group" aria-label={label}>
      {choices.map((choice) => {
        const on = chosen.includes(choice);
        return (
          <button
            key={choice}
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
    <SettingRow
      name="subsets"
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: 'subsets', value: undefined })}
    >
      <Chips
        label={translate(ROW_KEYS.subsets.label)}
        choices={choices}
        chosen={values}
        editable={editable}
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

export function FormatsRow({ setting, editable, version, send }: RowProps<readonly FontFileFormat[]>) {
  const translate = useTranslate();
  // Astro asks for WOFF2 when nothing is written.
  const written = valueOr<readonly FontFileFormat[]>(setting, ['woff2']);
  const [values, change] = useDraft(written);
  return (
    <SettingRow
      name="formats"
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: 'formats', value: undefined })}
    >
      <Chips
        label={translate(ROW_KEYS.formats.label)}
        choices={FONT_FILE_FORMATS}
        chosen={values}
        editable={editable}
        onToggle={(value) => change(toggled(values, value, FONT_FILE_FORMATS))}
      />
      {editable && (
        <div className="fonts-setting-add">
          <DraftReview problem={undefined} changed={!sameList(values, written)} onReview={() => send({ key: 'formats', value: values })} />
        </div>
      )}
    </SettingRow>
  );
}

export function UnicodeRangeRow({ setting, editable, version, send }: RowProps<readonly string[]>) {
  const translate = useTranslate();
  const written = valueOr(setting, []);
  const writtenText = written.join(', ');
  const [draft, setDraft] = useState<{ readonly from: string; readonly text: string } | undefined>(undefined);
  const text = draft !== undefined && draft.from === writtenText ? draft.text : writtenText;
  const parsed = unicodeDraft(text);
  const changed = !sameList(parsed.values, written);
  const problem = parsed.problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[parsed.problem]);
  return (
    <SettingRow
      name="unicodeRange"
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: 'unicodeRange', value: undefined })}
    >
      <div className="fonts-setting-add">
        <TipAnchor text={changed ? problem : undefined} className="fonts-setting-input fonts-setting-wide">
          <input
            type="text"
            className="fonts-mono"
            value={text}
            disabled={!editable}
            maxLength={2000}
            spellCheck={false}
            aria-invalid={changed && problem !== undefined}
            aria-label={translate(ROW_KEYS.unicodeRange.label)}
            placeholder={RANGE_EXAMPLE}
            onChange={(event) => setDraft({ from: writtenText, text: event.target.value })}
          />
        </TipAnchor>
        {editable && <DraftReview problem={problem} changed={changed} onReview={() => send({ key: 'unicodeRange', value: parsed.values })} />}
      </div>
    </SettingRow>
  );
}
