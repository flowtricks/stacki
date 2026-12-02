// The controls a Site setting's row ends with: a text input (small, or wide for a web address or a list), a compact
// dropdown whose first choice is Astro's default (shown quietly when nothing is written), and a switch. A control
// never writes: it proposes a change, and the screen reviews it first.
import { useEffect, useState, type KeyboardEvent } from 'react';
import { fieldSpec, type SiteChange, type SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { Switch } from '../../ui/Switch';
import { inputWidthOf, shownText, typedValue } from './siteFieldValues';
import { choiceLabel, SITE_FIELD_KEYS } from './siteSettingsText';

export interface SiteControlProps {
  readonly view: SiteFieldView;
  readonly editable: boolean;
  readonly propose: (changes: readonly SiteChange[]) => void;
}

/** The dropdown value that stands for "nothing written: Astro's default". */
export const UNSET_CHOICE = '\u0000unset';

export function TextSetting({ view, editable, propose }: SiteControlProps) {
  const translate = useTranslate();
  const current = view.state === 'value' ? shownText(view.value) : '';
  const [draft, setDraft] = useState(current);
  const [invalid, setInvalid] = useState(false);
  const fallback = fieldSpec(view.field).fallback;
  useEffect(() => {
    setDraft(current);
    setInvalid(false);
  }, [current]);
  const commit = (): void => {
    if (draft.trim() === current) {
      setDraft(current);
      return;
    }
    if (draft.trim() === '') {
      // Emptied: the setting goes, and Astro's default applies.
      propose([{ field: view.field, value: undefined }]);
      return;
    }
    const value = typedValue(view, draft);
    if (value === undefined) {
      setInvalid(true);
      reportErrorToast(translate('site.invalid', { field: translate(SITE_FIELD_KEYS[view.field].label) }));
      return;
    }
    setInvalid(false);
    propose([{ field: view.field, value }]);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft(current);
      setInvalid(false);
    }
  };
  return (
    <input
      type="text"
      className={inputWidthOf(view) === 'small' ? 'site-input settings-input-small' : 'site-input settings-input'}
      value={draft}
      disabled={!editable}
      aria-invalid={invalid}
      aria-label={translate(SITE_FIELD_KEYS[view.field].label)}
      placeholder={fallback === undefined ? translate('site.notSet') : shownText(fallback)}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setInvalid(false);
      }}
      onBlur={commit}
      onKeyDown={keys}
    />
  );
}

export function ChoiceSetting({ view, editable, propose }: SiteControlProps) {
  const translate = useTranslate();
  const spec = fieldSpec(view.field);
  const value = view.state === 'value' && typeof view.value === 'string' ? view.value : UNSET_CHOICE;
  const fallback = typeof spec.fallback === 'string' ? choiceLabel(translate, view.field, spec.fallback) : translate('site.notSet');
  const options = [
    // Nothing written: the trigger shows Astro's default quietly (dim), and picking it takes the setting out.
    { value: UNSET_CHOICE, label: translate('site.default', { value: fallback }), dim: true },
    ...(spec.choices ?? []).map((choice) => ({ value: choice, label: choiceLabel(translate, view.field, choice) })),
  ];
  return (
    <Dropdown<string>
      ariaLabel={translate(SITE_FIELD_KEYS[view.field].label)}
      className="site-dropdown settings-dropdown"
      value={value}
      options={options}
      disabled={!editable}
      onChange={(next) => {
        if (next !== value) {
          propose([{ field: view.field, value: next === UNSET_CHOICE ? undefined : next }]);
        }
      }}
    />
  );
}

export function ToggleSetting({ view, editable, propose }: SiteControlProps) {
  const translate = useTranslate();
  const fallback = fieldSpec(view.field).fallback === true;
  const on = view.state === 'value' ? view.value === true : fallback;
  return (
    <Switch
      label={translate(SITE_FIELD_KEYS[view.field].label)}
      checked={on}
      disabled={!editable}
      onToggle={() => propose([{ field: view.field, value: !on }])}
    />
  );
}
