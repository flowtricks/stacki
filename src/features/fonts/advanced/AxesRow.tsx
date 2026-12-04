// The Google provider's variable axes (`options.experimental.variableAxis`): which part of each axis Astro asks for,
// so fewer bytes are downloaded. Each axis is one row in the Props-panel field style: its friendly name and tag
// (Optical size, `opsz`), the lowest and highest value as two number fields in the app's input, and a remove ×. With
// none listed the field is a single "Add an axis" dropdown (AddAxisPicker.tsx), which stays after the rows. A value
// outside the axis or a low end past the high end is refused in the field's tip. Rows are a draft until "Review
// changes".
import { useState } from 'react';
import { ADVANCED_LIMITS, type AxisRange } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import { CloseIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { AddAxisPicker } from './AddAxisPicker';
import { axesDraftProblem, DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList } from './advancedModel';
import { axisInfo, axisSpan, axisSuggestions, suggestedRange } from './axisModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, type RowProps } from './rowProps';

function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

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
  const order = range.min <= range.max ? undefined : translate('fonts.advanced.problem.order');
  return (
    <div className="fonts-axis" role="listitem" data-axis={range.tag}>
      <span className="fonts-axis-name">
        <span className="fonts-axis-label">{name}</span>
        <CodeInline text={range.tag} language="css" className="fonts-axis-tag" />
      </span>
      <TipAnchor text={order} className="fonts-axis-values-tip">
        <span className="fonts-axis-values" data-axis-values="">
          <input
            type="number"
            className="fonts-number-input"
            value={Number.isFinite(range.min) ? String(range.min) : ''}
            min={span.min}
            max={span.max}
            step={span.step}
            disabled={!editable}
            aria-invalid={order !== undefined}
            aria-label={translate('fonts.advanced.axisMin', { tag: name })}
            data-axis-end="min"
            onChange={(event) => onChange({ ...range, min: numberOf(event.target.value) })}
          />
          <input
            type="number"
            className="fonts-number-input"
            value={Number.isFinite(range.max) ? String(range.max) : ''}
            min={span.min}
            max={span.max}
            step={span.step}
            disabled={!editable}
            aria-invalid={order !== undefined}
            aria-label={translate('fonts.advanced.axisMax', { tag: name })}
            data-axis-end="max"
            onChange={(event) => onChange({ ...range, max: numberOf(event.target.value) })}
          />
        </span>
      </TipAnchor>
      {editable && (
        <button type="button" className="fonts-icon-button" aria-label={translate('fonts.advanced.removeValue', { name })} onClick={onRemove}>
          <CloseIcon size={12} />
        </button>
      )}
    </div>
  );
}

export function AxesRow({ setting, editable, version, send, end }: RowProps<readonly AxisRange[]>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? setting.value : [];
  const [draft, setDraft] = useState<{ readonly from: readonly AxisRange[]; readonly rows: readonly AxisRange[] } | undefined>(undefined);
  const rows = draft !== undefined && sameList(draft.from, written) ? draft.rows : written;
  const change = (next: readonly AxisRange[]): void => setDraft({ from: written, rows: next });
  const problem = rows.length === 0 ? undefined : axesDraftProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.axisRangesMax;
  const add = (tag: string): void => {
    const known = axisSuggestions([]).find((axis) => axis.tag === tag);
    const span = axisSpan(tag, []);
    change([...rows, known === undefined ? { tag, min: span.min, max: span.max } : suggestedRange(known)]);
  };
  return (
    <SettingRow name="variableAxis" status={statusOf(setting)} version={version} layout="field" end={end}>
      {rows.length > 0 && (
        <div className="fonts-axes" role="list" aria-label={translate(ROW_KEYS.variableAxis.label)}>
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
      )}
      {editable && <AddAxisPicker taken={rows.map((row) => row.tag)} disabled={full} onAdd={add} />}
      {editable && (
        <DraftReview
          problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
          changed={!sameList(rows, written)}
          onReview={() => send({ key: 'variableAxis', value: rows.length === 0 ? undefined : rows })}
        />
      )}
    </SettingRow>
  );
}
