// The Google provider's variable axes (`options.experimental.variableAxis`): which part of each axis Astro asks
// for, so fewer bytes are downloaded. Each axis is a row with its friendly name and tag (Optical size, `opsz`)
// and two linked sliders, the app's own DragSlider, for the lowest and highest value; the two ends can meet but
// never cross. A sample line beneath is drawn at the highest values, so the range can be seen. Known axes the list
// does not have yet are one-tap "Add" chips; a custom axis is added by its tag. Rows are a draft until "Review
// changes".
import { useState } from 'react';
import { ADVANCED_LIMITS, isAxisTag, type AxisRange } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import DragSlider from '../../../ui/DragSlider';
import { CloseIcon, PlusIcon } from '../../../ui/Icons';
import { axesDraftProblem, DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList } from './advancedModel';
import { axisInfo, axisSpan, axisSuggestions, movedEnd, previewVariations, suggestedRange } from './axisModel';
import { CustomTagAdder } from './CustomTagAdder';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, type RowProps } from './rowProps';

function AxisRow({
  range,
  editable,
  onChange,
  onRemove,
}: {
  readonly range: AxisRange;
  readonly editable: boolean;
  readonly onChange: (next: AxisRange) => void;
  readonly onRemove: () => void;
}) {
  const translate = useTranslate();
  const info = axisInfo(range.tag);
  const span = axisSpan(range.tag, [range.min, range.max]);
  const name = info === undefined ? range.tag : translate(info.name);
  return (
    <div className="fonts-axis" role="listitem" data-axis={range.tag}>
      <div className="fonts-axis-head">
        <span className="fonts-axis-name">{name}</span>
        <CodeInline text={range.tag} language="css" className="fonts-axis-tag" />
        <span className="fonts-axis-values" data-axis-values="">
          {range.min === range.max ? String(range.min) : `${String(range.min)}–${String(range.max)}`}
        </span>
        {editable && (
          <button type="button" className="fonts-icon-button" aria-label={translate('fonts.advanced.removeValue', { name })} onClick={onRemove}>
            <CloseIcon size={12} />
          </button>
        )}
      </div>
      <div className="fonts-axis-sliders">
        <DragSlider
          value={range.min}
          min={span.min}
          max={span.max}
          step={span.step}
          disabled={!editable}
          ariaLabel={translate('fonts.advanced.axisMin', { tag: name })}
          className="fonts-axis-slider"
          onInput={(value) => onChange(movedEnd(range, 'min', value))}
          onCommit={(value) => onChange(movedEnd(range, 'min', value))}
        />
        <DragSlider
          value={range.max}
          min={span.min}
          max={span.max}
          step={span.step}
          disabled={!editable}
          ariaLabel={translate('fonts.advanced.axisMax', { tag: name })}
          className="fonts-axis-slider"
          onInput={(value) => onChange(movedEnd(range, 'max', value))}
          onCommit={(value) => onChange(movedEnd(range, 'max', value))}
        />
      </div>
    </div>
  );
}

export function AxesRow({
  setting,
  editable,
  version,
  send,
  stack,
  sampleText,
}: RowProps<readonly AxisRange[]> & { readonly stack: string; readonly sampleText: string }) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? setting.value : [];
  const [draft, setDraft] = useState<{ readonly from: readonly AxisRange[]; readonly rows: readonly AxisRange[] } | undefined>(undefined);
  const rows = draft !== undefined && sameList(draft.from, written) ? draft.rows : written;
  const change = (next: readonly AxisRange[]): void => setDraft({ from: written, rows: next });
  const problem = rows.length === 0 ? undefined : axesDraftProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.axisRangesMax;
  const suggestions = axisSuggestions(rows.map((row) => row.tag));
  return (
    <SettingRow name="variableAxis" status={statusOf(setting)} version={version} layout="stacked">
      <div className="fonts-axes" role="list" aria-label={translate(ROW_KEYS.variableAxis.label)}>
        {rows.length === 0 && <span className="fonts-quiet">{translate('fonts.advanced.summary.none')}</span>}
        {rows.map((range, index) => (
          <AxisRow
            key={range.tag.length === 0 ? `new-${String(index)}` : range.tag}
            range={range}
            editable={editable}
            onChange={(next) => change(rows.map((each, at) => (at === index ? next : each)))}
            onRemove={() => change(rows.filter((_, at) => at !== index))}
          />
        ))}
      </div>
      {rows.length > 0 && (
        <div
          className="fonts-axis-preview"
          aria-label={translate('fonts.advanced.axisPreview')}
          data-axis-preview=""
          style={{ fontFamily: stack, fontVariationSettings: previewVariations(rows, 'max') }}
        >
          {sampleText.length > 0 ? sampleText : translate('fonts.card.samplePlaceholder')}
        </div>
      )}
      {editable && (
        <div className="fonts-setting-add">
          {suggestions.map((axis) => (
            <button
              key={axis.tag}
              type="button"
              className="fonts-suggestion"
              disabled={full}
              data-axis-suggestion={axis.tag}
              onClick={() => change([...rows, suggestedRange(axis)])}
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
            onAdd={(tag) => {
              const span = axisSpan(tag, []);
              change([...rows, { tag, min: span.min, max: span.max }]);
            }}
          />
          <DraftReview
            problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
            changed={!sameList(rows, written)}
            onReview={() => send({ key: 'variableAxis', value: rows.length === 0 ? undefined : rows })}
          />
        </div>
      )}
    </SettingRow>
  );
}
