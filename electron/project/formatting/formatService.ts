// The open project's formatting (docs/formatting.md): `format:info`, and where `code:format` sends a file. The facts are
// read, the pure decisions in shared/properties/formatting decide which formatter runs and with which style; Prettier
// runs in the utility process (electron/lib/codeFormat/projectPrettier.ts), Biome and Vite+ through formatRunner.ts.

import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err } from '../../../shared/core/result';
import { FORMAT_LIMITS, type FormatErrorCode, type FormatInfo, type FormatTextReply } from '../../../shared/ipc/formatting';
import type { CodeFormatReply } from '../../../shared/ipc/codeIntel';
import type { OtherFormatter } from '../../../shared/properties/formatting/formattingTypes';
import { detectFormatter, resolveFormatter, styleOfProject, type FormatterFacts } from '../../../shared/properties/formatting/formatterDetection';
import { FORMATTERS, FORMATTER_IDS, extensionOf } from '../../../shared/properties/formatting/formatterRegistry';
import { ASTRO_PLUGIN, prettierAstroState } from '../../../shared/properties/formatting/prettierAstro';
import { FORMATTING_SETTING_DEFAULT, parseFormattingSource } from '../../../shared/properties/formatting/formattingSetting';
import { readFormatterFacts, readFormattingSource } from './formatterFacts';
import { runFormatter, type FormatProcessHost } from './formatRunner';

/** The project's formatting as the editors and Settings see it. */
export function formatInfoOf(root: string, facts: FormatterFacts = readFormatterFacts(root)): FormatInfo {
  const parsed = parseFormattingSource(readFormattingSource(root));
  const setting = parsed.ok ? parsed.value : FORMATTING_SETTING_DEFAULT;
  const detection = detectFormatter(facts);
  const resolved = resolveFormatter(setting.formatter, detection, facts.installed);
  const style = styleOfProject(facts, resolved);
  let extensions: readonly string[] = [];
  if (resolved.kind === 'formatter') {
    const entry = FORMATTERS[resolved.id];
    // A plugin's file type counts only once the plugin is installed AND in the project's config: Prettier loads it from
    // there, so an unregistered plugin formats nothing (Astro: prettierAstro.ts).
    const plugins = Object.entries(entry.pluginExtensions)
      .filter(([, plugin]) => facts.installed[plugin.packageName] !== undefined)
      .filter(([, plugin]) => plugin.packageName !== ASTRO_PLUGIN || prettierAstroState(facts) === 'ready')
      .map(([extension]) => extension);
    extensions = [...entry.extensions, ...plugins];
  }
  const prettierAstro = resolved.kind === 'formatter' && resolved.id === 'prettier' ? prettierAstroState(facts) : undefined;
  assert(resolved.kind === 'formatter' || extensions.length === 0, 'formatInfoOf: nothing formats without a formatter');
  const installed = FORMATTER_IDS.filter((id) => FORMATTERS[id].runners.some((runner) => facts.installed[runner.packageName] !== undefined));
  return { setting, settingReadable: parsed.ok, detection, resolved, style, extensions, installed, ...(prettierAstro === undefined ? {} : { prettierAstro }) };
}

/** Formats `text` as the project file at `file` (project-relative, `/`-separated) with the project's formatter. */
export async function formatTextIn(root: string, file: string, text: string, host?: FormatProcessHost): Promise<FormatTextReply> {
  assert(path.isAbsolute(root), 'formatTextIn: the project root is absolute');
  assert(!file.startsWith('/'), 'formatTextIn: the file is project-relative');
  const facts = readFormatterFacts(root);
  const info = formatInfoOf(root, facts);
  const resolved = info.resolved;
  if (resolved.kind === 'none') {
    return err({ code: resolved.reason === 'not-installed' ? 'not-installed' : 'no-formatter' });
  }
  const entry = FORMATTERS[resolved.id];
  if (!info.extensions.includes(extensionOf(file))) {
    return err({ code: 'unsupported' });
  }
  const runner = entry.runners.find((candidate) => candidate.packageName === resolved.packageName);
  assert(runner !== undefined, 'formatTextIn: the resolved package is one of the entry runners');
  return runFormatter({ root, runner, arguments: runner.stdinArguments(file), text }, host);
}

