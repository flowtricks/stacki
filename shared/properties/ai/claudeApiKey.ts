// An Anthropic API key, as the AI panel's opt-in to pay-per-use billing accepts it (docs/contracts.md, "Claude billing").
//
// The panel runs Claude on a subscription unless the person chose an API key in the app, on purpose, and said they
// understand it is billed per token. Everything that crosses into the main process as a key is parsed here first, so
// nothing later holds a string that merely claims to be one.
//
// What is accepted: `sk-ant-` followed by letters, digits, `-` and `_`, within the bounds below. Two kinds of
// Anthropic secret share that prefix and are refused on purpose: a subscription token (`sk-ant-oat`), which is not
// billed per use and belongs in `claude setup-token`, and an admin key (`sk-ant-admin`), which cannot send messages.
// Refusing them here turns a likely paste mistake into a clear message instead of a confusing sign-in failure later.
//
// The key itself is never part of a message, a log line or an error: a refusal names the rule that failed, not the value.
import { assert } from '../../core/assert';
import type { Brand } from '../../core/brand';
import { err, ok, type Result } from '../../core/result';

export const CLAUDE_API_KEY_LIMITS = {
  /** Shorter than the prefix plus a real key's first characters: nothing real is this short. */
  charsMin: 24,
  /** Real keys are about 110 characters; the bound leaves room for a longer future format without accepting a pasted page. */
  charsMax: 256,
} as const satisfies Record<string, number>;

export const CLAUDE_API_KEY_PREFIX = 'sk-ant-';

/** Prefixes that share `sk-ant-` but are not API keys that bill messages (see the file header). */
const REFUSED_PREFIXES: readonly string[] = ['sk-ant-oat', 'sk-ant-admin'];

const KEY_SHAPE = /^sk-ant-[A-Za-z0-9_-]+$/;

/** A key that passed `parseClaudeApiKey`. Built nowhere else. */
export type ClaudeApiKey = Brand<string, 'ClaudeApiKey'>;

/** Why a pasted value is not a key: nothing was pasted, it is too short or too long to be one, or it is not shaped like one. */
export const CLAUDE_API_KEY_REFUSALS = ['empty', 'length', 'shape'] as const;
export type ClaudeApiKeyRefusal = (typeof CLAUDE_API_KEY_REFUSALS)[number];

/** Reads a pasted key. Whitespace around it (a newline from a copy) is dropped; whitespace inside it is not a key. */
export function parseClaudeApiKey(input: unknown): Result<ClaudeApiKey, ClaudeApiKeyRefusal> {
  if (typeof input !== 'string') {
    return err('shape');
  }
  // Bounded before it is trimmed or tested: a pasted page must not reach the pattern at all.
  if (input.length > CLAUDE_API_KEY_LIMITS.charsMax + 64) {
    return err('length');
  }
  const trimmed = input.trim();
  if (trimmed === '') {
    return err('empty');
  }
  if (trimmed.length < CLAUDE_API_KEY_LIMITS.charsMin || trimmed.length > CLAUDE_API_KEY_LIMITS.charsMax) {
    return err('length');
  }
  if (!KEY_SHAPE.test(trimmed)) {
    return err('shape');
  }
  if (REFUSED_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
    return err('shape');
  }
  assert(trimmed.startsWith(CLAUDE_API_KEY_PREFIX), 'parseClaudeApiKey: an accepted key has the prefix');
  assert(trimmed.length <= CLAUDE_API_KEY_LIMITS.charsMax, 'parseClaudeApiKey: an accepted key is within its bound');
  // The pattern, the prefix and the bounds were all checked just above: this is the one place the brand is made.
  return ok(trimmed as ClaudeApiKey);
}

/**
 * The text of `value` with anything shaped like an Anthropic key left out. For output of other processes that may
 * quote a key back (an error, a log line): the key itself need not be known, so nothing has to hold it for this.
 */
export function withoutClaudeApiKeys(value: string): string {
  return value.replace(/sk-ant-[A-Za-z0-9_-]{6,}/g, '[key]');
}
