// The advanced settings that are rows of an OpenType tag and a number: `featureSettings` and
// `variationSettings` (CSS's `"liga" 1, "wght" 650`), and the Google provider's variable axes
// (`options.experimental.variableAxis`: `opsz` from 9 to 144). Rows are a draft until "Review changes"; each is
// checked as it is typed (a four-letter tag, numbers within bounds, the low end not above the high one), with
// the problem in the review button's tip. A settings string that is not the plain tag/number form is "Set in
// code" upstream and never reaches these rows.
import { useState } from 'react';
import { ADVANCED_LIMITS, parseTagSettings, tagSettingsText, type AxisRange, type TagSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CloseIcon, PlusIcon } from '../../../ui/Icons';
import { axesDraftProblem, DRAFT_PROBLEM_KEYS, KNOWN_AXES, ROW_KEYS, sameList, tagSettingsProblem } from './advancedModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, type RowProps } from './rowProps';

function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

function TagInput({
  value,
  label,
  editable,
  onChange,
}: {
  readonly value: string;
  readonly label: string;
  readonly editable: boolean;
  readonly onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      className="fonts-tag-input fonts-mono"
      value={value}
      maxLength={4}
      spellCheck={false}
      disabled={!editable}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function NumberInput({
  value,
  label,
  editable,
  onChange,
}: {
  readonly value: number;
  readonly label: string;
  readonly editable: boolean;
  readonly onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      className="fonts-number-input"
      value={Number.isFinite(value) ? String(value) : ''}
      min={-ADVANCED_LIMITS.axisValueMax}
      max={ADVANCED_LIMITS.axisValueMax}
      disabled={!editable}
      aria-label={label}
      onChange={(event) => onChange(numberOf(event.target.value))}
    />
  );
}

export function TagSettingsRow({ name, setting, editable, version, send }: RowProps<string> & { readonly name: 'featureSettings' | 'variationSettings' }) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? (parseTagSettings(setting.value) ?? []) : [];
  const [draft, setDraft] = useState<{ readonly from: readonly TagSetting[]; readonly rows: readonly TagSetting[] } | undefined>(undefined);
  const rows = draft !== undefined && sameList(draft.from, written) ? draft.rows : written;
  const change = (next: readonly TagSetting[]): void => setDraft({ from: written, rows: next });
  const problem = tagSettingsProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.settingsMax;
  const label = translate(ROW_KEYS[name].label);
  return (
    <SettingRow
      name={name}
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: name, value: undefined })}
    >
      <div className="fonts-tag-rows" role="list" aria-label={label}>
        {rows.map((row, index) => (
          <div key={index} className="fonts-tag-row" role="listitem" data-tag-row={row.tag}>
            <TagInput
              value={row.tag}
              label={translate('fonts.advanced.tag')}
              editable={editable}
              onChange={(tag) => change(rows.map((each, at) => (at === index ? { ...each, tag } : each)))}
            />
            <NumberInput
              value={row.value}
              label={translate('fonts.advanced.value', { tag: row.tag })}
              editable={editable}
              onChange={(value) => change(rows.map((each, at) => (at === index ? { ...each, value } : each)))}
            />
            {editable && (
              <button
                type="button"
                className="seo-icon-button"
                aria-label={translate('fonts.advanced.removeValue', { name: row.tag })}
                onClick={() => change(rows.filter((_, at) => at !== index))}
              >
                <CloseIcon size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          <button type="button" className="fonts-add-row" disabled={full} onClick={() => change([...rows, { tag: '', value: 1 }])}>
            <PlusIcon size={11} />
            {translate('fonts.advanced.addSetting')}
          </button>
          <DraftReview
            problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
            changed={!sameList(rows, written)}
            onReview={() => send({ key: name, value: rows.length === 0 ? undefined : tagSettingsText(rows) })}
          />
        </div>
      )}
    </SettingRow>
  );
}

export function VariableAxesRow({ setting, editable, version, send }: RowProps<readonly AxisRange[]>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? setting.value : [];
  const [draft, setDraft] = useState<{ readonly from: readonly AxisRange[]; readonly rows: readonly AxisRange[] } | undefined>(undefined);
  const rows = draft !== undefined && sameList(draft.from, written) ? draft.rows : written;
  const change = (next: readonly AxisRange[]): void => setDraft({ from: written, rows: next });
  const problem = rows.length === 0 ? undefined : axesDraftProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.axisRangesMax;
  const unused = KNOWN_AXES.find((tag) => !rows.some((row) => row.tag === tag)) ?? '';
  return (
    <SettingRow
      name="variableAxis"
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: 'variableAxis', value: undefined })}
    >
      <div className="fonts-tag-rows" role="list" aria-label={translate(ROW_KEYS.variableAxis.label)}>
        {rows.length > 0 && (
          <div className="fonts-tag-row fonts-axis-head" aria-hidden="true">
            <span>{translate('fonts.advanced.axis')}</span>
            <span>{translate('fonts.advanced.min')}</span>
            <span>{translate('fonts.advanced.max')}</span>
          </div>
        )}
        {rows.map((row, index) => (
          <div key={index} className="fonts-tag-row fonts-axis-row" role="listitem" data-axis={row.tag}>
            <TagInput
              value={row.tag}
              label={translate('fonts.advanced.axis')}
              editable={editable}
              onChange={(tag) => change(rows.map((each, at) => (at === index ? { ...each, tag } : each)))}
            />
            <NumberInput
              value={row.min}
              label={translate('fonts.advanced.axisMin', { tag: row.tag })}
              editable={editable}
              onChange={(min) => change(rows.map((each, at) => (at === index ? { ...each, min } : each)))}
            />
            <NumberInput
              value={row.max}
              label={translate('fonts.advanced.axisMax', { tag: row.tag })}
              editable={editable}
              onChange={(max) => change(rows.map((each, at) => (at === index ? { ...each, max } : each)))}
            />
            {editable && (
              <button
                type="button"
                className="seo-icon-button"
                aria-label={translate('fonts.advanced.removeValue', { name: row.tag })}
                onClick={() => change(rows.filter((_, at) => at !== index))}
              >
                <CloseIcon size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          <button type="button" className="fonts-add-row" disabled={full} onClick={() => change([...rows, { tag: unused, min: 0, max: 0 }])}>
            <PlusIcon size={11} />
            {translate('fonts.advanced.addAxis')}
          </button>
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
