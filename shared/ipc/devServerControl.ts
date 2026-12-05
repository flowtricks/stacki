// The preview's dev server, restarted when the project changes in a way a running server never loads
// (docs/preview-restart.md), and restarted by the person from the menu or the server status dot.
//
// `dev:projectChange` (main to renderer) says what changed: files that need a restart (`trigger`), Stacki's own
// package install starting or ending (`install`), or the packages folder moving under an install Stacki did not
// start (`activity`). The renderer's scheduler (src/features/preview/server/restartScheduler.ts) decides when.
//
// `dev:restartServer` (renderer to main) asks for the restart. `auto` carries when the change was seen, so main can
// answer `current` when the server already started after it (another restart got there first); `asked` always restarts,
// unless the project's Astro config does not load: then the running server is kept, and the reply says why
// (`config-invalid`, with Astro's own message), so the canvas keeps the last page that worked.
import { count, pathText, record } from '../core/boundary';
import { assert } from '../core/assert';
import { err, ok, type Result } from '../core/result';

/** What a running dev server never picks up by itself, measured on Astro 7 (docs/preview-restart.md). */
export const DEV_RESTART_TRIGGERS = ['astro-config', 'typescript-config', 'dependencies'] as const;
export type DevRestartTrigger = (typeof DEV_RESTART_TRIGGERS)[number];

export const DEV_INSTALL_STATES = ['begun', 'ended'] as const;
export type DevInstallState = (typeof DEV_INSTALL_STATES)[number];

export type DevProjectChange =
  | { readonly kind: 'trigger'; readonly triggers: readonly DevRestartTrigger[]; readonly atMs: number }
  | { readonly kind: 'install'; readonly state: DevInstallState }
  | { readonly kind: 'activity' };

export type DevRestartRequest =
  { readonly projectPath: string; readonly reason: 'auto'; readonly changedAtMs: number } | { readonly projectPath: string; readonly reason: 'asked' };

/** `restarted`: the server answers again at `url`. `current`: it started after the change, so nothing was done. */
export type DevRestartDone = { readonly kind: 'restarted'; readonly url: string } | { readonly kind: 'current' };

export const DEV_RESTART_REFUSALS = ['no-server', 'external', 'busy', 'failed'] as const;
export type DevRestartRefusal = (typeof DEV_RESTART_REFUSALS)[number];

/** Why a restart did not happen: one of the refusals, or a config that does not load (the server is kept running). */
export type DevRestartFailure = { readonly kind: DevRestartRefusal } | { readonly kind: 'config-invalid'; readonly message: string };

export type DevRestartReply = Result<DevRestartDone, DevRestartFailure>;

/** An address longer than this is not a dev server's. */
const DEV_URL_CHARS_MAX = 256;
/** The most of a config error the reply carries: main keeps its end (configCheck.ts), where Astro names the file and line. */
export const DEV_CONFIG_ERROR_CHARS_MAX = 2_000;

export function parseDevProjectChange(input: unknown): DevProjectChange {
  const fields = record(input);
  const kind = fields['kind'];
  if (kind === 'activity') {
    return { kind };
  }
  if (kind === 'install') {
    const state = DEV_INSTALL_STATES.find((known) => known === fields['state']);
    if (state === undefined) {
      throw new Error('DevProjectChange.state: expected begun or ended');
    }
    return { kind, state };
  }
  if (kind !== 'trigger') {
    throw new Error('DevProjectChange.kind: expected trigger, install or activity');
  }
  return { kind, triggers: parseTriggers(fields['triggers']), atMs: parseTimeMs(fields['atMs'], 'DevProjectChange.atMs') };
}

function parseTriggers(input: unknown): readonly DevRestartTrigger[] {
  if (!Array.isArray(input)) {
    throw new Error('DevProjectChange.triggers: expected a list');
  }
  if (input.length === 0) {
    throw new Error('DevProjectChange.triggers: expected at least one');
  }
  if (input.length > DEV_RESTART_TRIGGERS.length) {
    throw new Error('DevProjectChange.triggers: exceeds limit');
  }
  const triggers: DevRestartTrigger[] = [];
  for (const item of input) {
    const trigger = DEV_RESTART_TRIGGERS.find((known) => known === item);
    if (trigger === undefined) {
      throw new Error('DevProjectChange.triggers: unknown trigger');
    }
    if (triggers.includes(trigger)) {
      throw new Error('DevProjectChange.triggers: repeated trigger');
    }
    triggers.push(trigger);
  }
  assert(triggers.length <= DEV_RESTART_TRIGGERS.length, 'Each trigger is named at most once');
  return triggers;
}

// A wall-clock time in milliseconds: a positive safe integer.
function parseTimeMs(input: unknown, name: string): number {
  const value = count(input);
  if (value === 0) {
    throw new Error(`${name}: expected a time after the epoch`);
  }
  return value;
}

export function parseDevRestartRequest(input: unknown): DevRestartRequest {
  const fields = record(input);
  const projectPath = pathText(fields['projectPath']);
  if (projectPath.length === 0) {
    throw new Error('DevRestartRequest.projectPath: expected a folder');
  }
  const reason = fields['reason'];
  if (reason === 'asked') {
    return { projectPath, reason };
  }
  if (reason !== 'auto') {
    throw new Error('DevRestartRequest.reason: expected auto or asked');
  }
  return { projectPath, reason, changedAtMs: parseTimeMs(fields['changedAtMs'], 'DevRestartRequest.changedAtMs') };
}

export function parseDevRestartReply(input: unknown): DevRestartReply {
  const fields = record(input);
  if (fields['ok'] === false) {
    return err(parseDevRestartFailure(fields['error']));
  }
  if (fields['ok'] !== true) {
    throw new Error('DevRestartReply.ok: expected a boolean');
  }
  const value = record(fields['value']);
  if (value['kind'] === 'current') {
    return ok({ kind: 'current' });
  }
  if (value['kind'] !== 'restarted') {
    throw new Error('DevRestartReply.kind: expected restarted or current');
  }
  return ok({ kind: 'restarted', url: parseDevUrl(value['url']) });
}

function parseDevRestartFailure(input: unknown): DevRestartFailure {
  const fields = record(input);
  const kind = fields['kind'];
  if (kind === 'config-invalid') {
    const message = fields['message'];
    if (typeof message !== 'string') {
      throw new Error('DevRestartReply.error.message: expected text');
    }
    if (message.length > DEV_CONFIG_ERROR_CHARS_MAX) {
      throw new Error('DevRestartReply.error.message: exceeds limit');
    }
    return { kind, message };
  }
  const refusal = DEV_RESTART_REFUSALS.find((known) => known === kind);
  if (refusal === undefined) {
    throw new Error('DevRestartReply.error.kind: unknown refusal');
  }
  return { kind: refusal };
}

function parseDevUrl(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('DevRestartReply.url: expected text');
  }
  if (input.length > DEV_URL_CHARS_MAX) {
    throw new Error('DevRestartReply.url: exceeds limit');
  }
  if (!URL.canParse(input) || new URL(input).protocol !== 'http:') {
    throw new Error('DevRestartReply.url: expected an http address');
  }
  return input;
}
