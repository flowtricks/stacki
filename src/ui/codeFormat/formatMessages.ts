// The words for formatting: the button, why Format is disabled (a tooltip) and why a format failed (a toast). Never a
// paragraph in a panel. Pure over a translator, so every surface says the same thing (docs/formatting.md). Studio maps
// this module to its own (studio/src/features/formatting/formatMessages.ts), which says only that formatting runs in
// the Stacki app, so Studio's release carries none of the formatting catalogs it could never show.
import type { FormatError, FormatInfo } from '../../../shared/ipc/formatting';
import { FORMATTERS, type FormatterId } from '../../../shared/properties/formatting/formatterRegistry';
import type { OtherFormatter } from '../../../shared/properties/formatting/formatterDetection';
import { currentDesktopPlatform } from '../../lib/shortcutLabel';
import type { Translator } from '../../lib/i18n/localeContext';
import type { FormatBlocker } from './formatCode';

/** Shift+Option+F on a Mac, Shift+Alt+F elsewhere, as VS Code binds Format Document. */
export function formatShortcutLabel(platform: NodeJS.Platform = currentDesktopPlatform()): string {
  return platform === 'darwin' ? '⇧⌥F' : 'Shift+Alt+F';
}

/** The one-click fix for an `.astro` file Prettier cannot format yet. */
export function astroSupportActionText(translate: Translator): string {
  return translate('formatting.action.addAstroSupport');
}

/** The Format button's word. */
export function formatActionText(translate: Translator): string {
  return translate('formatting.action.format');
}

/** The ready Format button's tooltip: what formats, and its shortcut. */
export function formatReadyText(translate: Translator, info: FormatInfo | undefined): string {
  return translate('ui.shortcutTip', {
    label: translate('formatting.action.formatWith', { formatter: formatterLabelOf(info) }),
    shortcut: formatShortcutLabel(),
  });
}

/** The formatter that runs, or that would run, by its name. */
export function formatterLabelOf(info: FormatInfo | undefined): string {
  if (info === undefined) {
    return '';
  }
  const resolved = info.resolved;
  if (resolved.kind === 'formatter') {
    return FORMATTERS[resolved.id].label;
  }
  return resolved.id === undefined ? '' : FORMATTERS[resolved.id].label;
}

export function otherFormatterLabel(name: OtherFormatter): string {
  // i18n-ignore: tool names, spelled as the tools spell them.
  return name === 'dprint' ? 'dprint' : 'Deno';
}

/** The tooltip of a disabled Format: what stops it, in words. */
export function formatBlockerText(translate: Translator, blocker: FormatBlocker): string {
  switch (blocker.kind) {
    case 'unhosted':
      return translate('formatting.reason.unhosted');
    case 'no-project':
      return translate('formatting.reason.noProject');
    case 'reading':
      return translate('formatting.reason.reading');
    case 'failed':
      return translate('formatting.reason.failedInfo');
    case 'unsupported':
      return blocker.extension === ''
        ? translate('formatting.reason.unsupportedFile', { formatter: formatterLabelOf(blocker.info) })
        : translate('formatting.reason.unsupported', { formatter: formatterLabelOf(blocker.info), extension: blocker.extension });
    case 'not-running':
      return notRunningText(translate, blocker.info);
    case 'astro-support':
      return translate('formatting.reason.astroSupport');
    default: {
      const exhaustive: never = blocker;
      return exhaustive;
    }
  }
}

/** The toast for a format that failed. `formatter` is the name of the one that ran. */
export function formatErrorText(translate: Translator, error: FormatError, formatter: string): string {
  const name = formatter === '' ? translate('formatting.formatterFallback') : formatter;
  switch (error.code) {
    case 'failed':
      return error.detail === undefined
        ? translate('formatting.error.failed', { formatter: name })
        : translate('formatting.error.failedDetail', { formatter: name, detail: error.detail });
    case 'timeout':
      return translate('formatting.error.timeout', { formatter: name });
    case 'output-too-large':
      return translate('formatting.error.outputTooLarge', { formatter: name });
    case 'output-invalid':
      return translate('formatting.error.outputInvalid', { formatter: name });
    case 'busy':
      return translate('formatting.error.busy');
    case 'node-missing':
      return translate('formatting.error.nodeMissing');
    case 'no-project':
      return translate('formatting.reason.noProject');
    case 'unavailable':
      return translate('formatting.reason.unhosted');
    case 'no-formatter':
      return translate('formatting.reason.nothing');
    case 'not-installed':
      return translate('formatting.reason.notInstalled', { formatter: name });
    case 'unsupported':
      return translate('formatting.reason.unsupportedFile', { formatter: name });
    default: {
      const exhaustive: never = error.code;
      return exhaustive;
    }
  }
}

function notRunningText(translate: Translator, info: FormatInfo): string {
  const resolved = info.resolved;
  if (resolved.kind === 'formatter') {
    return '';
  }
  switch (resolved.reason) {
    case 'setting':
      return translate('formatting.reason.setting');
    case 'nothing':
      return translate('formatting.reason.nothing');
    case 'not-installed':
      return translate('formatting.reason.notInstalled', { formatter: labelOrFallback(translate, resolved.id) });
    case 'other':
      return translate('formatting.reason.other', { formatter: resolved.other === undefined ? '' : otherFormatterLabel(resolved.other) });
    default: {
      const exhaustive: never = resolved.reason;
      return exhaustive;
    }
  }
}

function labelOrFallback(translate: Translator, id: FormatterId | undefined): string {
  return id === undefined ? translate('formatting.formatterFallback') : FORMATTERS[id].label;
}
