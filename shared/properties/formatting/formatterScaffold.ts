// What a new project created with a formatter gets (docs/formatting.md, "Creating a project"): the registry entry's
// devDependencies added to package.json, never changing a dependency already listed, and its config file only when the
// project has no configuration for that formatter yet. Pure: electron/project/formatting/formatterScaffoldWrite.ts
// reads and writes the files.

import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { toRecord } from '../../core/record';
import { FORMATTERS, type CreateFormatter, type FormatterId } from './formatterRegistry';

export interface ScaffoldPlan {
  /** package.json's new text, or undefined when nothing in it changes. */
  readonly manifest: string | undefined;
  /** The config file to write, or undefined when the project already configures the formatter. */
  readonly configFile: { readonly name: string; readonly text: string } | undefined;
}

export const NOTHING_TO_SCAFFOLD: ScaffoldPlan = { manifest: undefined, configFile: undefined };

/**
 * The plan for `formatter` in a project whose package.json is `manifestSource` and whose root holds `rootNames`.
 * `none` plans nothing. A package.json that is not a JSON object is refused rather than rewritten.
 */
export function planFormatterScaffold(
  formatter: CreateFormatter,
  manifestSource: string,
  rootNames: readonly string[],
): Result<ScaffoldPlan, 'manifest-unreadable'> {
  if (formatter === 'none') {
    return ok(NOTHING_TO_SCAFFOLD);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestSource) as unknown;
  } catch {
    return err('manifest-unreadable');
  }
  const manifest = toRecord(parsed);
  if (manifest === undefined) {
    return err('manifest-unreadable');
  }
  const entry = FORMATTERS[formatter];
  const listed = { ...toRecord(manifest['dependencies']), ...toRecord(manifest['devDependencies']) };
  const missing = Object.entries(entry.scaffold.devDependencies).filter(([name]) => !Object.hasOwn(listed, name));
  let nextManifest: string | undefined;
  if (missing.length > 0) {
    const devDependencies = { ...toRecord(manifest['devDependencies']), ...Object.fromEntries(missing) };
    nextManifest = `${JSON.stringify({ ...manifest, devDependencies }, undefined, indentOf(manifestSource))}${manifestSource.endsWith('\n') ? '\n' : ''}`;
  }
  const configured = configuredAlready(formatter, manifest, rootNames);
  const configFile = configured ? undefined : entry.scaffold.configFile;
  assert(nextManifest === undefined || nextManifest.length > manifestSource.length - 1, 'planFormatterScaffold: dependencies are only added');
  assert(configFile === undefined || !rootNames.includes(configFile.name), 'planFormatterScaffold: an existing file is never written over');
  return ok({ manifest: nextManifest, configFile });
}

function configuredAlready(formatter: FormatterId, manifest: Readonly<Record<string, unknown>>, rootNames: readonly string[]): boolean {
  const entry = FORMATTERS[formatter];
  if (entry.configFiles.some((name) => rootNames.includes(name))) {
    return true;
  }
  return entry.packageJsonKey !== undefined && manifest[entry.packageJsonKey] !== undefined;
}

// The indentation package.json already uses (two spaces when it has none), so the file keeps its own style.
function indentOf(source: string): string | number {
  const line = /\n([ \t]+)"/.exec(source);
  return line?.[1] ?? 2;
}
