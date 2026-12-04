// Parsers for what the host sends the Redirects screen, each checked before the screen uses it. A person's lists
// arrive whole: only the sources beside the list are bounded (one per kind of hosting file).
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import { projectFile } from '../fonts/fontsContract';
import { parseChangePreview } from '../siteSettings/changePreview';
import { REDIRECT_PROBLEM_CODES, type RedirectProblem } from './redirectChecks';
import { REDIRECT_LIMITS } from './redirectLimits';
import {
  OTHER_REDIRECT_SOURCES,
  REDIRECT_ADAPTERS,
  REDIRECT_ERROR_CODES,
  REDIRECT_HOSTS,
  REDIRECT_LOCKS,
  REDIRECT_TARGET_BLOCKS,
  TRAILING_SLASHES,
  type OtherRedirects,
  type RedirectsChanged,
  type RedirectsPlan,
  type RedirectsResult,
  type RedirectsSource,
  type RedirectsState,
  type RedirectsTarget,
  type RedirectView,
} from './redirectsContract';

function oneOf<const T extends readonly string[]>(values: T, input: unknown): T[number] {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error('Unexpected value');
  }
  return found;
}

function bounded<T>(input: unknown, max: number, parse: (input: unknown) => T): readonly T[] {
  const values = list(parse)(input);
  if (values.length > max) {
    throw new Error('A list is too long');
  }
  return values;
}

// An address as a file writes it, whole: a rule the list keeps as written may hold one longer than any host serves.
function address(input: unknown): string {
  return text(input);
}

function parseView(input: unknown): RedirectView {
  const value = record(input);
  const status = optional(count)(value['status']);
  if (status !== undefined && (status < 100 || status > 599)) {
    throw new Error('A status is an HTTP status');
  }
  return {
    id: count(value['id']),
    from: address(value['from']),
    to: address(value['to']),
    status,
    lock: value['lock'] === undefined ? undefined : oneOf(REDIRECT_LOCKS, value['lock']),
  };
}

function parseTarget(input: unknown): RedirectsTarget {
  const value = record(input);
  const kind = oneOf(['file', 'config', 'none'] as const, value['kind']);
  switch (kind) {
    case 'file':
      return { kind, file: projectFile(value['file']), host: oneOf(REDIRECT_HOSTS, value['host']) };
    case 'config':
      return { kind, file: projectFile(value['file']), adapter: oneOf(REDIRECT_ADAPTERS, value['adapter']) };
    case 'none':
      return { kind, file: optional(projectFile)(value['file']), block: oneOf(REDIRECT_TARGET_BLOCKS, value['block']) };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function parseProblem(input: unknown): RedirectProblem {
  const value = record(input);
  return { index: count(value['index']), code: oneOf(REDIRECT_PROBLEM_CODES, value['code']), detail: address(value['detail']) };
}

function parseOther(input: unknown): OtherRedirects {
  const value = record(input);
  return {
    source: oneOf(OTHER_REDIRECT_SOURCES, value['source']),
    file: projectFile(value['file']),
    rules: list(parseView)(value['rules']),
    unreadable: boolean(value['unreadable']),
  };
}

export function parseRedirectsState(input: unknown): RedirectsState {
  const value = record(input);
  return {
    revision: digest(value['revision']),
    target: parseTarget(value['target']),
    rules: list(parseView)(value['rules']),
    problems: list(parseProblem)(value['problems']),
    others: bounded(value['others'], REDIRECT_LIMITS.otherSourcesMax, parseOther),
    pages: list(address)(value['pages']),
    routes: list(address)(value['routes']),
    trailingSlash: oneOf(TRAILING_SLASHES, value['trailingSlash']),
    forwarding: boolean(value['forwarding']),
  };
}

export function parseRedirectsPlan(input: unknown): RedirectsPlan {
  return { change: parseChangePreview(record(input)['change'], projectFile) };
}

export function parseRedirectsChanged(input: unknown): RedirectsChanged {
  const value = record(input);
  return { state: parseRedirectsState(value['state']), undo: optional(text)(value['undo']) };
}

export function parseRedirectsSource(input: unknown): RedirectsSource {
  const value = record(input);
  const source = value['text'];
  // The person's own file, read whole however long (never capped).
  if (typeof source !== 'string') {
    throw new Error('A source is text');
  }
  return { file: projectFile(value['file']), text: source, revision: digest(value['revision']), writable: boolean(value['writable']) };
}

export function parseRedirectsResult<T>(input: unknown, parse: (value: unknown) => T): RedirectsResult<T> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parse(value['value']) };
  }
  return { ok: false, error: { code: oneOf(REDIRECT_ERROR_CODES, record(value['error'])['code']) } };
}
