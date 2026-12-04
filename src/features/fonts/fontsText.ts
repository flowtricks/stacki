// The words for what the host reports: errors, problems, refusals, providers and why the screen only looks.
// Records over every code, so a new one is a compile error here until it has words.
import type {
  FontErrorCode,
  FontProblem,
  FontProblemCode,
  FontProvider,
  FontRefusal,
  FontsBlock,
  OtherSetupKind,
} from '../../../shared/properties/fonts/fontsContract';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import type { SampleMissing } from '../../../shared/properties/fonts/fontChanges';
import type { DraftProblem } from './addFontModel';
import type { FontsAccess } from '../../lib/fontsHost';
import type { NetworkCatalog } from '../../../shared/properties/fonts/fontProviderRegistry';

export const FONT_ERROR_KEYS: Readonly<Record<FontErrorCode, MessageKey>> = {
  changed: 'fonts.error.changed',
  invalid: 'fonts.error.invalid',
  blocked: 'fonts.error.blocked',
  'needs-permission': 'fonts.error.needsPermission',
  exists: 'fonts.error.exists',
  'variable-taken': 'fonts.error.variableTaken',
  'unusual-config': 'fonts.error.unusualConfig',
  'unusual-head': 'fonts.error.unusualHead',
  'staged-gone': 'fonts.error.stagedGone',
  'not-found': 'fonts.error.notFound',
  unreadable: 'fonts.error.unreadable',
  'undo-gone': 'fonts.error.undoGone',
  filesystem: 'fonts.error.filesystem',
  'set-in-code': 'fonts.error.setInCode',
  'last-weight': 'fonts.error.lastWeight',
  'online-unreachable': 'fonts.error.onlineUnreachable',
  'online-unexpected': 'fonts.error.onlineUnexpected',
  'nothing-to-recover': 'fonts.error.nothingToRecover',
};

export const SAMPLE_MISSING_KEYS: Readonly<Record<SampleMissing, MessageKey>> = {
  'no-file': 'fonts.sample.noFile',
  'not-downloaded': 'fonts.sample.notDownloaded',
  'too-large': 'fonts.sample.tooLarge',
  unreadable: 'fonts.sample.unreadable',
  'online-off': 'fonts.sample.onlineOff',
};

/** The problems worth a person's attention: each is real and has a fix. The rest are what the finder could not check. */
export const ACTIONABLE_PROBLEMS: ReadonlySet<FontProblemCode> = new Set([
  'tag-not-configured',
  'no-tag',
  'duplicate-variable',
  'file-missing',
  'variable-undefined',
  'name-not-loaded',
]);

const PROBLEM_KEYS: Readonly<Record<FontProblemCode, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'tag-not-configured': { label: 'fonts.problem.tagNotConfigured', help: 'fonts.problem.tagNotConfiguredHelp' },
  'tag-computed': { label: 'fonts.problem.tagComputed', help: 'fonts.problem.tagComputedHelp' },
  'no-tag': { label: 'fonts.problem.noTag', help: 'fonts.problem.noTagHelp' },
  'duplicate-variable': { label: 'fonts.problem.duplicate', help: 'fonts.problem.duplicateHelp' },
  'file-missing': { label: 'fonts.problem.fileMissing', help: 'fonts.problem.fileMissingHelp' },
  'variable-undefined': { label: 'fonts.problem.variableUndefined', help: 'fonts.problem.variableUndefinedHelp' },
  'name-not-loaded': { label: 'fonts.problem.nameNotLoaded', help: 'fonts.problem.nameNotLoadedHelp' },
  'config-code': { label: 'fonts.problem.configCode', help: 'fonts.problem.configCodeHelp' },
  'config-unreadable': { label: 'fonts.problem.configUnreadable', help: 'fonts.problem.configUnreadableHelp' },
};

export function problemText(translate: Translator, problem: FontProblem): { readonly label: string; readonly help: string } {
  const keys = PROBLEM_KEYS[problem.code];
  const help = translate(keys.help, { subject: problem.subject });
  const suggestion = problem.suggestion === undefined ? '' : ` ${translate('fonts.problem.suggestion', { name: problem.suggestion })}`;
  return { label: translate(keys.label, { subject: problem.subject }), help: `${help}${suggestion}` };
}

