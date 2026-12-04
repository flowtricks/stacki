// Each of Astro's font providers as astro.config writes it: how Stacki reads the provider's own values back (an Adobe
// Fonts web project, an npm package) and how it writes the provider call and the entry's provider options. One row
// per provider in `PROVIDER_CONFIG`, keyed by the registry's `SettableProvider`
// (shared/properties/fonts/fontProviderRegistry.ts), so a provider without a reader or a writer is a compile error.
// The forms are Astro 7.4's (docs.astro.build/en/reference/font-provider-reference/): `fontProviders.adobe({ id })`,
// `fontProviders.npm()` with `options: { package }`, and `fontProviders.<name>()` for the rest. Anything written as
// code (an ID read from an environment variable, extra arguments) reads as `code`: shown, kept, never rewritten.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { isAdobeProjectId, isPackageName, type SettableProvider } from '../../../shared/properties/fonts/fontProviderRegistry';
import { ADOBE_PROJECTS_MAX, type FontProvider, type OnlineChoice, type ProviderDetail } from '../../../shared/properties/fonts/fontsContract';
import { literalOf, type Literal } from './configAst';
import { quoted, type TextStyle } from './configEdit';

/** A provider call as written: `fontProviders.<name>(argument)`. */
export interface ProviderCall {
  readonly provider: FontProvider;
  /** The call's one argument, when it has one. */
  readonly argument: ts.Expression | undefined;
  /** More arguments than any of Astro's providers takes, or a spread: code Stacki keeps but does not read. */
  readonly unusual: boolean;
}

/** An entry's `options` as written: not written, written as data, or written as code. */
export type EntryOptions = { readonly kind: 'unwritten' } | { readonly kind: 'data'; readonly value: Literal } | { readonly kind: 'code' };

/** What the writer needs: the provider and the value it takes. */
export type ProviderChoice = { readonly provider: 'local' } | OnlineChoice;

interface ProviderConfig {
  /** The provider's own values, read from its call and the entry's `options`. */
  readonly read: (call: ProviderCall, options: EntryOptions) => ProviderDetail;
  /** The call's arguments, between the parentheses; empty for none. */
  readonly argumentsCode: (choice: ProviderChoice, style: TextStyle) => string;
  /** The entry's `options` object for an online provider; undefined when it has none. */
  readonly optionsCode: (choice: ProviderChoice, style: TextStyle) => string | undefined;
}

function isRecord(value: Literal | undefined): value is { readonly [key: string]: Literal } {
  return typeof value === 'object' && !Array.isArray(value);
}

function isList(value: Literal | undefined): value is readonly Literal[] {
  return Array.isArray(value);
}

/** The web project IDs of `fontProviders.adobe({ id })`: one ID or a list of them, written as data. */
function readAdobe(call: ProviderCall): ProviderDetail {
  const value = call.argument === undefined || call.unusual ? undefined : literalOf(call.argument)?.value;
  const id = isRecord(value) ? value['id'] : undefined;
  const ids = typeof id === 'string' ? [id] : isList(id) ? id.slice(0, ADOBE_PROJECTS_MAX + 1) : [];
  const projects = ids.flatMap((each) => (typeof each === 'string' && isAdobeProjectId(each) ? [each] : []));
  if (projects.length === 0 || projects.length !== ids.length || projects.length > ADOBE_PROJECTS_MAX) {
    return { kind: 'code' };
  }
  return { kind: 'adobe', projects };
}

/** The entry's `options.package` for the npm provider; undefined when Astro finds the package by the family's name. */
function readNpm(call: ProviderCall, options: EntryOptions): ProviderDetail {
  if (call.unusual || options.kind === 'code') {
    return { kind: 'code' };
  }
  const name = options.kind === 'data' && isRecord(options.value) ? options.value['package'] : undefined;
  if (name === undefined) {
    return { kind: 'npm', package: undefined };
  }
  return typeof name === 'string' && isPackageName(name) ? { kind: 'npm', package: name } : { kind: 'code' };
}

/** A provider that takes no arguments; any written are kept as they are, and the entry is still the provider's. */
function readPlain(call: ProviderCall): ProviderDetail {
  return call.argument === undefined ? { kind: 'none' } : { kind: 'code' };
}

const none = (): string => '';
const noOptions = (): undefined => undefined;

const PLAIN: ProviderConfig = { read: readPlain, argumentsCode: none, optionsCode: noOptions };

export const PROVIDER_CONFIG: Readonly<Record<SettableProvider, ProviderConfig>> = {
  google: PLAIN,
  fontsource: PLAIN,
  bunny: PLAIN,
  fontshare: PLAIN,
  googleicons: PLAIN,
  // A local entry's files are its `options.variants`, written by fontEntryCode with the files it sets up.
  local: PLAIN,
  adobe: {
    read: readAdobe,
    argumentsCode: (choice, style) => {
      assert(choice.provider === 'adobe', 'The Adobe writer writes an Adobe choice');
      assert(isAdobeProjectId(choice.project), 'An Adobe project ID was checked');
      return `{ id: ${quoted(choice.project, style)} }`;
    },
    optionsCode: noOptions,
  },
  npm: {
    read: readNpm,
    argumentsCode: none,
    optionsCode: (choice, style) => {
      assert(choice.provider === 'npm', 'The npm writer writes an npm choice');
      assert(isPackageName(choice.package), 'A package name was checked');
      return `{ package: ${quoted(choice.package, style)} }`;
    },
  },
};

export function detailOf(call: ProviderCall, options: EntryOptions): ProviderDetail {
  if (call.provider === 'other') {
    return { kind: 'code' };
  }
  return PROVIDER_CONFIG[call.provider].read(call, options);
}

/** `fontProviders.adobe({ id: 'abc1234' })`, under the name the config imports. */
export function providerCallCode(choice: ProviderChoice, providers: string, style: TextStyle): string {
  assert(/^[A-Za-z_$][\w$]*$/.test(providers), 'The providers import is a plain name');
  return `${providers}.${choice.provider}(${PROVIDER_CONFIG[choice.provider].argumentsCode(choice, style)})`;
}

export function providerOptionsCode(choice: ProviderChoice, style: TextStyle): string | undefined {
  return PROVIDER_CONFIG[choice.provider].optionsCode(choice, style);
}

/** Whether a read-back detail is the one written: the same Adobe project, the same package. */
export function sameDetail(detail: ProviderDetail, choice: ProviderChoice): boolean {
  switch (choice.provider) {
    case 'adobe':
      return detail.kind === 'adobe' && detail.projects.length === 1 && detail.projects[0] === choice.project;
    case 'npm':
      return detail.kind === 'npm' && detail.package === choice.package;
    case 'local':
    case 'google':
    case 'fontsource':
    case 'bunny':
    case 'fontshare':
    case 'googleicons':
      return detail.kind === 'none';
    default: {
      const exhaustive: never = choice;
      return exhaustive;
    }
  }
}
