// `format:info` and `format:text` for the open project (docs/formatting.md): the facts are read, the pure decisions in
// shared/properties/formatting decide which formatter runs and with which style, and formatRunner.ts runs it.

import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err } from '../../../shared/core/result';
import type { FormatInfo, FormatTextReply } from '../../../shared/ipc/formatting';
import { detectFormatter, resolveFormatter, styleOfProject, type FormatterFacts } from '../../../shared/properties/formatting/formatterDetection';
import { FORMATTERS, FORMATTER_IDS, formatterSupports, pluginArgumentsFor } from '../../../shared/properties/formatting/formatterRegistry';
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
    const plugins = Object.entries(entry.pluginExtensions)
      .filter(([, plugin]) => facts.installed[plugin.packageName] !== undefined)
      .map(([extension]) => extension);
    extensions = [...entry.extensions, ...plugins];
  }
  assert(resolved.kind === 'formatter' || extensions.length === 0, 'formatInfoOf: nothing formats without a formatter');
  const installed = FORMATTER_IDS.filter((id) => FORMATTERS[id].runners.some((runner) => facts.installed[runner.packageName] !== undefined));
  return { setting, settingReadable: parsed.ok, detection, resolved, style, extensions, installed };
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
  if (!formatterSupports(entry, file, new Set(Object.keys(facts.installed)))) {
    return err({ code: 'unsupported' });
  }
  const runner = entry.runners.find((candidate) => candidate.packageName === resolved.packageName);
  assert(runner !== undefined, 'formatTextIn: the resolved package is one of the entry runners');
  return runFormatter({ root, runner, arguments: [...runner.stdinArguments(file), ...pluginArgumentsFor(entry, file)], text }, host);
}
