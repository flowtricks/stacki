// `format:info` and `format:text` for the open project (docs/formatting.md): the facts are read, the pure decisions in
// shared/properties/formatting decide which formatter runs and with which style, and formatRunner.ts runs it.

import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err } from '../../../shared/core/result';
import type { FormatInfo, FormatTextReply } from '../../../shared/ipc/formatting';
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
