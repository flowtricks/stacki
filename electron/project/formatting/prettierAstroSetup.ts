// "Add Astro support to Prettier" (docs/formatting.md, "Astro files"): installs `prettier-plugin-astro` as a dev
// dependency with the project's own package manager, through the one safe installer (scripts blocked, everything put
// back on failure), then registers it in the project's Prettier config in that config's own form. A config written as
// code is never rewritten: the lines to add come back for the person to copy.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import { formatDetail, type AstroSupportReply } from '../../../shared/ipc/formatting';
import { ASTRO_PLUGIN, planAstroConfig } from '../../../shared/properties/formatting/prettierAstro';
import { installTarget } from '../packages/packageCommands';
import { runInstall, type CommandRunner } from '../packages/packageInstaller';
import { packageManagerOf } from '../packageManager';
import { readFormatterFacts } from './formatterFacts';
import { formatInfoOf } from './formatService';

export const ASTRO_SETUP_LIMITS = {
  /** A hung install is stopped after this: an outside process, not the person's content. */
  installMsMax: 5 * 60_000,
} as const satisfies Record<string, number>;

/** Installs the plugin when it is missing, then registers it in the config. */
export async function addPrettierAstroSupport(root: string, run: CommandRunner): Promise<AstroSupportReply> {
  assert(path.isAbsolute(root), 'addPrettierAstroSupport: the project root is absolute');
  const info = formatInfoOf(root);
  if (info.resolved.kind !== 'formatter' || info.resolved.id !== 'prettier') {
    return err({ code: 'not-prettier' });
  }
  if (readFormatterFacts(root).installed[ASTRO_PLUGIN] === undefined) {
    const outcome = await runInstall(
      { root, manager: packageManagerOf(root).manager, run, onLog: () => undefined },
      { kind: 'add', targets: [installTarget(ASTRO_PLUGIN, undefined)], section: 'devDependencies', exact: false },
      { scripts: 'blocked', signal: AbortSignal.timeout(ASTRO_SETUP_LIMITS.installMsMax), timeoutMs: ASTRO_SETUP_LIMITS.installMsMax },
    );
    if (outcome.kind !== 'done') {
      return err({ code: 'install-failed', detail: formatDetail(String(outcome.reason)) });
    }
  }
  // Read again after the install: it rewrote package.json, and the plan must start from the bytes on disk now.
  const facts = readFormatterFacts(root);
  const manifestFile = path.join(root, 'package.json');
  const manifestSource = fs.existsSync(manifestFile) ? fs.readFileSync(manifestFile, 'utf8') : undefined;
  const plan = planAstroConfig(facts, manifestSource);
  switch (plan.kind) {
    case 'configured':
      return ok({ kind: 'done', file: undefined });
    case 'write':
      fs.writeFileSync(path.join(root, plan.file), plan.text, 'utf8');
      return ok({ kind: 'done', file: plan.file });
    case 'manual':
      return ok({ kind: 'manual', file: plan.file, snippet: plan.snippet, language: plan.language });
    default: {
      const exhaustive: never = plan;
      return exhaustive;
    }
  }
}
