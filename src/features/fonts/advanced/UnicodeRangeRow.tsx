// Unicode range, as Props-panel fields: a multi-select of presets for the common scripts (Latin, Cyrillic, Greek…)
// that adds or takes out their ranges, and the raw list below in the app's input (`U+0000-00FF, U+0131`), checked as
// it is typed, its problem in the field's tip (never a paragraph), with a readable helper line saying how many
// characters the list covers. The list is a draft until "Review changes".
import { useState } from 'react';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import DropdownMulti from '../../../ui/DropdownMulti';
import TipAnchor from '../../../ui/TipAnchor';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, unicodeDraft } from './advancedModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';
import { characterCount, presetOn, toggledPreset, UNICODE_PRESETS } from './unicodeModel';
import { UnsupportedValues } from './SupportNotes';
import { offeredChoices, unsupportedOf } from './supportModel';

const RANGE_EXAMPLE = 'U+0000-00FF, U+0131'; // i18n-ignore: CSS syntax, the same in every language.
const TEXT_CHARS_MAX = 2000;

export function UnicodeRangeRow({ setting, editable, version, send, end, support }: RowProps<readonly string[]>) {
  const translate = useTranslate();
  const { formatNumber } = useFormat();
  const written = valueOr(setting, []);
  const writtenText = written.join(', ');
  const [draft, setDraft] = useState<{ readonly from: string; readonly text: string } | undefined>(undefined);
  const text = draft !== undefined && draft.from === writtenText ? draft.text : writtenText;
  const parsed = unicodeDraft(text);
  const changed = !sameList(parsed.values, written);
  // An emptied list is allowed here: it takes the key out, so the font is used for every character again.
  const problem = parsed.problem === undefined || parsed.problem === 'empty' ? undefined : translate(DRAFT_PROBLEM_KEYS[parsed.problem]);
  const count = characterCount(parsed.values);
  const presetsOn = UNICODE_PRESETS.filter((preset) => presetOn(parsed.values, preset)).map((preset) => preset.id);
  // Only the presets the font covers, once that is known; one written that it does not cover is flagged below.
  const offered = offeredChoices(
    support.presets,
    UNICODE_PRESETS.map((preset) => preset.id),
    presetsOn,
  );
  const writtenOn = UNICODE_PRESETS.filter((preset) => presetOn(written, preset)).map((preset) => preset.id);
  const missing = unsupportedOf(support.presets, writtenOn);
  const nameOf = (id: string): string => translate(UNICODE_PRESETS.find((preset) => preset.id === id)?.name ?? 'fonts.advanced.unicodePresets');
  return (
    <SettingRow name="unicodeRange" status={statusOf(setting)} version={version} layout="field" end={end}>
      <DropdownMulti<string>
        ariaLabel={translate('fonts.advanced.unicodePresets')}
        className="fonts-unicode-presets"
        values={presetsOn}
        options={UNICODE_PRESETS.filter((preset) => offered.includes(preset.id)).map((preset) => ({
          value: preset.id,
          label: translate(preset.name),
          title: preset.ranges.join(', '),
        }))}
        disabled={!editable}
        summary={(chosen) => (chosen.length === 0 ? translate('fonts.advanced.summary.none') : chosen.map(nameOf).join(', '))}
        onChange={(chosen) => {
          // Each preset that changed side is toggled in the typed list, so ranges typed by hand stay where they are.
          const next = UNICODE_PRESETS.reduce(
            (values, preset) => (chosen.includes(preset.id) === presetOn(values, preset) ? values : toggledPreset(values, preset)),
            parsed.values,
          );
          setDraft({ from: writtenText, text: next.join(', ') });
        }}
      />
      <TipAnchor text={changed ? problem : undefined} className="fonts-setting-input">
        <input
          type="text"
          className="fonts-mono"
          value={text}
          disabled={!editable}
          maxLength={TEXT_CHARS_MAX}
          spellCheck={false}
          aria-invalid={changed && problem !== undefined}
          aria-label={translate(ROW_KEYS.unicodeRange.label)}
          placeholder={RANGE_EXAMPLE}
          onChange={(event) => setDraft({ from: writtenText, text: event.target.value })}
        />
      </TipAnchor>
      <UnsupportedValues
        items={missing.map((id) => ({ key: id, name: nameOf(id) }))}
        editable={editable}
        onRemove={(id) => {
          const preset = UNICODE_PRESETS.find((each) => each.id === id);
          if (preset !== undefined) {
            const kept = toggledPreset(written, preset);
            send({ key: 'unicodeRange', value: kept.length === 0 ? undefined : kept });
          }
        }}
      />
      <span className="fonts-helper" data-unicode-count={count}>
        {count === 0 ? translate('fonts.advanced.unicodeAll') : translate('fonts.advanced.unicodeCount', { count, shown: formatNumber(count) })}
      </span>
      {editable && (
        <DraftReview
          problem={problem}
          changed={changed}
          onReview={() => send({ key: 'unicodeRange', value: parsed.values.length === 0 ? undefined : parsed.values })}
        />
      )}
    </SettingRow>
  );
}
