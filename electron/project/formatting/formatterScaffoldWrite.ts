// Writes a new project's formatter (docs/formatting.md, "Creating a project"), before the install so the lockfile and
// the first commit include it. The plan is pure (shared/properties/formatting/formatterScaffold.ts); this reads the
// project root and writes what the plan says, and nothing for "No formatter".

import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { CreateFormatter } from '../../../shared/properties/formatting/formatterRegistry';
import { planFormatterScaffold } from '../../../shared/properties/formatting/formatterScaffold';
import { factFileNames } from '../../../shared/properties/formatting/formatterDetection';

export type ScaffoldOutcome = { readonly written: readonly string[] } | { readonly skipped: string };

export function writeFormatterScaffold(directory: string, formatter: CreateFormatter): ScaffoldOutcome {
  assert(path.isAbsolute(directory), 'writeFormatterScaffold: the project folder is absolute');
  if (formatter === 'none') {
    return { written: [] };
  }
  const manifestFile = path.join(directory, 'package.json');
  if (!fs.existsSync(manifestFile)) {
    return { skipped: 'package.json is missing, so no formatter was added.' };
  }
  const manifestSource = fs.readFileSync(manifestFile, 'utf8');
  const rootNames = factFileNames().filter((name) => fs.existsSync(path.join(directory, name)));
  const plan = planFormatterScaffold(formatter, manifestSource, rootNames);
  if (!plan.ok) {
    return { skipped: 'package.json is not a JSON object Stacki can add to, so no formatter was added.' };
  }
  const written: string[] = [];
  if (plan.value.manifest !== undefined) {
    fs.writeFileSync(manifestFile, plan.value.manifest, 'utf8');
    written.push('package.json');
  }
  const configFile = plan.value.configFile;
  if (configFile !== undefined) {
    // `wx`: the plan saw no such file; a file that appeared since is kept, never written over.
    fs.writeFileSync(path.join(directory, configFile.name), configFile.text, { encoding: 'utf8', flag: 'wx' });
    written.push(configFile.name);
  }
  return { written };
}
