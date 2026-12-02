// The "how often" and "priority" choices, for a generated sitemap's options and a static file's entries.
import { CHANGE_FREQUENCIES, changeFrequency, type ChangeFrequency } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { ReactNode } from 'react';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';

const FREQUENCY_KEYS: Readonly<Record<ChangeFrequency, MessageKey>> = {
  always: 'seo.sitemap.freq.always',
  hourly: 'seo.sitemap.freq.hourly',
  daily: 'seo.sitemap.freq.daily',
  weekly: 'seo.sitemap.freq.weekly',
  monthly: 'seo.sitemap.freq.monthly',
  yearly: 'seo.sitemap.freq.yearly',
  never: 'seo.sitemap.freq.never',
};

const PRIORITIES = ['1.0', '0.9', '0.8', '0.7', '0.6', '0.5', '0.4', '0.3', '0.2', '0.1', '0.0'] as const;

// A value the list does not offer (a hand-written 0.55) is shown as it is.
function withCurrent(options: readonly DropdownOption<string>[], current: string): readonly DropdownOption<string>[] {
  return options.some((option) => option.value === current) ? options : [...options, { value: current, label: current }];
}

function frequencyOptions(translate: Translator): readonly DropdownOption<string>[] {
  return [{ value: '', label: translate('seo.sitemap.unset') }, ...CHANGE_FREQUENCIES.map((value) => ({ value, label: translate(FREQUENCY_KEYS[value]) }))];
}

/** A choice's row: an optional leading icon, its words, and the compact choice at the end. */
function ChoiceRow({ icon, label, children }: { readonly icon: ReactNode; readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="seo-row sitemap-field">
      {icon !== undefined && <span className="sitemap-icon">{icon}</span>}
      <span className="seo-row-name">{label}</span>
      {children}
    </div>
  );
}

export function FrequencyChoice(props: {
  readonly icon?: ReactNode;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: ChangeFrequency | undefined) => void;
}) {
  const translate = useTranslate();
  return (
    <ChoiceRow icon={props.icon} label={translate('seo.sitemap.changefreq')}>
      <Dropdown<string>
        ariaLabel={translate('seo.sitemap.changefreq')}
        className="sitemap-choice"
        value={props.value}
        disabled={props.disabled}
        options={withCurrent(frequencyOptions(translate), props.value)}
        onChange={(value) => props.onChange(value === '' ? undefined : changeFrequency(value))}
      />
    </ChoiceRow>
  );
}

export function PriorityChoice(props: {
  readonly icon?: ReactNode;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: string | undefined) => void;
}) {
  const translate = useTranslate();
  return (
    <ChoiceRow icon={props.icon} label={translate('seo.sitemap.priority')}>
      <Dropdown<string>
        ariaLabel={translate('seo.sitemap.priority')}
        className="sitemap-choice"
        value={props.value}
        disabled={props.disabled}
        options={withCurrent([{ value: '', label: translate('seo.sitemap.unset') }, ...PRIORITIES.map((value) => ({ value, label: value }))], props.value)}
        onChange={(value) => props.onChange(value === '' ? undefined : value)}
      />
    </ChoiceRow>
  );
}
