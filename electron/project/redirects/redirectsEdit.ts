// One edit to the redirects list, planned as the new text of the one file the list is kept in. A `_redirects`
// edit adds, replaces or removes one line and keeps every other line byte for byte; a config edit sets or
// removes one entry of `redirects` through the shared config engine. Either is read back: the rule must read
// as asked, and every other rule must read as it did.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { RedirectEdit, RedirectError, RedirectRule } from '../../../shared/properties/redirects/redirectsContract';
import { comparable } from '../../../shared/properties/redirects/redirectChecks';
import {
  editedRedirects,
  isPlainRule,
  parseRedirectsFile,
  ruleText,
  type FileEdit,
  type RedirectsFile,
} from '../../../shared/properties/redirects/redirectsFile';
import { readConfigTree } from '../astroConfig/configAst';
import { readConfigRedirects, redirectValue, setConfigRedirect, type ConfigRedirect } from '../astroConfig/configRedirects';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import type { RedirectsSource } from './redirectsState';

type Planned = Result<string, RedirectError>;

function ruleKey(line: RedirectsFile['lines'][number]): string {
  return line.kind === 'rule' ? JSON.stringify(line.rule) : `${line.kind}:${line.text}`;
}

type SingleEdit = Exclude<RedirectEdit, { readonly kind: 'add-many' }>;

