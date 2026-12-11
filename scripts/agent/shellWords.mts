// Reading a shell command line as commands and words, for the verdicts that look
// at what a command runs (core.mts, copyGuard.mts). Not a shell parser: enough
// to find the command word and its arguments.

import { assert } from '../policy/assert.mts';

const SEGMENTS_MAX = 1_000;
const TOKENS_MAX = 20_000;

// Splits a shell command line at the operators that start a new command:
// `;`, `&&`, `||`, `|`, `&`, newlines, and subshell parentheses. Quotes are
// honored so `git commit -m "a; b"` stays one command.
export function commandSegments(command: string): readonly string[] {
  const segments: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < command.length; index += 1) {
    const character = command.charAt(index);
    if (quote !== undefined) {
      current += character;
      if (character === quote) {
        quote = undefined;
      } else if (character === '\\' && quote === '"') {
        index += 1;
        current += command.charAt(index);
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (';&|\n()`'.includes(character)) {
      segments.push(current);
      current = '';
      assert(segments.length <= SEGMENTS_MAX, 'commandSegments: segment limit exceeded');
      continue;
    }
    current += character;
  }
  segments.push(current);
  return segments.map((segment) => segment.trim()).filter((segment) => segment.length > 0);
}

// Words of one simple command, with quotes removed: `-m "a b"` → `-m`, `a b`.
export function tokenize(segment: string): readonly string[] {
  const tokens: string[] = [];
  let current = '';
  let started = false;
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < segment.length; index += 1) {
    const character = segment.charAt(index);
    if (quote !== undefined) {
      if (character === quote) {
        quote = undefined;
      } else {
        current += character;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      started = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (started) {
        tokens.push(current);
        assert(tokens.length <= TOKENS_MAX, 'tokenize: token limit exceeded');
      }
      current = '';
      started = false;
      continue;
    }
    current += character;
    started = true;
  }
  if (started) {
    tokens.push(current);
  }
  return tokens;
}