export const REFUSAL_KEYS: Readonly<Record<FontRefusal, MessageKey>> = {
  'not-font': 'fonts.refused.notFont',
  collection: 'fonts.refused.collection',
  'too-large': 'fonts.refused.tooLarge',
  mismatch: 'fonts.refused.mismatch',
  damaged: 'fonts.refused.damaged',
  unreadable: 'fonts.refused.unreadable',
  'batch-full': 'fonts.refused.batchFull',
};

export const PROVIDER_KEYS: Readonly<Record<FontProvider, MessageKey>> = {
  local: 'fonts.provider.local',
  google: 'fonts.provider.google',
  fontsource: 'fonts.provider.fontsource',
  bunny: 'fonts.provider.bunny',
  fontshare: 'fonts.provider.fontshare',
  adobe: 'fonts.provider.adobe',
  npm: 'fonts.provider.npm',
  googleicons: 'fontProviders.provider.googleicons',
  other: 'fonts.provider.other',
};

/** The service a downloaded list comes from, by name, for the consent question and the list's source line. */
export function serviceNameKey(catalog: NetworkCatalog): MessageKey {
  switch (catalog) {
    case 'fontsource':
      return 'fonts.provider.fontsource';
    case 'bunny':
      return 'fonts.provider.bunny';
    case 'fontshare':
      return 'fonts.provider.fontshare';
    case 'adobe-kit':
      return 'fonts.provider.adobe';
    default: {
      const exhaustive: never = catalog;
      return exhaustive;
    }
  }
}

export const OTHER_KEYS: Readonly<Record<OtherSetupKind, MessageKey>> = {
  'font-face': 'fonts.other.fontFace',
  'google-link': 'fonts.other.googleLink',
  'fontsource-package': 'fonts.other.fontsource',
  'loose-file': 'fonts.other.looseFile',
  'tailwind-theme': 'fonts.other.tailwind',
};

const BLOCK_KEYS: Readonly<Record<FontsBlock, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'untested-astro': { label: 'fonts.block.untested', help: 'fonts.block.untestedHelp' },
  'missing-astro': { label: 'fonts.block.missing', help: 'fonts.block.missingHelp' },
  'config-code': { label: 'fonts.block.configCode', help: 'fonts.block.configCodeHelp' },
  'config-missing': { label: 'fonts.block.configMissing', help: 'fonts.block.configMissingHelp' },
  'config-unreadable': { label: 'fonts.block.configUnreadable', help: 'fonts.block.configUnreadableHelp' },
};

export function blockText(translate: Translator, block: FontsBlock, version: string | undefined): { readonly label: string; readonly help: string } {
  const keys = BLOCK_KEYS[block];
  return { label: translate(keys.label), help: translate(keys.help, { version: version ?? '' }) };
}

/** Why a role only looks: the permissions it lacks, in plain words. */
export function lookOnlyText(translate: Translator, access: Extract<FontsAccess, { readonly kind: 'look' }>): string {
  switch (access.missing) {
    case 'code':
      return translate('fonts.lookOnly.code');
    case 'assets':
      return translate('fonts.lookOnly.assets');
    case 'both':
      return translate('fonts.lookOnly.both');
    case 'studio':
      return translate('fonts.lookOnly.studio');
    default: {
      const exhaustive: never = access.missing;
      return exhaustive;
    }
  }
}

export const DRAFT_KEYS: Readonly<Record<DraftProblem, MessageKey>> = {
  family: 'fonts.draft.family',
  variable: 'fonts.draft.variable',
  'variable-taken': 'fonts.draft.variableTaken',
  'no-files': 'fonts.draft.noFiles',
  'same-face': 'fonts.draft.sameFace',
  'no-weights': 'fonts.draft.noWeights',
  project: 'fontProviders.draft.project',
  package: 'fontProviders.draft.package',
};