function fileEdit(parsed: RedirectsFile, edit: SingleEdit): Result<FileEdit, RedirectError> {
  const taken = (from: string, except: number | undefined): boolean =>
    parsed.lines.some((line, index) => index !== except && line.kind === 'rule' && comparable(line.rule.from) === comparable(from));
  const lastRule = [...parsed.lines].reverse().find((line) => line.kind === 'rule');
  switch (edit.kind) {
    case 'add':
      return taken(edit.rule.from, undefined) ? err({ code: 'exists' }) : ok({ kind: 'add', line: ruleText(edit.rule, lastRule?.text) });
    case 'update':
    case 'remove': {
      const line = parsed.lines[edit.id];
      if (line?.kind !== 'rule') {
        return err({ code: 'not-found' });
      }
      if (!isPlainRule(line.rule)) {
        return err({ code: 'not-editable' });
      }
      if (edit.kind === 'remove') {
        return ok({ kind: 'remove', index: edit.id });
      }
      return taken(edit.rule.from, edit.id) ? err({ code: 'exists' }) : ok({ kind: 'replace', index: edit.id, line: ruleText(edit.rule, line.text) });
    }
    case 'move': {
      // Any rule may move, a rule kept as written too: its text travels unchanged.
      if (parsed.lines[edit.id]?.kind !== 'rule') {
        return err({ code: 'not-found' });
      }
      if (edit.before !== undefined && parsed.lines[edit.before] === undefined) {
        return err({ code: 'not-found' });
      }
      return ok({ kind: 'move', index: edit.id, before: edit.before });
    }
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** The `_redirects` text after the edit, confirmed by reading it back. */
export function plannedFile(text: string | undefined, edit: SingleEdit): Planned {
  const before = text ?? '';
  const parsed = parseRedirectsFile(before);
  assert(!parsed.truncated, 'Only a file read whole is edited');
  const change = fileEdit(parsed, edit);
  if (!change.ok) {
    return change;
  }
  const after = editedRedirects(before, change.value);
  const reread = parseRedirectsFile(after);
  const kept = parsed.lines.map(ruleKey);
  const now = reread.lines.map(ruleKey);
  const expected = [...kept];
  const rule = edit.kind === 'remove' || edit.kind === 'move' ? undefined : edit.rule;
  const ruleLine =
    rule === undefined ? undefined : JSON.stringify({ from: rule.from, to: rule.to, status: rule.status, force: false, query: [], conditions: [] });
  if (change.value.kind === 'add') {
    expected.push(ruleLine ?? '');
  } else if (change.value.kind === 'replace') {
    expected[change.value.index] = ruleLine ?? '';
  } else if (change.value.kind === 'move') {
    const { index, before } = change.value;
    const [moved] = expected.splice(index, 1);
    assert(moved !== undefined, 'The moved rule was in the list');
    expected.splice(before === undefined ? expected.length : before > index ? before - 1 : before, 0, moved);
  } else {
    expected.splice(change.value.index, 1);
  }
  return JSON.stringify(now) === JSON.stringify(expected) ? ok(after) : err({ code: 'unusual-config' });
}

function plainEntry(entries: readonly ConfigRedirect[], id: number): Extract<ConfigRedirect, { kind: 'plain' }> | RedirectError {
  const entry = entries[id];
  if (entry === undefined) {
    return { code: 'not-found' };
  }
  if (entry.kind !== 'plain' || (entry.status !== undefined && entry.status !== 301 && entry.status !== 302)) {
    return { code: 'not-editable' };
  }
  return entry;
}

function entryKey(entry: ConfigRedirect): string {
  return JSON.stringify(entry.kind === 'plain' ? [entry.from, entry.to, entry.status ?? 301] : [entry.from ?? '', 'code']);
}

function configStep(text: string, from: string, rule: RedirectRule | undefined, form: 'text' | 'object'): Planned {
  const written = setConfigRedirect(text, from, rule === undefined ? undefined : redirectValue(rule.to, rule.status, form));
  return written.kind === 'written' ? ok(written.text) : err({ code: 'unusual-config' });
}

/** The astro.config text after the edit, confirmed by reading its redirects back. */
export function plannedConfigEdit(text: string, edit: SingleEdit): Planned {
  const redirects = readConfigRedirects(readConfigTree(text));
  if (redirects.kind === 'code') {
    return err({ code: 'unusual-config' });
  }
  const entries = redirects.kind === 'object' ? redirects.entries : [];
  const taken = (from: string, except: number | undefined): boolean => entries.some((entry, index) => index !== except && entry.from === from);
  let after: Planned;
  let expected: string[] = entries.map(entryKey);
  switch (edit.kind) {
    case 'add': {
      if (taken(edit.rule.from, undefined)) {
        return err({ code: 'exists' });
      }
      after = configStep(text, edit.rule.from, edit.rule, 'text');
      expected = [entryKey({ kind: 'plain', ...edit.rule, form: 'text' }), ...expected];
      break;
    }
    case 'update': {
      const entry = plainEntry(entries, edit.id);
      if ('code' in entry) {
        return err(entry);
      }
      if (taken(edit.rule.from, edit.id)) {
        return err({ code: 'exists' });
      }
      const removed = entry.from === edit.rule.from ? ok(text) : configStep(text, entry.from, undefined, entry.form);
      after = removed.ok ? configStep(removed.value, edit.rule.from, edit.rule, entry.form) : removed;
      const updated = entryKey({ kind: 'plain', ...edit.rule, form: entry.form });
      expected =
        entry.from === edit.rule.from
          ? expected.map((key, index) => (index === edit.id ? updated : key))
          : [updated, ...expected.filter((_, index) => index !== edit.id)];
      break;
    }
    case 'remove': {
      const entry = plainEntry(entries, edit.id);
      if ('code' in entry) {
        return err(entry);
      }
      after = configStep(text, entry.from, undefined, entry.form);
      expected = expected.filter((_, index) => index !== edit.id);
      break;
    }
    case 'move':
      // Astro orders its routes itself (an exact address before a pattern), so an entry's place decides nothing.
      return err({ code: 'not-editable' });
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
  if (!after.ok) {
    return after;
  }
  const reread = readConfigRedirects(readConfigTree(after.value));
  const now = reread.kind === 'object' ? reread.entries.map(entryKey) : [];
  // Order is compared as sets: a new entry goes where the config's layout puts it.
  const same = JSON.stringify([...now].sort()) === JSON.stringify([...expected].sort());
  return same ? after : err({ code: 'unusual-config' });
}

function plannedSingle(source: RedirectsSource, text: string | undefined, edit: SingleEdit): Planned {
  switch (source.kind) {
    case 'file':
      return plannedFile(text, edit);
    case 'config':
      return text === undefined ? err({ code: 'unreadable' }) : plannedConfigEdit(text, edit);
    case 'none':
      return err({ code: 'blocked' });
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

/** The new text of the list's file after one edit; a pasted list is added rule by rule, each read back, all or none. */
export function plannedEdit(source: RedirectsSource, edit: RedirectEdit): Planned {
  if (edit.kind !== 'add-many') {
    return plannedSingle(source, source.text, edit);
  }
  assert(edit.rules.length > 0, 'A pasted list adds at least one rule');
  assert(edit.rules.length <= REDIRECT_LIMITS.importRowsMax, 'A pasted list is bounded');
  let text = source.text;
  for (const rule of edit.rules) {
    const next = plannedSingle(source, text, { kind: 'add', rule });
    if (!next.ok) {
      return next;
    }
    text = next.value;
  }
  assert(text !== undefined, 'Adding a rule leaves a file');
  return ok(text);
}
