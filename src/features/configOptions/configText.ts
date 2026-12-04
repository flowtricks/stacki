// The words for what the Config host reports and for each option: labels, tips, choices, values as code, errors
// and the reasons a row only shows. Records over every code, so a new one is a compile error here until it has
// words. An option without curated words is named by its key, with its schema type in the tip.
import type { ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigErrorCode } from '../../../shared/properties/configOptions/configOptionsContract';
import { BOOLEAN_CHOICE_LABELS, type ReadOnlyReason } from '../../../shared/properties/configOptions/curatedOption';
import { typeShape, type ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

export const CONFIG_ERROR_KEYS: Readonly<Record<ConfigErrorCode, MessageKey>> = {
  changed: 'config.error.changed',
  invalid: 'config.error.invalid',
  blocked: 'config.error.blocked',
  'needs-permission': 'config.error.needsPermission',
  'unusual-config': 'config.error.unusualConfig',
  'set-in-code': 'config.error.setInCode',
  unreadable: 'config.error.unreadable',
  'not-found': 'config.error.notFound',
  'too-large': 'config.error.tooLarge',
  'undo-gone': 'config.error.undoGone',
  filesystem: 'config.error.filesystem',
  'read-only': 'config.error.readOnly',
  'newer-astro': 'config.error.newerAstro',
};

/** Why a row only shows its option; undefined for a row of its own, which changes it with its own review. */
export const READ_ONLY_KEYS: Readonly<Record<ReadOnlyReason, MessageKey | undefined>> = {
  ownRow: undefined,
  packages: 'config.readOnly.packages',
  redirects: 'config.readOnly.redirects',
  project: 'config.readOnly.project',
  secrets: 'config.readOnly.secrets',
};

/** The option's name: its curated label, or its key as written in astro.config. */
export function optionLabel(translate: Translator, option: ConfigOption): string {
  return option.curated === undefined ? option.id : translate(option.curated.label);
}

/** The option's one explanation (the label's tip). */
export function optionHelp(translate: Translator, option: ConfigOption): string {
  if (option.curated === undefined) {
    return translate('config.rawHelp', { key: option.id, type: typeShape(option.type) });
  }
  const help = translate(option.curated.help);
  const reason = option.readOnly === undefined ? undefined : READ_ONLY_KEYS[option.readOnly];
  return reason === undefined ? help : `${help} ${translate(reason)}`;
}

/** A value as code, in the config's usual quoting: `'safari15.4'`, `['en', 'fr']`, `{ prefetchAll: true }`. */
export function literalText(value: ConfigLiteral, depth = 0): string {
  if (depth > CONFIG_OPTIONS_LIMITS.depthMax) {
    return '…';
  }
  if (typeof value === 'string') {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item: ConfigLiteral) => literalText(item, depth + 1)).join(', ')}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    return '{}';
  }
  return `{ ${entries.map(([key, item]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : literalText(key, depth + 1)}: ${literalText(item, depth + 1)}`).join(', ')} }`;
}

/** A choice in words: its curated label, On and Off for `true` and `false`, or the value as written. */
export function choiceText(translate: Translator, option: ConfigOption, { choice }: { readonly choice: string | boolean }): string {
  const key = option.curated?.choiceLabels?.[String(choice)] ?? (typeof choice === 'boolean' ? BOOLEAN_CHOICE_LABELS[String(choice)] : undefined);
  return key === undefined ? String(choice) : translate(key);
}

/**
 * What an empty field shows, in the placeholder colour: Astro's default when it has one, else an example of the
 * option's form (`en`), else "Not set". Never "Astro decides", which reads like a value in an empty field.
 */
export function placeholderText(translate: Translator, option: ConfigOption): string {
  const example = option.curated?.example;
  if (example !== undefined) {
    return translate('config.example', { value: example });
  }
  if (option.fallback === undefined && option.curated?.fallbackWords === undefined) {
    return translate('config.notSet');
  }
  return fallbackText(translate, option);
}

/** Astro's default for the option in words, for the placeholder and the dropdown's first row. */
export function fallbackText(translate: Translator, option: ConfigOption): string {
  const words = option.curated?.fallbackWords;
  if (words !== undefined) {
    return translate(words);
  }
  const fallback = option.fallback;
  if (fallback === undefined) {
    return translate('config.defaultUnknown');
  }
  if (typeof fallback === 'string' || typeof fallback === 'boolean') {
    if (option.type.kind === 'choice' || option.type.kind === 'boolean') {
      return choiceText(translate, option, { choice: fallback });
    }
  }
  if (Array.isArray(fallback) && fallback.length === 0) {
    return translate('config.notSet');
  }
  return typeof fallback === 'string' ? fallback : literalText(fallback);
}
