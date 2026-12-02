// Site languages: which languages the site has, the default one, and whether the default's addresses carry its
// code. Astro takes a language setup only whole (a default among the languages), so the controls change them
// together: listing languages for the first time also names the first as the default, and turning languages off
// takes the setup out. Pages are never created, moved or translated here. Custom routing and per-domain setups
// stay in code (shown read-only).
import { useEffect, useState } from 'react';
import { parseFieldValue, type SiteChange, type SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import InfoHint from '../../ui/InfoHint';
import { CodeState, SiteField } from './SiteField';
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
      className="site-input"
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
  const byCode = [fallbackView, localesView].some((view) => view?.state === 'code' || view?.state === 'unsupported');
  if (byCode) {
    const written = [fallbackView, localesView].find((view) => view?.state === 'unsupported');
    return <CodeState written={written?.state === 'unsupported' ? written.written : undefined} openCode={openCode} translate={translate} />;
  }
  const off = locales === undefined && fallback === undefined;
  return (
    <div className="site-fields">
      <div className="site-field" data-field="i18nLocales" data-state={off ? 'unset' : 'value'}>
        <div className="site-field-head">
          <span className="site-field-label">
            {translate(SITE_FIELD_KEYS.i18nLocales.label)}
            <InfoHint text={translate(SITE_FIELD_KEYS.i18nLocales.help)} />
          </span>
          {!off && editable && (
            <button
              type="button"
              className="site-link"
              onClick={() =>
                propose([
                  { field: 'i18nDefaultLocale', value: undefined },
                  { field: 'i18nLocales', value: undefined },
                ])
              }
            >
              {translate('site.languages.off')}
            </button>
          )}
        </div>
        <LocalesInput current={locales} fallback={fallback} editable={editable} propose={propose} />
      </div>
      {!off && locales !== undefined && (
        <div className="site-field" data-field="i18nDefaultLocale" data-state="value">
          <div className="site-field-head">
            <span className="site-field-label">
              {translate(SITE_FIELD_KEYS.i18nDefaultLocale.label)}
              <InfoHint text={translate(SITE_FIELD_KEYS.i18nDefaultLocale.help)} />
            </span>
          </div>
          <Dropdown<string>
            ariaLabel={translate(SITE_FIELD_KEYS.i18nDefaultLocale.label)}
            className="site-dropdown"
            value={fallback ?? locales[0] ?? ''}
            disabled={!editable}
            options={locales.map((locale) => ({ value: locale, label: locale }))}
            onChange={(next) => {
              if (next !== fallback) {
                propose([{ field: 'i18nDefaultLocale', value: next }]);
              }
            }}
          />
        </div>
      )}
      {!off && prefixView !== undefined && <SiteField view={prefixView} editable={editable} propose={propose} openCode={openCode} />}
    </div>
  );
}
