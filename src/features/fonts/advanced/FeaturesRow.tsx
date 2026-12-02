// OpenType feature settings (`featureSettings`, CSS's `"smcp" 1, "liga" 0`): the common features as chips named in
// plain words ("Small caps"), each with its tag as small code, stepping through not set, on and off
// (featureModel.ts). Any other tag is a custom row with its value, added by "Add custom". Rows are a draft until
// "Review changes"; a settings string that is not the plain tag and number form is "Set in code" upstream and never
// reaches here.
import { ADVANCED_LIMITS, parseTagSettings, tagSettingsText } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import { CloseIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, tagSettingsProblem } from './advancedModel';
import { CustomTagAdder } from './CustomTagAdder';
import { customIndexes, FEATURES, featureState, steppedFeature, type FeatureState } from './featureModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, type RowProps } from './rowProps';
import { useTagDraft } from './useTagDraft';

const OPEN_TYPE_TAG = /^[A-Za-z0-9 ]{4}$/;

function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

const STATE_TIPS: Readonly<Record<FeatureState, 'fonts.advanced.featureUnset' | 'fonts.advanced.featureOn' | 'fonts.advanced.featureOff'>> = {
  unset: 'fonts.advanced.featureUnset',
  on: 'fonts.advanced.featureOn',
  off: 'fonts.advanced.featureOff',
};

export function FeaturesRow({ setting, editable, version, send }: RowProps<string>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? (parseTagSettings(setting.value) ?? []) : [];
  const [rows, change] = useTagDraft(written);
  const problem = tagSettingsProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.settingsMax;
  return (
    <SettingRow name="featureSettings" status={statusOf(setting)} version={version} layout="stacked">
      <div className="fonts-toggles" role="group" aria-label={translate(ROW_KEYS.featureSettings.label)}>
        {FEATURES.map((feature) => {
          const state = featureState(rows, feature.tag);
          const name = translate(feature.name);
          return (
            <TipAnchor key={feature.tag} text={translate(STATE_TIPS[state], { name })}>
              <button
                type="button"
                className={`fonts-toggle fonts-feature is-${state}${state === 'on' ? ' on' : ''}`}
                aria-pressed={state === 'unset' ? false : state === 'on' ? true : 'mixed'}
                disabled={!editable || (state === 'unset' && full)}
                data-feature={feature.tag}
                data-state={state}
                onClick={() => change(steppedFeature(rows, feature.tag))}
              >
                <span className="fonts-feature-name">{state === 'off' ? translate('fonts.advanced.featureOffLabel', { name }) : name}</span>
                <CodeInline text={feature.tag} language="css" className="fonts-feature-tag" />
              </button>
            </TipAnchor>
          );
        })}
      </div>
      <div className="fonts-custom-tags" role="list" aria-label={translate('fonts.advanced.customTags')}>
        {customIndexes(rows).map((index) => {
          const row = rows[index];
          if (row === undefined) {
            return undefined;
          }
          return (
            <div key={row.tag} className="fonts-custom-tag" role="listitem" data-tag-row={row.tag}>
              <CodeInline text={row.tag} language="css" />
              <input
                type="number"
                className="fonts-number-input"
                value={Number.isFinite(row.value) ? String(row.value) : ''}
                min={-ADVANCED_LIMITS.axisValueMax}
                max={ADVANCED_LIMITS.axisValueMax}
                disabled={!editable}
                aria-label={translate('fonts.advanced.value', { tag: row.tag })}
                onChange={(event) => change(rows.map((each, at) => (at === index ? { ...each, value: numberOf(event.target.value) } : each)))}
              />
              {editable && (
                <button
                  type="button"
                  className="fonts-icon-button"
                  aria-label={translate('fonts.advanced.removeValue', { name: row.tag })}
                  onClick={() => change(rows.filter((_, at) => at !== index))}
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          <CustomTagAdder
            label={translate('fonts.advanced.addSetting')}
            taken={rows.map((row) => row.tag)}
            disabled={full}
            valid={(tag) => OPEN_TYPE_TAG.test(tag)}
            onAdd={(tag) => change([...rows, { tag, value: 1 }])}
          />
          <DraftReview
            problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
            changed={!sameList(rows, written)}
            onReview={() => send({ key: 'featureSettings', value: rows.length === 0 ? undefined : tagSettingsText(rows) })}
          />
        </div>
      )}
    </SettingRow>
  );
}
