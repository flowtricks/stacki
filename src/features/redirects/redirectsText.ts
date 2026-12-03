// The words for what the Redirects host reports: errors, where the list is kept, what is wrong with a rule, why a
// rule is not edited here, and the other files rules come from. Records over every code, so a new one is a
// compile error here until it has words.
import type { RedirectProblemCode } from '../../../shared/properties/redirects/redirectChecks';
import type { ImportNote, ImportSkip } from '../../../shared/properties/redirects/redirectImport';
import type {
  OtherRedirectSource,
  RedirectErrorCode,
  RedirectLock,
  RedirectsTarget,
  RedirectTargetBlock,
} from '../../../shared/properties/redirects/redirectsContract';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

export const REDIRECT_ERROR_KEYS: Readonly<Record<RedirectErrorCode, MessageKey>> = {
  changed: 'redirects.error.changed',
  invalid: 'redirects.error.invalid',
  'not-editable': 'redirects.error.notEditable',
  exists: 'redirects.error.exists',
  blocked: 'redirects.error.blocked',
  'needs-permission': 'redirects.error.needsPermission',
  'needs-code': 'redirects.error.needsCode',
  'unusual-config': 'redirects.error.unusualConfig',
  unreadable: 'redirects.error.unreadable',
  'not-found': 'redirects.error.notFound',
  'too-large': 'redirects.error.tooLarge',
  'undo-gone': 'redirects.error.undoGone',
  filesystem: 'redirects.error.filesystem',
};

export const REDIRECT_PROBLEM_KEYS: Readonly<Record<RedirectProblemCode, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  loop: { label: 'redirects.problem.loop', help: 'redirects.problem.loopHelp' },
  chain: { label: 'redirects.problem.chain', help: 'redirects.problem.chainHelp' },
  duplicate: { label: 'redirects.problem.duplicate', help: 'redirects.problem.duplicateHelp' },
  'page-hidden': { label: 'redirects.problem.pageHidden', help: 'redirects.problem.pageHiddenHelp' },
  'no-page': { label: 'redirects.problem.noPage', help: 'redirects.problem.noPageHelp' },
  slash: { label: 'redirects.problem.slash', help: 'redirects.problem.slashHelp' },
  case: { label: 'redirects.problem.case', help: 'redirects.problem.caseHelp' },
};

/** The one-click fix each problem offers, named in its tip. */
export const REDIRECT_FIX_KEYS: Readonly<Record<RedirectProblemCode, MessageKey>> = {
  loop: 'redirects.fix.loop',
  chain: 'redirects.fix.chain',
  duplicate: 'redirects.fix.duplicate',
  'page-hidden': 'redirects.fix.pageHidden',
  'no-page': 'redirects.fix.noPage',
  slash: 'redirects.fix.slash',
  case: 'redirects.fix.case',
};

export const IMPORT_SKIP_KEYS: Readonly<Record<ImportSkip, MessageKey>> = {
  columns: 'redirects.import.skip.columns',
  from: 'redirects.import.skip.from',
  to: 'redirects.import.skip.to',
  status: 'redirects.import.skip.status',
  repeated: 'redirects.import.skip.repeated',
  exists: 'redirects.import.skip.exists',
};

export const IMPORT_NOTE_KEYS: Readonly<Record<ImportNote, MessageKey>> = {
  'slash-added': 'redirects.import.note.slashAdded',
  'domain-removed': 'redirects.import.note.domainRemoved',
};

export const REDIRECT_LOCK_KEYS: Readonly<Record<RedirectLock, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  code: { label: 'redirects.lock.code', help: 'redirects.lock.codeHelp' },
  status: { label: 'redirects.lock.status', help: 'redirects.lock.statusHelp' },
  force: { label: 'redirects.lock.force', help: 'redirects.lock.forceHelp' },
  query: { label: 'redirects.lock.query', help: 'redirects.lock.queryHelp' },
  conditions: { label: 'redirects.lock.conditions', help: 'redirects.lock.conditionsHelp' },
  outside: { label: 'redirects.lock.outside', help: 'redirects.lock.outsideHelp' },
};

export const OTHER_SOURCE_KEYS: Readonly<Record<OtherRedirectSource, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'astro-config': { label: 'redirects.other.astroConfig', help: 'redirects.other.astroConfigHelp' },
  'redirects-file': { label: 'redirects.other.redirectsFile', help: 'redirects.other.redirectsFileHelp' },
  vercel: { label: 'redirects.other.vercel', help: 'redirects.other.vercelHelp' },
  netlify: { label: 'redirects.other.netlify', help: 'redirects.other.netlifyHelp' },
  htaccess: { label: 'redirects.other.htaccess', help: 'redirects.other.htaccessHelp' },
};

const BLOCK_KEYS: Readonly<Record<RedirectTargetBlock, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'config-missing': { label: 'redirects.block.configMissing', help: 'redirects.block.configMissingHelp' },
  'config-unreadable': { label: 'redirects.block.configUnreadable', help: 'redirects.block.configUnreadableHelp' },
  'config-code': { label: 'redirects.block.configCode', help: 'redirects.block.configCodeHelp' },
  'file-unreadable': { label: 'redirects.block.fileUnreadable', help: 'redirects.block.fileUnreadableHelp' },
  'too-many': { label: 'redirects.block.tooMany', help: 'redirects.block.tooManyHelp' },
};

/** The one line saying where the list is kept, and its tip. */
export function targetText(translate: Translator, target: RedirectsTarget): { readonly line: string; readonly help: string } {
  switch (target.kind) {
    case 'file': {
      const help =
        target.host === 'cloudflare'
          ? 'redirects.made.cloudflareHelp'
          : target.host === 'netlify'
            ? 'redirects.made.netlifyHelp'
            : 'redirects.made.existingHelp';
      return { line: translate('redirects.made.file', { file: target.file }), help: translate(help) };
    }
    case 'config':
      return { line: translate('redirects.made.config', { file: target.file }), help: translate('redirects.made.configHelp') };
    case 'none':
      return { line: translate(BLOCK_KEYS[target.block].label), help: translate(BLOCK_KEYS[target.block].help, { file: target.file ?? '' }) };
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

/** Marks the field a modal window should focus first, as `showModal` reads it: the DOM's own `autofocus` attribute. */
export function markAutofocus(element: unknown): void {
  // React hands a ref callback the element, then nothing once it is gone.
  if (element instanceof HTMLElement) {
    element.setAttribute('autofocus', '');
  }
}
