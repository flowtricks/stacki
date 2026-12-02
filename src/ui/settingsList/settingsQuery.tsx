// Finding a setting in a settings list: the typed words, how a label matches them, and the label drawn with the
// match marked. The screen decides which rows to show (it knows its rows); the rows only mark the match, read from
// context so a screen does not thread the words through every component. Pure helpers, so they are tested alone.
import { createContext, useContext, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';

/** The longest search a settings list takes; longer text is cut, so matching stays cheap and bounded. */
export const SETTINGS_QUERY_CHARS_MAX = 64;

/** The typed words, trimmed, lower-cased and bounded; empty means "no search". */
export function settingsQueryOf(typed: string): string {
  return typed.slice(0, SETTINGS_QUERY_CHARS_MAX).trim().toLocaleLowerCase();
}

/** Whether any of the texts holds the query; an empty query matches everything. */
export function settingsMatch(texts: readonly string[], query: string): boolean {
  assert(query.length <= SETTINGS_QUERY_CHARS_MAX, 'settingsMatch: the query is bounded');
  if (query.length === 0) {
    return true;
  }
  return texts.some((text) => text.toLocaleLowerCase().includes(query));
}

/** The label cut where the query matches it first: before, the match, after. Undefined when it does not match. */
export function settingsMatchParts(label: string, query: string): readonly [string, string, string] | undefined {
  if (query.length === 0) {
    return undefined;
  }
  const start = label.toLocaleLowerCase().indexOf(query);
  if (start < 0) {
    return undefined;
  }
  const end = start + query.length;
  assert(end <= label.length, 'settingsMatchParts: the match lies inside the label');
  return [label.slice(0, start), label.slice(start, end), label.slice(end)];
}

const SettingsQueryContext = createContext('');

export function SettingsQueryProvider({ query, children }: { readonly query: string; readonly children: ReactNode }) {
  return <SettingsQueryContext.Provider value={query}>{children}</SettingsQueryContext.Provider>;
}

/** A label with the current search marked in it. */
export function HighlightedLabel({ text }: { readonly text: string }) {
  const parts = settingsMatchParts(text, useContext(SettingsQueryContext));
  if (parts === undefined) {
    return <>{text}</>;
  }
  return (
    <>
      {parts[0]}
      <mark className="settings-match">{parts[1]}</mark>
      {parts[2]}
    </>
  );
}
