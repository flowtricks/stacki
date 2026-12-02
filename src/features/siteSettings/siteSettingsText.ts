// The words for what the Site settings host reports: every setting's label and tip, each choice, errors and the
// reasons the screen only looks. Records over every code, so a new one is a compile error here until it has words.
import type { SiteBlock, SiteErrorCode, SiteFieldId, SiteSection } from '../../../shared/properties/siteSettings/siteSettingsContract';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

export const SITE_ERROR_KEYS: Readonly<Record<SiteErrorCode, MessageKey>> = {
  changed: 'site.error.changed',
  invalid: 'site.error.invalid',
  blocked: 'site.error.blocked',
  'needs-permission': 'site.error.needsPermission',
  'unusual-config': 'site.error.unusualConfig',
  'set-in-code': 'site.error.setInCode',
  unreadable: 'site.error.unreadable',
  'not-found': 'site.error.notFound',
  'too-large': 'site.error.tooLarge',
  'undo-gone': 'site.error.undoGone',
  filesystem: 'site.error.filesystem',
};

export const SITE_BLOCK_KEYS: Readonly<Record<SiteBlock, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'config-missing': { label: 'site.block.configMissing', help: 'site.block.configMissingHelp' },
  'config-unreadable': { label: 'site.block.configUnreadable', help: 'site.block.configUnreadableHelp' },
  'config-code': { label: 'site.block.configCode', help: 'site.block.configCodeHelp' },
  'astro-missing': { label: 'site.block.astroMissing', help: 'site.block.astroMissingHelp' },
  'astro-untested': { label: 'site.block.astroUntested', help: 'site.block.astroUntestedHelp' },
};

export const SITE_SECTION_KEYS: Readonly<Record<SiteSection, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  address: { label: 'site.section.address', help: 'site.section.addressHelp' },
  urls: { label: 'site.section.urls', help: 'site.section.urlsHelp' },
  languages: { label: 'site.section.languages', help: 'site.section.languagesHelp' },
  images: { label: 'site.section.images', help: 'site.section.imagesHelp' },
  speed: { label: 'site.section.speed', help: 'site.section.speedHelp' },
  preview: { label: 'site.section.preview', help: 'site.section.previewHelp' },
  security: { label: 'site.section.security', help: 'site.section.securityHelp' },
};

export const SITE_FIELD_KEYS: Readonly<Record<SiteFieldId, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  site: { label: 'site.field.site', help: 'site.field.siteHelp' },
  base: { label: 'site.field.base', help: 'site.field.baseHelp' },
  trailingSlash: { label: 'site.field.trailingSlash', help: 'site.field.trailingSlashHelp' },
  buildFormat: { label: 'site.field.buildFormat', help: 'site.field.buildFormatHelp' },
  i18nDefaultLocale: { label: 'site.field.i18nDefaultLocale', help: 'site.field.i18nDefaultLocaleHelp' },
  i18nLocales: { label: 'site.field.i18nLocales', help: 'site.field.i18nLocalesHelp' },
  i18nPrefixDefault: { label: 'site.field.i18nPrefixDefault', help: 'site.field.i18nPrefixDefaultHelp' },
  imageDomains: { label: 'site.field.imageDomains', help: 'site.field.imageDomainsHelp' },
  imageLayout: { label: 'site.field.imageLayout', help: 'site.field.imageLayoutHelp' },
  imageResponsiveStyles: { label: 'site.field.imageResponsiveStyles', help: 'site.field.imageResponsiveStylesHelp' },
  prefetch: { label: 'site.field.prefetch', help: 'site.field.prefetchHelp' },
  inlineStylesheets: { label: 'site.field.inlineStylesheets', help: 'site.field.inlineStylesheetsHelp' },
  serverPort: { label: 'site.field.serverPort', help: 'site.field.serverPortHelp' },
  serverHost: { label: 'site.field.serverHost', help: 'site.field.serverHostHelp' },
  devToolbar: { label: 'site.field.devToolbar', help: 'site.field.devToolbarHelp' },
  checkOrigin: { label: 'site.field.checkOrigin', help: 'site.field.checkOriginHelp' },
};

/** Each choice of a dropdown setting, in Astro's own values. */
export const SITE_CHOICE_KEYS: Readonly<Record<string, MessageKey>> = {
  'trailingSlash.ignore': 'site.choice.trailingSlash.ignore',
  'trailingSlash.always': 'site.choice.trailingSlash.always',
  'trailingSlash.never': 'site.choice.trailingSlash.never',
  'buildFormat.directory': 'site.choice.buildFormat.directory',
  'buildFormat.file': 'site.choice.buildFormat.file',
  'buildFormat.preserve': 'site.choice.buildFormat.preserve',
  'imageLayout.constrained': 'site.choice.imageLayout.constrained',
  'imageLayout.fixed': 'site.choice.imageLayout.fixed',
  'imageLayout.full-width': 'site.choice.imageLayout.fullWidth',
  'imageLayout.none': 'site.choice.imageLayout.none',
  'inlineStylesheets.auto': 'site.choice.inlineStylesheets.auto',
  'inlineStylesheets.always': 'site.choice.inlineStylesheets.always',
  'inlineStylesheets.never': 'site.choice.inlineStylesheets.never',
};

export function choiceLabel(translate: Translator, field: SiteFieldId, value: string): string {
  const key = SITE_CHOICE_KEYS[`${field}.${value}`];
  return key === undefined ? value : translate(key);
}
