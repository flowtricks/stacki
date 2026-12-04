// The language pickers of Config: a designer picks "French · Français  fr" from a searchable list instead of typing
// codes. The site's languages (`i18n.locales`) are removable tags with an "Add a language" picker after them, kept in
// code order (Astro gives the order no meaning); the default language (`i18n.defaultLocale`) and a fallback's
// languages are one choice among the languages already chosen. Every list ends with "Custom code…" for a code it
// does not hold, checked as a BCP 47 language tag before it is kept; a bad one says why in the field, never as a
// paragraph. Names come from the platform (locales.ts).
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useState } from 'react';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import DropdownMulti from '../../ui/DropdownMulti';
import { CloseIcon } from '../../ui/Icons';
import type { ControlProps } from './ConfigControls';
import { optionLabel } from './configText';
import { customLocale, LOCALE_CODES, localeKeywords, localeLabel, localeNames, SITE_LOCALES_MAX, sortedLocales } from './locales';

const UNSET = '\u0000unset';

/** A listed or chosen code as a picker row: both names, the code muted after them. */
export function localeOption(code: string): DropdownOption<string> {
  const names = localeNames(code);
  return { value: code, label: localeLabel(names), hint: code, keywords: localeKeywords(names) };
}

function itemsOf(view: ControlProps['view']): readonly string[] {
  if (view.state !== 'value' || !Array.isArray(view.value)) {
    return [];
  }
  return view.value.flatMap((item: unknown) => (typeof item === 'string' ? [item] : []));
}

/**
 * The site's languages: removable tags, then the shared multi-select (DropdownMulti, as a font's weights): the menu
 * stays open while languages are checked and unchecked, a chosen one carries a check at the end of its row, the
 * search keeps its text, and the new list is written once, when the menu closes. Rows stay in code order, chosen or
 * not, as the weights keep theirs. "Custom code…" ends the list: a field under the tags takes a code the list lacks.
 */
export function LocaleListControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const items = itemsOf(view);
  const label = optionLabel(translate, option);
  const [custom, setCustom] = useState<{ readonly text: string; readonly problem: string | undefined } | undefined>(undefined);
  const send = (next: readonly string[]): void => {
    propose([{ id: option.id, value: next.length === 0 ? undefined : [...sortedLocales(next)] }]);
  };
  // Every listed code, and any custom one already chosen, so a chosen language is always a checked row.
  const codes = sortedLocales([...LOCALE_CODES, ...items]);
  const addCustom = (): void => {
    if (custom === undefined) {
      return;
    }
    const code = customLocale(custom.text);
    if (code === undefined) {
      setCustom({ ...custom, problem: translate('config.locale.invalid') });
      return;
    }
    setCustom(undefined);
    if (!items.includes(code)) {
      send([...items, code]);
    }
  };
  return (
    <div className="config-locales" data-locales="">
      {items.length > 0 && (
        <div className="config-chips" role="list" aria-label={label}>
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
        </div>
      )}
      {!disabled && (
        <DropdownMulti<string>
          ariaLabel={translate('config.locale.add')}
          className="settings-dropdown config-locale-add"
          values={items}
          options={codes.map(localeOption)}
          summary={() => translate('config.locale.add')}
          searchable
          onChange={(next) => send(next.slice(0, SITE_LOCALES_MAX))}
          action={{ label: translate('config.locale.custom'), onSelect: () => setCustom({ text: '', problem: undefined }) }}
        />
      )}
      {custom !== undefined && (
        <input
          type="text"
          className="settings-input config-locale-custom"
          aria-label={translate('config.locale.custom')}
          aria-invalid={custom.problem === undefined ? undefined : true}
          data-tooltip={custom.problem}
          placeholder={translate('config.locale.customPlaceholder')}
          value={custom.text}
          spellCheck={false}
          autoFocus
          onChange={(event) => setCustom({ text: event.target.value, problem: undefined })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addCustom();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setCustom(undefined);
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
