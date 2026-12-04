// OpenType feature settings (`featureSettings`, CSS's `"smcp" 1, "liga" 0`) as Props-panel fields: one searchable
// multi-select of the common features named in plain words ("Small caps"), grouped (Ligatures, Numbers…), each row
// with its tag as small code; a check means the feature is on as readers see it (featureModel.ts). The closed field
// names the first few ("Ligatures, Kerning +2 more"). Closing the menu with a new choice opens Review changes once.
// Any other tag is a custom row with its value, added by "Add custom", and drafted until "Review changes"; a
// settings string that is not the plain tag and number form is "Set in code" upstream and never reaches here.
import { ADVANCED_LIMITS, parseTagSettings, tagSettingsText } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import DropdownMulti from '../../../ui/DropdownMulti';
import { CloseIcon } from '../../../ui/Icons';
import { DRAFT_PROBLEM_KEYS, ROW_KEYS, sameList, tagSettingsProblem } from './advancedModel';
import { CustomTagAdder } from './CustomTagAdder';
import { customIndexes, FEATURE_GROUP_KEYS, FEATURES, featuresOn, rowsWithFeatures } from './featureModel';
import { DraftReview, SettingRow } from './SettingRow';
import { UnsupportedValues } from './SupportNotes';
import { unsupportedOf } from './supportModel';
import { statusOf, type RowProps } from './rowProps';
import { useTagDraft } from './useTagDraft';

const OPEN_TYPE_TAG = /^[A-Za-z0-9 ]{4}$/;
/** Features the closed field names before it says "+N more". */
const NAMED_MAX = 2;

function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

export function FeaturesRow({ setting, editable, version, send, end, support }: RowProps<string>) {
  const translate = useTranslate();
  const written = setting.kind === 'value' ? (parseTagSettings(setting.value) ?? []) : [];
  const [rows, change] = useTagDraft(written);
  const problem = tagSettingsProblem(rows);
  const full = rows.length >= ADVANCED_LIMITS.settingsMax;
  const nameOf = (tag: string): string => {
    const info = FEATURES.find((each) => each.tag === tag);
    return info === undefined ? tag : translate(info.name);
  };
  const write = (next: readonly { readonly tag: string; readonly value: number }[]): void =>
    send({ key: 'featureSettings', value: next.length === 0 ? undefined : tagSettingsText(next) });
  // Only the features the font's files contain, once read; while that is unknown, each is said to maybe not be there.
  const offer = support.features;
  const on = featuresOn(rows);
  const listed = FEATURES.filter((info) => offer.kind !== 'known' || offer.values.includes(info.tag) || on.includes(info.tag));
  const missing = unsupportedOf(
    offer,
    written.map((row) => row.tag),
  );
  return (
    <SettingRow name="featureSettings" status={statusOf(setting)} version={version} layout="field" end={end}>
      <DropdownMulti<string>
        ariaLabel={translate(ROW_KEYS.featureSettings.label)}
        values={on}
        options={listed.map((info) => ({
          value: info.tag,
          label: translate(info.name),
          group: translate(FEATURE_GROUP_KEYS[info.group]),
          ...(offer.kind === 'unknown' ? { hint: translate('fontProviders.support.mayNot') } : {}),
        }))}
        codeOf={(tag) => tag}
        searchable
        disabled={!editable}
        summary={(chosen) => {
          if (chosen.length === 0) {
            return translate('fonts.advanced.summary.none');
          }
          const named = chosen.slice(0, NAMED_MAX).map(nameOf).join(', ');
          return chosen.length > NAMED_MAX ? `${named} ${translate('fonts.card.plusMore', { count: chosen.length - NAMED_MAX })}` : named;
        }}
        onChange={(chosen) => {
          const next = rowsWithFeatures(rows, chosen);
          if (!sameList(next, written)) {
            write(next);
          }
        }}
      />
      <UnsupportedValues
        items={missing.map((tag) => ({ key: tag, name: nameOf(tag) }))}
        editable={editable}
        onRemove={(tag) => write(written.filter((row) => row.tag !== tag))}
      />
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
            onReview={() => write(rows)}
          />
        </div>
      )}
    </SettingRow>
  );
}
