// Writes a new project's formatter (docs/formatting.md, "Creating a project"), before the install so the lockfile and
// the first commit hold the chosen formatter and nothing of one the template shipped. The plan is pure
// (shared/properties/formatting/formatterScaffold.ts): it swaps out a template's own formatter when another is chosen,
// or removes it for "No formatter", and leaves it as it is when it is the one chosen. This reads the template's files and
// writes what the plan says.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { CreateFormatter } from '../../../shared/properties/formatting/formatterRegistry';
import { planFormatterScaffold, scaffoldFileNames, VSCODE_EXTENSIONS, VSCODE_SETTINGS } from '../../../shared/properties/formatting/formatterScaffold';

export type ScaffoldOutcome = { readonly written: readonly string[]; readonly removed: readonly string[] } | { readonly skipped: string };

export function writeFormatterScaffold(directory: string, formatter: CreateFormatter): ScaffoldOutcome {
  assert(path.isAbsolute(directory), 'writeFormatterScaffold: the project folder is absolute');
  const manifestFile = path.join(directory, 'package.json');
  if (!fs.existsSync(manifestFile)) {
    return { skipped: 'package.json is missing, so the formatter was left as it is.' };
  }
  const plan = planFormatterScaffold(formatter, {
    manifestSource: fs.readFileSync(manifestFile, 'utf8'),
    rootNames: scaffoldFileNames().filter((name) => fs.existsSync(path.join(directory, name))),
    vscodeSettings: textOf(path.join(directory, VSCODE_SETTINGS)),
    vscodeExtensions: textOf(path.join(directory, VSCODE_EXTENSIONS)),
  });
  if (!plan.ok) {
    return { skipped: 'package.json is not a JSON object Stacki can edit, so the formatter was left as it is.' };
  }
  const written: string[] = [];
  if (plan.value.manifest !== undefined) {
    fs.writeFileSync(manifestFile, plan.value.manifest, 'utf8');
    written.push('package.json');
  }
  for (const name of plan.value.deletes) {
    // Only the root's own config and ignore files the plan saw there: a folder of that name is not one of them.
    const file = path.join(directory, name);
    if (fs.statSync(file).isFile()) {
      fs.rmSync(file);
    }
  }
  for (const write of plan.value.writes) {
    fs.writeFileSync(path.join(directory, write.name), write.text, 'utf8');
    written.push(write.name);
  }
  return { written, removed: plan.value.deletes };
}

function textOf(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
