// The language pickers of Config: a designer picks "French · Français  fr" from a searchable list instead of typing
// codes. The site's languages (`i18n.locales`) are removable tags with an "Add a language" picker after them, kept in
// code order (Astro gives the order no meaning); the default language (`i18n.defaultLocale`) and a fallback's
// languages are one choice among the languages already chosen. Every list ends with "Custom code…" for a code it
// does not hold, checked as a BCP 47 language tag before it is kept; a bad one says why in the field, never as a
// paragraph. Names come from the platform (locales.ts).
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { CloseIcon } from '../../ui/Icons';
import type { ControlProps } from './ConfigControls';
import { optionLabel } from './configText';
import { customLocale, LOCALE_CODES, localeKeywords, localeLabel, localeNames, SITE_LOCALES_MAX, sortedLocales } from './locales';

const ADD = '\u0000add';
const UNSET = '\u0000unset';

/** A listed or chosen code as a picker row: both names, the code muted after them. */
export function localeOption(code: string): DropdownOption<string> {
  const names = localeNames(code);
  return { value: code, label: localeLabel(names), hint: code, keywords: localeKeywords(names) };
}

/** "Custom code…": a code the list does not hold, checked before it is kept. */
function customRow(translate: Translator) {
  return {
    label: translate('config.locale.custom'),
    placeholder: translate('config.locale.customPlaceholder'),
    validate: (text: string) => (customLocale(text) === undefined ? translate('config.locale.invalid') : undefined),
    onCreate: (text: string) => customLocale(text) ?? text.trim(),
  };
}

function itemsOf(view: ControlProps['view']): readonly string[] {
  if (view.state !== 'value' || !Array.isArray(view.value)) {
    return [];
  }
  return view.value.flatMap((item: unknown) => (typeof item === 'string' ? [item] : []));
}

/** The site's languages: removable tags, then "Add a language". Every change proposes the whole sorted list. */
export function LocaleListControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const items = itemsOf(view);
  const label = optionLabel(translate, option);
  const send = (next: readonly string[]): void => {
    propose([{ id: option.id, value: next.length === 0 ? undefined : [...sortedLocales(next)] }]);
  };
  const remaining = LOCALE_CODES.filter((code) => !items.includes(code));
  return (
    <div className="config-chips config-locales" role="list" aria-label={label} data-locales="">
      {items.map((code) => (
        <span key={code} className="config-chip config-locale-tag" role="listitem" data-locale={code} data-tooltip={localeLabel(localeNames(code))}>
          {/* A code the platform cannot name is shown once, as the code. */}
          {localeNames(code).english !== code && <span className="config-locale-name">{localeNames(code).english}</span>}
          <span className="config-locale-code">{code}</span>
          {!disabled && (
            <button
              type="button"
              className="config-chip-remove"
              aria-label={translate('config.chip.remove', { value: localeNames(code).english })}
              onClick={() => send(items.filter((each) => each !== code))}
            >
              <CloseIcon size={10} />
            </button>
          )}
        </span>
      ))}
      {!disabled && items.length < SITE_LOCALES_MAX && (
        <Dropdown<string>
          ariaLabel={translate('config.locale.add')}
          className="settings-dropdown config-chip-add config-locale-add"
          value={ADD}
          options={[{ value: ADD, label: translate('config.locale.add') }, ...remaining.map(localeOption)]}
          searchable
          searchPlaceholder={translate('config.locale.search')}
          createRow={customRow(translate)}
          onChange={(next) => {
            if (next !== ADD && !items.includes(next)) {
              send([...items, next]);
            }
          }}
        />
      )}
    </div>
  );
}

/**
 * One language among those the site lists (the default language, a fallback's). With none listed yet it says to add
 * them first. Astro's default for it, when it has one, is the empty choice.
 */
export function LocaleChoiceControl({ option, view, disabled, propose, chosen }: ControlProps & { readonly chosen: readonly string[] }) {
  const translate = useTranslate();
  const current = view.state === 'value' && typeof view.value === 'string' ? view.value : undefined;
  const offered = sortedLocales(current === undefined ? chosen : [...chosen, current]);
  const empty = offered.length === 0;
  return (
    <Dropdown<string>
      ariaLabel={optionLabel(translate, option)}
      className="settings-dropdown config-locale-choice"
      value={current ?? UNSET}
      options={[
        ...(current === undefined ? [{ value: UNSET, label: translate(empty ? 'config.locale.chooseFirst' : 'config.notSet'), dim: true }] : []),
        ...offered.map(localeOption),
      ]}
      disabled={disabled || empty}
      searchable
      searchPlaceholder={translate('config.locale.search')}
      onChange={(next) => {
        if (next !== UNSET && next !== current) {
          propose([{ id: option.id, value: next }]);
        }
      }}
    />
  );
}
