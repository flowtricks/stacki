// Variation settings (`variationSettings`, CSS's `"wght" 650, "SOFT" 50`): a fixed value for each axis of a
// variable font. Each is a row with the axis's friendly name and tag and the app's own slider over the axis's
// usual span (axisModel.ts); registered axes not set yet are one-tap "Add" chips, any other axis is added by its
// tag. Rows are a draft until "Review changes".
import { ADVANCED_LIMITS, isAxisTag, parseTagSettings, tagSettingsText } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import DragSlider from '../../../ui/DragSlider';
import { CloseIcon, PlusIcon } from '../../../ui/Icons';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, tagSettingsProblem } from './advancedModel';
import { axisInfo, axisSpan, axisSuggestions, suggestedSetting } from './axisModel';
import { CustomTagAdder } from './CustomTagAdder';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, type RowProps } from './rowProps';
import { useTagDraft } from './useTagDraft';

export function VariationsRow({ setting, editable, version, send }: RowProps<string>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? (parseTagSettings(setting.value) ?? []) : [];
  const [rows, change] = useTagDraft(written);
  const problem = tagSettingsProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.settingsMax;
  return (
    <SettingRow name="variationSettings" status={statusOf(setting)} version={version} layout="stacked">
      <div className="fonts-axes" role="list" aria-label={translate(ROW_KEYS.variationSettings.label)}>
        {rows.map((row, index) => {
          const info = axisInfo(row.tag);
          const name = info === undefined ? row.tag : translate(info.name);
          const span = axisSpan(row.tag, [row.value]);
          return (
            <div key={row.tag} className="fonts-axis" role="listitem" data-variation={row.tag}>
              <div className="fonts-axis-head">
                <span className="fonts-axis-name">{name}</span>
                <CodeInline text={row.tag} language="css" className="fonts-axis-tag" />
                <span className="fonts-axis-values">{String(row.value)}</span>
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
              <DragSlider
                value={row.value}
                min={span.min}
                max={span.max}
                step={span.step}
                disabled={!editable}
                ariaLabel={translate('fonts.advanced.value', { tag: name })}
                className="fonts-axis-slider"
                onInput={(value) => change(rows.map((each, at) => (at === index ? { ...each, value } : each)))}
                onCommit={(value) => change(rows.map((each, at) => (at === index ? { ...each, value } : each)))}
              />
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          {axisSuggestions(rows.map((row) => row.tag)).map((axis) => (
            <button
              key={axis.tag}
              type="button"
              className="fonts-suggestion"
              disabled={full}
              data-variation-suggestion={axis.tag}
              onClick={() => change([...rows, suggestedSetting(axis)])}
            >
              <PlusIcon size={10} />
              {translate(axis.name)}
            </button>
          ))}
          <CustomTagAdder
            label={translate('fonts.advanced.addAxis')}
            taken={rows.map((row) => row.tag)}
            disabled={full}
            valid={isAxisTag}
            onAdd={(tag) => change([...rows, { tag, value: axisSpan(tag, []).min }])}
          />
          <DraftReview
            problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
            changed={!sameList(rows, written)}
            onReview={() => send({ key: 'variationSettings', value: rows.length === 0 ? undefined : tagSettingsText(rows) })}
          />
        </div>
      )}
    </SettingRow>
  );
}
