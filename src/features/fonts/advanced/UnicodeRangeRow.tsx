// Unicode range: preset chips for common scripts (Latin, Cyrillic, Greek…) that add or take out their ranges in one
// tap, and the raw list typed beside them (`U+0000-00FF, U+0131`), checked as it is typed, its problem in the
// review button's tip, with how many characters the list covers. The list is a draft until "Review changes".
import { useState } from 'react';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import TipAnchor from '../../../ui/TipAnchor';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, unicodeDraft } from './advancedModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';
import { characterCount, presetOn, toggledPreset, UNICODE_PRESETS } from './unicodeModel';

const RANGE_EXAMPLE = 'U+0000-00FF, U+0131'; // i18n-ignore: CSS syntax, the same in every language.
const TEXT_CHARS_MAX = 2000;

export function UnicodeRangeRow({ setting, editable, version, send }: RowProps<readonly string[]>) {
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
  return (
    <SettingRow name="unicodeRange" status={statusOf(setting)} version={version} layout="stacked">
      <div className="fonts-toggles" role="group" aria-label={translate('fonts.advanced.unicodePresets')}>
        {UNICODE_PRESETS.map((preset) => {
          const on = presetOn(parsed.values, preset);
          return (
            <TipAnchor key={preset.id} text={preset.ranges.join(', ')}>
              <button
                type="button"
                className={on ? 'fonts-toggle on' : 'fonts-toggle'}
                aria-pressed={on}
                disabled={!editable}
                data-unicode-preset={preset.id}
                onClick={() => setDraft({ from: writtenText, text: toggledPreset(parsed.values, preset).join(', ') })}
              >
                {translate(preset.name)}
              </button>
            </TipAnchor>
          );
        })}
      </div>
      <div className="fonts-setting-add">
        <TipAnchor text={changed ? problem : undefined} className="fonts-setting-input fonts-setting-wide">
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
        <span className="fonts-quiet" data-unicode-count={count}>
          {count === 0 ? translate('fonts.advanced.unicodeAll') : translate('fonts.advanced.unicodeCount', { count, shown: formatNumber(count) })}
        </span>
        {editable && (
          <DraftReview
            problem={problem}
            changed={changed}
            onReview={() => send({ key: 'unicodeRange', value: parsed.values.length === 0 ? undefined : parsed.values })}
          />
        )}
      </div>
    </SettingRow>
  );
}
