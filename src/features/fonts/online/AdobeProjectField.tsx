// The Adobe Fonts web project a font comes from: its ID, typed as the person finds it on fonts.adobe.com (Web
// Projects), checked as they type. Stacki reads only the project's public description (the families it holds), never
// asks for an Adobe password or key, and writes the ID into astro.config as Astro's provider takes it: the ID names a
// public stylesheet that every page using the project already shows, so it is not a secret.
import { isAdobeProjectId } from '../../../../shared/properties/fonts/fontProviderRegistry';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import InfoHint from '../../../ui/InfoHint';
import TipAnchor from '../../../ui/TipAnchor';

/** An ID is lowercase: a pasted one in capitals or with spaces is taken as meant. */
export function normalizedProject(typed: string): string {
  return typed.trim().toLowerCase();
}

export function AdobeProjectField({
  project,
  onChange,
  onLoad,
}: {
  readonly project: string;
  readonly onChange: (project: string) => void;
  /** Asks to contact Adobe Fonts (once) and lists the project's families. */
  readonly onLoad: () => void;
}) {
  const translate = useTranslate();
  const normalized = normalizedProject(project);
  const valid = isAdobeProjectId(normalized);
  const invalid = normalized.length > 0 && !valid;
  return (
    <div className="fonts-field">
      <span className="fonts-label">
        <label htmlFor="fonts-adobe-project">{translate('fontProviders.adobe.project')}</label>
        <InfoHint text={translate('fontProviders.adobe.projectHelp')} />
      </span>
      <div className="fonts-inline-field">
        <input
          id="fonts-adobe-project"
          type="text"
          className="fonts-mono"
          value={project}
          maxLength={32}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-invalid={invalid}
          placeholder={translate('fontProviders.adobe.projectPlaceholder')}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && valid) {
              onLoad();
            }
          }}
        />
        <TipAnchor text={valid ? undefined : translate('fontProviders.draft.project')}>
          <button type="button" className="seo-button" disabled={!valid} onClick={onLoad}>
            {translate('fontProviders.adobe.load')}
          </button>
        </TipAnchor>
      </div>
    </div>
  );
}
