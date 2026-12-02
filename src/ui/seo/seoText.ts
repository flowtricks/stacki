// The words for what the host reports: errors, notes and how a file is made. Records over every code, so a
// new one is a compile error here until it has words.
import type { SeoErrorCode, SeoNote, SeoNoteCode, SeoSource } from '../../../shared/properties/seo/seoContract';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

export const SEO_ERROR_KEYS: Readonly<Record<SeoErrorCode, MessageKey>> = {
  changed: 'seo.error.changed',
  'not-found': 'seo.error.notFound',
  invalid: 'seo.error.invalid',
  unreadable: 'seo.error.unreadable',
  'too-large': 'seo.error.tooLarge',
  denied: 'seo.error.denied',
  'needs-code': 'seo.error.needsCode',
  'config-desktop': 'seo.error.configDesktop',
  'unusual-config': 'seo.error.unusualConfig',
  'site-required': 'seo.error.siteRequired',
  exists: 'seo.error.exists',
  'install-failed': 'seo.error.installFailed',
  busy: 'seo.error.busy',
  'undo-gone': 'seo.error.undoGone',
  filesystem: 'seo.error.filesystem',
};

export const SEO_NOTE_KEYS: Readonly<Record<SeoNoteCode, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  conflict: { label: 'seo.note.conflict', help: 'seo.note.conflictHelp' },
  'site-missing': { label: 'seo.note.siteMissing', help: 'seo.note.siteMissingHelp' },
  'site-computed': { label: 'seo.note.siteComputed', help: 'seo.note.siteComputedHelp' },
  'base-path': { label: 'seo.note.basePath', help: 'seo.note.basePathHelp' },
  cloudflare: { label: 'seo.note.cloudflare', help: 'seo.note.cloudflareHelp' },
  environments: { label: 'seo.note.environments', help: 'seo.note.environmentsHelp' },
  'not-enabled': { label: 'seo.note.notEnabled', help: 'seo.note.notEnabledHelp' },
  'not-installed': { label: 'seo.note.notInstalled', help: 'seo.note.notInstalledHelp' },
  'config-unreadable': { label: 'seo.note.configUnreadable', help: 'seo.note.configUnreadableHelp' },
};

export function noteText(translate: Translator, note: SeoNote): { readonly label: string; readonly help: string } {
  const keys = SEO_NOTE_KEYS[note.code];
  return { label: translate(keys.label, { detail: note.detail }), help: translate(keys.help, { detail: note.detail }) };
}

/** The one short line saying how this site makes the file now. */
export function madeByText(translate: Translator, source: SeoSource | undefined): string {
  if (source === undefined) {
    return translate('seo.made.none');
  }
  const file = source.file ?? '';
  switch (source.kind) {
    case 'public-file':
      return translate('seo.made.publicFile', { file });
    case 'endpoint':
      return translate('seo.made.endpoint', { file });
    case 'integration':
      return translate('seo.made.integration', { name: source.name });
    case 'emdash':
      return translate('seo.made.emdash');
    case 'build-script':
      return translate('seo.made.buildScript', { name: source.name });
    case 'redirect':
      return translate('seo.made.redirect', { file });
    default: {
      const exhaustive: never = source.kind;
      return exhaustive;
    }
  }
}

/** The status line's own words for how the file is made: short, with where in the tip (`madeByText`). */
export function statusText(translate: Translator, source: SeoSource | undefined): string {
  if (source?.kind === 'endpoint') {
    return translate('seo.made.code');
  }
  return madeByText(translate, source);
}
