// The advanced settings that are one choice: `display` (font-display) and `stretch` as dropdowns, and
// `optimizedFallbacks` as a switch. Each choice opens Review changes at once; "Default" takes the key out so
// Astro's own default applies (swap; no stretch; optimized fallbacks on). Each display value says what it does
// under its name in the menu.
import { FONT_DISPLAYS, STRETCH_KEYWORDS, type FontDisplay } from '../../../../shared/properties/fonts/fontAdvanced';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import SegSwitch from '../../../ui/SegSwitch';
import { ROW_KEYS } from './advancedModel';
import { SettingRow } from './SettingRow';
import { UnsupportedValues } from './SupportNotes';
import { axisOf } from './supportModel';
import { statusOf, type RowProps } from './rowProps';

const DEFAULT = 'default';

/** What each `font-display` value does, in plain words, under its name in the menu. */
const DISPLAY_HINTS: Readonly<Record<FontDisplay, MessageKey>> = {
  swap: 'fonts.advanced.displayHint.swap',
  block: 'fonts.advanced.displayHint.block',
  fallback: 'fonts.advanced.displayHint.fallback',
  optional: 'fonts.advanced.displayHint.optional',
  auto: 'fonts.advanced.displayHint.auto',
};

export function DisplayRow({ setting, editable, version, send, end }: RowProps<FontDisplay>) {
  const translate = useTranslate();
  const value = setting.kind === 'value' ? setting.value : DEFAULT;
  const options = [
    { value: DEFAULT, label: translate('fonts.advanced.defaultValue', { value: 'swap' }), description: translate(DISPLAY_HINTS.swap) },
    ...FONT_DISPLAYS.map((display) => ({ value: display, label: display, description: translate(DISPLAY_HINTS[display]) })),
  ];
  return (
    <SettingRow name="display" status={statusOf(setting)} version={version} layout="field" end={end}>
      <Dropdown<string>
        ariaLabel={translate(ROW_KEYS.display.label)}
        className="fonts-setting-dropdown"
        value={value}
        disabled={!editable}
        options={options}
        optionLayout="stacked"
        menuWidthMin={260}
        onChange={(next) => {
          if (next === value) {
            return;
          }
          const display = FONT_DISPLAYS.find((each) => each === next);
          send({ key: 'display', value: display });
        }}
      />
    </SettingRow>
  );
}

export function StretchRow({ setting, editable, version, send, end, support }: RowProps<string>) {
  const translate = useTranslate();
  const value = setting.kind === 'value' ? setting.value : DEFAULT;
  // A percentage written in the config is kept as a choice of its own, so reading it never loses it.
  const written = setting.kind === 'value' && !STRETCH_KEYWORDS.some((keyword) => keyword === setting.value) ? [setting.value] : [];
  const options = [
    { value: DEFAULT, label: translate('fonts.advanced.defaultValue', { value: 'normal' }) },
    ...STRETCH_KEYWORDS.map((keyword) => ({ value: keyword, label: keyword })),
    ...written.map((each) => ({ value: each, label: each })),
  ];
  return (
    <SettingRow name="stretch" status={statusOf(setting)} version={version} layout="field" end={end}>
      <Dropdown<string>
        ariaLabel={translate(ROW_KEYS.stretch.label)}
        className="fonts-setting-dropdown"
        value={value}
        disabled={!editable}
        options={options}
        onChange={(next) => {
          if (next !== value) {
            send({ key: 'stretch', value: next === DEFAULT ? undefined : next });
          }
        }}
      />
      {/* A width written for a font with no width axis has no effect: flagged, with its remove. */}
      <UnsupportedValues
        items={
          setting.kind === 'value' && support.axes.kind === 'known' && axisOf(support, 'wdth') === undefined ? [{ key: 'stretch', name: setting.value }] : []
        }
        editable={editable}
        onRemove={() => send({ key: 'stretch', value: undefined })}
      />
    </SettingRow>
  );
}

export function OptimizedFallbacksRow({ setting, editable, version, send, end }: RowProps<boolean>) {
  const translate = useTranslate();
  // Astro's default is on. The Props panel's own on/off control (SegSwitch), stacked under the label like every field.
  const checked = setting.kind === 'value' ? setting.value : true;
  return (
    <SettingRow name="optimizedFallbacks" status={statusOf(setting)} version={version} layout="field" end={end}>
      <SegSwitch
        options={[
          { value: true, label: translate('config.choice.on'), ...(editable ? {} : { disabledReason: translate('fonts.lookOnly.code') }) },
          { value: false, label: translate('config.choice.off'), ...(editable ? {} : { disabledReason: translate('fonts.lookOnly.code') }) },
        ]}
        current={checked}
        onPick={(value) => {
          if (value !== checked) {
            send({ key: 'optimizedFallbacks', value });
          }
        }}
      />
    </SettingRow>
  );
}
