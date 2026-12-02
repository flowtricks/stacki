// T0 in docs/verification/dx-plan.md: freeze ambient timers where features are
// written (src/features/**, src/app/**). An ambient timer is how an imperative
// host is reconciled with a declarative UI: it fires after the state it was
// meant for, cannot be cancelled by the code that owns the work, and is
// invisible to a test — so the workaround is copied, each copy with a comment
// explaining why this one is justified. Prose was the guard; this rule is.
//
// Existing sites are frozen on an expiring, per-file allowlist. A file with no
// entry may schedule none; a file with an entry may schedule exactly its count,
// so a new timer must be paid for by removing another and a fixed site lowers
// the entry in the same change. The entry carries the reason and the day it
// expires; no `Scheduler` port is proposed here, so the message names the clash
// rather than a replacement type (dx-decisions.md, "Ambient timers").
//
// The allowlist path is an option so the rule can be tested against a temporary
// file; eslint.config.mjs passes the committed one.

import fs from 'node:fs';
import path from 'node:path';
import type { TSESTree } from '@typescript-eslint/utils';
import { assert } from '../policy/assert.mts';
import type { RuleModule } from './ast.mts';

type MessageIds = 'ambientTimer';
type Options = readonly [{ readonly allowlist: string }];

export const AMBIENT_TIMER_LIMITS = {
  entriesMax: 1000,
  countMax: 500,
  daysMax: 190,
  textCharsMax: 500,
  fileBytesMax: 4_000_000,
} as const satisfies Record<string, number>;

const CAUSE =
  'An ambient timer couples an imperative host to a declarative UI: it fires after the state it was meant for, ' +
  'cannot be cancelled by the code that owns the work, and is invisible to a test. Time belongs behind one port ' +
  'for that feature. ';

const TIMER_CALLS = new Set(['requestAnimationFrame', 'setInterval', 'setTimeout']);
const TIMER_GLOBALS = new Set(['globalThis', 'self', 'window']);
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

interface Entry {
  readonly count: number;
  readonly expires: number;
}

interface Allowlist {
  readonly entries: ReadonlyMap<string, Entry>;
  // A malformed entry, keyed by the file it names.
  readonly problems: ReadonlyMap<string, string>;
  // The file as a whole is unusable; every linted file reports it.
  readonly problem: string | undefined;
}

const allowlists = new Map<string, Allowlist>();

export const noAmbientTimer: RuleModule<MessageIds, Options> = {
  meta: {
    type: 'problem',
    docs: { description: 'Ambient timers are frozen in feature code until time lives behind one port (docs/enforcement.md).' },
    messages: { ambientTimer: `${CAUSE}{{detail}}` },
    schema: [
      {
        type: 'object',
        properties: { allowlist: { type: 'string' } },
        required: ['allowlist'],
        additionalProperties: false,
      },
    ],
  },
  defaultOptions: [{ allowlist: '' }],
  create(context) {
    const configured = context.options[0].allowlist;
    assert(configured.length > 0, 'no-ambient-timer: the allowlist path is configured');
    const allowlistFile = path.resolve(configured);
    // The allowlist lives at <root>/scripts/eslintPlugin/, so the entry names
    // and the linted file are made repository-relative the same way.
    const root = path.resolve(path.dirname(allowlistFile), '..', '..');
    const file = path.relative(root, context.filename).split(path.sep).join('/');
    const allowlist = loadAllowlist(allowlistFile);
    const sites: TSESTree.CallExpression[] = [];
    return {
      CallExpression(node) {
        if (isTimerCall(node.callee)) {
          sites.push(node);
        }
      },
      // The whole file is judged at once: the allowlist holds a count, not a
      // set of lines, so a per-call verdict would report the same entry twice.
      'Program:exit'(program) {
        const detail = verdictDetail(allowlist, file, sites.length, todayDay());
        if (detail !== undefined) {
          context.report({ node: program, messageId: 'ambientTimer', data: { detail } });
        }
      },
    };
  },
};

export function isTimerCall(callee: TSESTree.Expression): boolean {
  if (callee.type === 'Identifier') {
    return TIMER_CALLS.has(callee.name);
  }
  if (callee.type !== 'MemberExpression' || callee.computed) {
    return false;
  }
  if (callee.property.type !== 'Identifier' || !TIMER_CALLS.has(callee.property.name)) {
    return false;
  }
  return callee.object.type === 'Identifier' && TIMER_GLOBALS.has(callee.object.name);
}

