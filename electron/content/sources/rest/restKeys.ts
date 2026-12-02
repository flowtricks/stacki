// A REST source's key in the project's `.env`, through the Settings → Secrets store (envSecrets.ts): the same
// revision checks, private new file, atomic writes and fixed error words. The value is read here, in main, by its
// variable's name, and leaves only inside a safeFetch request header or query (never a log, an answer or an error).
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { SECRETS_FILE_DEFAULT, type SecretsErrorCode, type SecretsIgnore } from '../../../../shared/properties/secrets';
import { applySecretsChange, listSecrets } from '../../envSecrets';
import { readProjectEnv, type Git } from '../../projectEnv';

/** Why a key was not saved: `.env` is tracked by Git (saving would publish it), or the Secrets store refused. */
export type KeySaveProblem = { readonly kind: 'tracked' } | { readonly kind: 'secrets'; readonly code: SecretsErrorCode };

/** The value a variable holds in the project's env files (Vite's order: a later file wins), or undefined. */
export function readKeyValue(projectRoot: string, env: string): string | undefined {
  assert(path.isAbsolute(projectRoot), 'readKeyValue: a project by its full path');
  const value = readProjectEnv(projectRoot).get(env);
  return value === undefined || value.trim() === '' ? undefined : value.trim();
}

/**
 * Saves `value` as `env` in `.env` (added, or the existing line updated), creating a private `.env` when there is
 * none. Refused when Git tracks `.env`. Answers where `.env` stands with Git afterwards, so the panel can warn.
 */
export async function saveKey(projectRoot: string, env: string, value: string, git: Git): Promise<Result<SecretsIgnore, KeySaveProblem>> {
  assert(value.length > 0, 'saveKey: a key has a value');
  let listed = await listSecrets(projectRoot, SECRETS_FILE_DEFAULT, git);
  if (!listed.ok) {
    return err({ kind: 'secrets', code: listed.error.code });
  }
  if (listed.value.ignore === 'tracked') {
    return err({ kind: 'tracked' });
  }
  if (!listed.value.exists) {
    listed = await applySecretsChange(projectRoot, SECRETS_FILE_DEFAULT, listed.value.revision, { kind: 'create' }, git);
    if (!listed.ok) {
      return err({ kind: 'secrets', code: listed.error.code });
    }
  }
  const existing = listed.value.entries.find((entry) => entry.name === env && !entry.multiline);
  const change = existing === undefined ? { kind: 'add' as const, name: env, value } : { kind: 'update' as const, index: existing.index, name: env, value };
  const saved = await applySecretsChange(projectRoot, SECRETS_FILE_DEFAULT, listed.value.revision, change, git);
  if (!saved.ok) {
    return err({ kind: 'secrets', code: saved.error.code });
  }
  assert(readKeyValue(projectRoot, env) !== undefined, 'saveKey: a saved key reads back');
  return ok(saved.value.ignore);
}

/** Removes `env` from `.env` when it is there; a missing one is already gone. */
export async function deleteKey(projectRoot: string, env: string, git: Git): Promise<Result<void, KeySaveProblem>> {
  const listed = await listSecrets(projectRoot, SECRETS_FILE_DEFAULT, git);
  if (!listed.ok) {
    return err({ kind: 'secrets', code: listed.error.code });
  }
  const entry = listed.value.entries.find((each) => each.name === env);
  if (entry === undefined) {
    return ok(undefined);
  }
  const removed = await applySecretsChange(projectRoot, SECRETS_FILE_DEFAULT, listed.value.revision, { kind: 'remove', index: entry.index }, git);
  return removed.ok ? ok(undefined) : err({ kind: 'secrets', code: removed.error.code });
}
