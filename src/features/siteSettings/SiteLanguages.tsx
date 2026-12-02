// Site languages: which languages the site has, the default one, and whether the default's addresses carry its
// code, as rows of the Site languages group. Astro takes a language setup only whole (a default among the
// languages), so the controls change them together: listing languages for the first time also names the first as
// the default, and turning languages off takes the setup out. Pages are never created, moved or translated here.
// Custom routing and per-domain setups stay in code (one read-only row).
import { useEffect, useState } from 'react';
import { parseFieldValue, type SiteChange, type SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingsAction } from '../../ui/settingsList/SettingsRowParts';
import { CodeStateControl, WrittenValue } from './SiteCodeState';
import { SiteField } from './SiteField';
import { SITE_FIELD_ICONS } from './siteIcons';
import { SITE_FIELD_KEYS } from './siteSettingsText';

function localesOf(view: SiteFieldView | undefined): readonly string[] | undefined {
  return view?.state === 'value' && Array.isArray(view.value) ? view.value : undefined;
}

function LocalesInput({
  current,
  fallback,
  editable,
  propose,
}: {
  readonly current: readonly string[] | undefined;
  readonly fallback: string | undefined;
  readonly editable: boolean;
  readonly propose: (changes: readonly SiteChange[]) => void;
}) {
  const translate = useTranslate();
  const shown = (current ?? []).join(', ');
  const [draft, setDraft] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setDraft(shown);
    setInvalid(false);
  }, [shown]);
  const commit = (): void => {
    const items = draft.split(/[\s,]+/).filter(Boolean);
    if (items.join(', ') === shown || items.length === 0) {
      setDraft(shown);
      return;
    }
    let locales: readonly string[];
    try {
      const parsed = parseFieldValue('i18nLocales', items);
      locales = Array.isArray(parsed) ? parsed : [];
    } catch {
      setInvalid(true);
      reportErrorToast(translate('site.invalid', { field: translate(SITE_FIELD_KEYS.i18nLocales.label) }));
      return;
    }
    const first = locales[0];
    const changes: SiteChange[] = [{ field: 'i18nLocales', value: locales }];
    // The default must be one of the languages: the first takes its place when it is not.
    if (first !== undefined && (fallback === undefined || !locales.includes(fallback))) {
      changes.push({ field: 'i18nDefaultLocale', value: first });
    }
    propose(changes);
  };
  return (
    <input
      type="text"
      className="site-input settings-input"
      value={draft}
      disabled={!editable}
      aria-invalid={invalid}
      aria-label={translate(SITE_FIELD_KEYS.i18nLocales.label)}
      placeholder={translate('site.languages.placeholder')}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setInvalid(false);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        }
      }}
    />
  );
}

export function SiteLanguages({
  fields,
  editable,
  propose,
  openCode,
}: {
  readonly fields: readonly SiteFieldView[];
  readonly editable: boolean;
  readonly propose: (changes: readonly SiteChange[]) => void;
  readonly openCode: (() => void) | undefined;
}) {
  const translate = useTranslate();
  const fallbackView = fields.find((view) => view.field === 'i18nDefaultLocale');
  const localesView = fields.find((view) => view.field === 'i18nLocales');
  const prefixView = fields.find((view) => view.field === 'i18nPrefixDefault');
  const locales = localesOf(localesView);
  const fallback = fallbackView?.state === 'value' && typeof fallbackView.value === 'string' ? fallbackView.value : undefined;
  const LocalesIcon = SITE_FIELD_ICONS.i18nLocales;
  const DefaultIcon = SITE_FIELD_ICONS.i18nDefaultLocale;
  const localesRow = {
    icon: <LocalesIcon size={16} />,
    label: translate(SITE_FIELD_KEYS.i18nLocales.label),
    help: translate(SITE_FIELD_KEYS.i18nLocales.help),
  };
  const byCode = [fallbackView, localesView].some((view) => view?.state === 'code' || view?.state === 'unsupported');
  if (byCode) {
    const written = [fallbackView, localesView].find((view) => view?.state === 'unsupported');
    return written?.state === 'unsupported' ? (
      <SettingsRow
        {...localesRow}
        attributes={{ 'data-field': 'i18nLocales', 'data-state': 'unsupported' }}
        control={<CodeStateControl written="other" openCode={openCode} />}
        below={<WrittenValue text={written.written} />}
      />
    ) : (
      <SettingsRow
        {...localesRow}
        attributes={{ 'data-field': 'i18nLocales', 'data-state': 'code' }}
        control={<CodeStateControl written="code" openCode={openCode} />}
      />
    );
  }
  const off = locales === undefined && fallback === undefined;
  return (
    <>
      <SettingsRow
        {...localesRow}
        attributes={{ 'data-field': 'i18nLocales', 'data-state': off ? 'unset' : 'value' }}
        {...(!off && editable
          ? {
              control: (
                <SettingsAction
                  label={translate('site.languages.off')}
                  onClick={() =>
                    propose([
                      { field: 'i18nDefaultLocale', value: undefined },
                      { field: 'i18nLocales', value: undefined },
                    ])
                  }
                />
              ),
            }
          : {})}
        wide={<LocalesInput current={locales} fallback={fallback} editable={editable} propose={propose} />}
      />
      {!off && locales !== undefined && (
        <SettingsRow
          icon={<DefaultIcon size={16} />}
          label={translate(SITE_FIELD_KEYS.i18nDefaultLocale.label)}
          help={translate(SITE_FIELD_KEYS.i18nDefaultLocale.help)}
          attributes={{ 'data-field': 'i18nDefaultLocale', 'data-state': 'value' }}
          control={
            <Dropdown<string>
              ariaLabel={translate(SITE_FIELD_KEYS.i18nDefaultLocale.label)}
              className="site-dropdown settings-dropdown"
              value={fallback ?? locales[0] ?? ''}
              disabled={!editable}
              options={locales.map((locale) => ({ value: locale, label: locale }))}
              onChange={(next) => {
                if (next !== fallback) {
                  propose([{ field: 'i18nDefaultLocale', value: next }]);
                }
              }}
            />
          }
        />
      )}
      {!off && prefixView !== undefined && <SiteField view={prefixView} editable={editable} propose={propose} openCode={openCode} />}
    </>
  );
}
