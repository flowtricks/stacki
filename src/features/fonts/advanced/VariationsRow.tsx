// Variation settings (`variationSettings`, CSS's `"wght" 650, "SOFT" 50`): a fixed value for each axis of a variable
// font, in the Props-panel field style. Each is one row with the axis's friendly name and tag, its value as a number
// field in the app's input over the axis's usual span (axisModel.ts), and a remove ×; "Add an axis" (AddAxisPicker.tsx)
// adds a registered axis or any other by its tag. Rows are a draft until "Review changes".
import { ADVANCED_LIMITS, parseTagSettings, tagSettingsText } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import { CloseIcon } from '../../../ui/Icons';
import { AddAxisPicker } from './AddAxisPicker';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, tagSettingsProblem } from './advancedModel';
import { axisInfo, axisSpan, axisSuggestions, suggestedSetting } from './axisModel';
import { DraftReview, SettingRow } from './SettingRow';
import { UnsupportedValues } from './SupportNotes';
import { axisOf } from './supportModel';
import { statusOf, type RowProps } from './rowProps';
import { useTagDraft } from './useTagDraft';

function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

export function VariationsRow({ setting, editable, version, send, end, support }: RowProps<string>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? (parseTagSettings(setting.value) ?? []) : [];
  const [rows, change] = useTagDraft(written);
  const problem = tagSettingsProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.settingsMax;
  const add = (tag: string): void => {
    // The font's own default when it is known; else the middle of the axis's usual span.
    const real = axisOf(support, tag);
    const known = axisSuggestions([]).find((axis) => axis.tag === tag);
    const fallback = known === undefined ? { tag, value: axisSpan(tag, []).min } : suggestedSetting(known);
    change([...rows, real === undefined ? fallback : { tag, value: real.default }]);
  };
  const missing = support.axes.kind === 'known' ? written.map((row) => row.tag).filter((tag) => axisOf(support, tag) === undefined) : [];
  return (
    <SettingRow name="variationSettings" status={statusOf(setting)} version={version} layout="field" end={end}>
      {rows.length > 0 && (
        <div className="fonts-axes" role="list" aria-label={translate(ROW_KEYS.variationSettings.label)}>
          {rows.map((row, index) => {
            const info = axisInfo(row.tag);
            const name = info === undefined ? row.tag : translate(info.name);
            const real = axisOf(support, row.tag);
            const span = real === undefined ? axisSpan(row.tag, [row.value]) : { ...axisSpan(row.tag, []), min: real.min, max: real.max };
            return (
              <div key={row.tag} className="fonts-axis" role="listitem" data-variation={row.tag}>
                <span className="fonts-axis-name">
                  <span className="fonts-axis-label">{name}</span>
                  <CodeInline text={row.tag} language="css" className="fonts-axis-tag" />
                </span>
                <span className="fonts-axis-values">
                  <input
                    type="number"
                    className="fonts-number-input"
                    value={Number.isFinite(row.value) ? String(row.value) : ''}
                    min={span.min}
                    max={span.max}
                    step={span.step}
                    disabled={!editable}
                    aria-label={translate('fonts.advanced.value', { tag: name })}
                    onChange={(event) => change(rows.map((each, at) => (at === index ? { ...each, value: numberOf(event.target.value) } : each)))}
                  />
                </span>
                {editable && (
                  <button
                    type="button"
                    className="fonts-icon-button"
                    aria-label={translate('fonts.advanced.removeValue', { name })}
                    onClick={() => change(rows.filter((_, at) => at !== index))}
                  >
                    <CloseIcon size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <UnsupportedValues
        items={missing.map((tag) => ({ key: tag, name: tag }))}
        editable={editable}
        onRemove={(tag) => {
          const kept = written.filter((row) => row.tag !== tag);
          send({ key: 'variationSettings', value: kept.length === 0 ? undefined : tagSettingsText(kept) });
        }}
      />
      {editable && <AddAxisPicker taken={rows.map((row) => row.tag)} axes={support.axes} disabled={full} onAdd={add} />}
      {editable && (
        <DraftReview
          problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
          changed={!sameList(rows, written)}
          onReview={() => send({ key: 'variationSettings', value: rows.length === 0 ? undefined : tagSettingsText(rows) })}
        />
      )}
    </SettingRow>
  );
}