function verdictDetail(allowlist: Allowlist, file: string, count: number, today: number): string | undefined {
  if (allowlist.problem !== undefined) {
    return allowlist.problem;
  }
  const problem = allowlist.problems.get(file);
  if (problem !== undefined) {
    return problem;
  }
  const entry = allowlist.entries.get(file);
  const sites = count === 1 ? 'site' : 'sites';
  if (entry === undefined) {
    return count === 0 ? undefined : `This file schedules ${count} ambient timer ${sites} and has no allowlist entry; new timers are frozen.`;
  }
  if (entry.expires < today) {
    return `The allowlist entry expired on ${dayText(entry.expires)}; fix the site or renew the entry with a reason.`;
  }
  if (count > entry.count) {
    return `This file schedules ${count} ambient timer ${sites}, ${entry.count} allowed; remove another site in the same change.`;
  }
  if (count < entry.count) {
    return `This file schedules ${count} ambient timer ${sites}, the allowlist says ${entry.count}; lower the entry by ${entry.count - count}.`;
  }
  return undefined;
}

function loadAllowlist(file: string): Allowlist {
  const cached = allowlists.get(file);
  if (cached !== undefined) {
    return cached;
  }
  const loaded = readAllowlist(file);
  allowlists.set(file, loaded);
  return loaded;
}

function readAllowlist(file: string): Allowlist {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error: unknown) {
    return failure(`The allowlist cannot be read (${file}): ${String(error)}`);
  }
  if (raw.length > AMBIENT_TIMER_LIMITS.fileBytesMax) {
    return failure(`The allowlist is larger than ${AMBIENT_TIMER_LIMITS.fileBytesMax} characters.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error: unknown) {
    return failure(`The allowlist is not JSON: ${String(error)}`);
  }
  const entriesValue: unknown = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? Reflect.get(parsed, 'entries') : undefined;
  if (!Array.isArray(entriesValue) || entriesValue.length > AMBIENT_TIMER_LIMITS.entriesMax) {
    return failure(`The allowlist is { "entries": [...] } with at most ${AMBIENT_TIMER_LIMITS.entriesMax} entries.`);
  }
  const today = todayDay();
  const entries = new Map<string, Entry>();
  const problems = new Map<string, string>();
  for (const value of entriesValue) {
    const outcome = parseEntry(value, today);
    if ('problem' in outcome) {
      if (outcome.file !== undefined) {
        problems.set(outcome.file, outcome.problem);
      }
      continue;
    }
    if (entries.has(outcome.file)) {
      problems.set(outcome.file, `${outcome.file}: listed twice in the allowlist.`);
      continue;
    }
    entries.set(outcome.file, outcome.entry);
  }
  return { entries, problems, problem: undefined };
}

function parseEntry(value: unknown, today: number): { readonly file: string; readonly entry: Entry } | { readonly file?: string; readonly problem: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: 'An allowlist entry is an object.' };
  }
  const file = readText(value, 'file');
  const reason = readText(value, 'reason');
  const addedText = readText(value, 'added');
  const expiresText = readText(value, 'expires');
  const count: unknown = Reflect.get(value, 'count');
  if (file === undefined || reason === undefined || addedText === undefined || expiresText === undefined) {
    return { problem: 'An allowlist entry names a file, a reason, the day it was added and the day it expires.' };
  }
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > AMBIENT_TIMER_LIMITS.countMax) {
    return { file, problem: `${file}: count is a whole number from 1 to ${AMBIENT_TIMER_LIMITS.countMax}.` };
  }
  const added = dayNumber(addedText);
  const expires = dayNumber(expiresText);
  if (added === undefined || expires === undefined) {
    return { file, problem: `${file}: added and expires are YYYY-MM-DD days.` };
  }
  if (added > today) {
    return { file, problem: `${file}: added on a day still to come (${addedText}).` };
  }
  if (expires < added) {
    return { file, problem: `${file}: expires (${expiresText}) is before the day it was added (${addedText}).` };
  }
  if (expires - added > AMBIENT_TIMER_LIMITS.daysMax) {
    return { file, problem: `${file}: an entry lasts at most ${AMBIENT_TIMER_LIMITS.daysMax} days from the day it was added.` };
  }
  return { file, entry: { count, expires } };
}

function readText(container: unknown, name: string): string | undefined {
  if (typeof container !== 'object' || container === null) {
    return undefined;
  }
  const value: unknown = Reflect.get(container, name);
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= AMBIENT_TIMER_LIMITS.textCharsMax ? trimmed : undefined;
}

function failure(problem: string): Allowlist {
  return { entries: new Map(), problems: new Map(), problem };
}

function dayNumber(text: string): number | undefined {
  const match = DAY.exec(text);
  if (match === null) {
    return undefined;
  }
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // A date the calendar does not have (month 13, day 40) must not normalize
  // into a valid one: rebuild it and compare.
  return new Date(ms).toISOString().slice(0, 10) === text ? Math.floor(ms / DAY_MS) : undefined;
}

function dayText(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function todayDay(): number {
  return Math.floor(Date.now() / DAY_MS);
}