/** Where `code:format` sends a file: the project's Prettier in the utility process, a command-line formatter, or an answer now. */
export type FormatRoute = { readonly kind: 'prettier' } | { readonly kind: 'cli' } | { readonly kind: 'reply'; readonly reply: CodeFormatReply };

/** The route for `file` (project-relative) in the project at `root`, from its formatter choice and what it has installed. */
export function routeCodeFormat(root: string, file: string): FormatRoute {
  assert(path.isAbsolute(root), 'routeCodeFormat: the project root is absolute');
  assert(!file.startsWith('/'), 'routeCodeFormat: the file is project-relative');
  const info = formatInfoOf(root);
  const resolved = info.resolved;
  if (resolved.kind === 'none') {
    switch (resolved.reason) {
      case 'setting':
        return { kind: 'reply', reply: { kind: 'off' } };
      case 'other':
        return { kind: 'reply', reply: { kind: 'other-formatter', formatter: resolved.other === undefined ? '' : otherFormatterName(resolved.other) } };
      case 'not-installed':
        return { kind: 'reply', reply: { kind: 'not-installed', formatter: resolved.id === undefined ? '' : FORMATTERS[resolved.id].label } };
      case 'nothing':
        return { kind: 'reply', reply: { kind: 'no-prettier' } };
      default: {
        const exhaustive: never = resolved.reason;
        return exhaustive;
      }
    }
  }
  if (resolved.id !== 'prettier') {
    return { kind: 'cli' };
  }
  // Prettier reads .astro only through its plugin, registered in the project's config (prettierAstro.ts).
  const needsPlugin = extensionOf(file) === '.astro' && info.prettierAstro !== 'ready';
  return needsPlugin ? { kind: 'reply', reply: { kind: 'needs-astro-plugin' } } : { kind: 'prettier' };
}

/** A command-line formatter's answer (Biome, Vite+) as `code:format` says it. */
export function codeFormatReplyOf(reply: FormatTextReply, input: string): CodeFormatReply {
  if (reply.ok) {
    return reply.value.text === input ? { kind: 'unchanged' } : { kind: 'formatted', text: reply.value.text };
  }
  const code = reply.error.code;
  if (code === 'unsupported') {
    return { kind: 'unsupported' };
  }
  if (code === 'no-formatter') {
    return { kind: 'no-prettier' };
  }
  return { kind: 'failed', message: reply.error.detail ?? CLI_FAILURES[code] };
}

// The command's failure in the words main's other formatting failures use (projectPrettier.ts): the toast quotes them.
const CLI_FAILURES: Readonly<Record<FormatErrorCode, string>> = {
  'no-project': 'This project is not the one open.',
  'no-formatter': 'This project has no formatter.',
  'not-installed': 'The formatter is not installed in this project.',
  unsupported: 'The formatter does not format this kind of file.',
  timeout: `The formatter took longer than ${Math.round(FORMAT_LIMITS.timeoutMs / 1000)} seconds and was stopped.`,
  'output-too-large': 'The formatter answered with more text than Stacki accepts.',
  'output-invalid': 'The formatter answered with something that is not code.',
  failed: 'The formatter could not format this file.',
  busy: 'Another format is still running.',
  'node-missing': 'Node.js was not found, so the formatter could not run.',
  unavailable: 'Formatting runs in the Stacki app.',
};

function otherFormatterName(name: OtherFormatter): string {
  // i18n-ignore: tool names, spelled as the tools spell them.
  return name === 'dprint' ? 'dprint' : 'Deno';
}
