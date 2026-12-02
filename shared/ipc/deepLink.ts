// The `stacki://` deep link: a link or button anywhere (a web page, another tool, `open stacki://…` in a terminal)
// that asks Desktop to open a project. The grammar is docs/deep-links.md; this file is its one parser and its one
// builder, shared so the main process reads links with the same rules the app writes them with.
//
// Why so strict: a URL scheme is reachable from any web page, so everything in a link is hostile until it parses.
// The parser accepts one exact shape, refuses anything it does not know (an unknown parameter is refused, not
// ignored, so a link never does less than it says), and returns `Result` because a bad link is an expected failure
// the person is told about. Nothing here touches the disk or the network: whether the host is one the person uses,
// whether the folder exists and what opening means are main's questions (electron/project/deepLink/).
//
// Version 1, in short:
//   stacki://open?repo=<https or ssh remote>[&branch=<name>][&path=<subfolder>][&page=<route or file>][&v=1]
//   stacki://open?folder=<absolute local path>[&page=<route or file>][&v=1]
import { assert } from '../core/assert';
import { err, ok, type Result } from '../core/result';

export const DEEP_LINK_SCHEME = 'stacki';
/** The only action, with the scheme: exactly this, lowercase. */
export const DEEP_LINK_PREFIX = 'stacki://open?';
/** The grammar version this build reads; `v=` names it, and a link for a later version is refused, never guessed at. */
export const DEEP_LINK_VERSION = 1;

export const DEEP_LINK_LIMITS = {
  /** The whole link, as received. */
  linkCharsMax: 2048,
  /** Parameters in one link. */
  paramsMax: 8,
  /** A remote, decoded. */
  remoteCharsMax: 512,
  /** Path segments of a remote (`owner/name` is two; GitLab subgroups need more). */
  remoteSegmentsMax: 6,
  remoteSegmentCharsMax: 100,
  hostCharsMax: 253,
  branchCharsMax: 255,
  subfolderCharsMax: 256,
  subfolderSegmentsMax: 16,
  pageCharsMax: 256,
  folderCharsMax: 1024,
} as const satisfies Record<string, number>;

/** Every parameter version 1 knows. Anything else is refused. */
export const DEEP_LINK_KEYS = ['repo', 'folder', 'branch', 'path', 'page', 'v'] as const;
export type DeepLinkKey = (typeof DEEP_LINK_KEYS)[number];

/** Why a link was refused: each has its own sentence in the app (the `deepLink` messages). */
export const DEEP_LINK_REJECTIONS = [
  'tooLong',
  'notStackiLink',
  'unknownAction',
  'badCharacters',
  'badEncoding',
  'tooManyParameters',
  'duplicateParameter',
  'unknownParameter',
  'emptyParameter',
  'unsupportedVersion',
  'missingProject',
  'repoAndFolder',
  'repoOnlyParameter',
  'badRemote',
  'credentialsInRemote',
  'badBranch',
  'badSubfolder',
  'badPage',
  'badFolder',
] as const;
export type DeepLinkRejection = (typeof DEEP_LINK_REJECTIONS)[number];

/** A git remote a link may name: https or ssh to a named host, `owner/name` (or a deeper GitLab path), no credentials. */
export interface GitRemote {
  readonly transport: 'https' | 'ssh';
  /** Lowercase ASCII (an international name arrives as its `xn--` form): what the dialog shows, so a lookalike cannot hide. */
  readonly host: string;
  /** `owner/name`, without `.git`. */
  readonly repositoryPath: string;
}

/** Where in the project to land: a route (`/about`) or a file under the pages folder (`blog/index.md`). */
export type DeepLinkPage = { readonly kind: 'route'; readonly route: string } | { readonly kind: 'file'; readonly name: string };

export type StackiLink =
  | {
      readonly kind: 'repo';
      readonly remote: GitRemote;
      readonly branch?: string;
      /** A folder inside the repository that holds the site (a monorepo), relative, POSIX. */
      readonly subfolder?: string;
      readonly page?: DeepLinkPage;
    }
  | { readonly kind: 'folder'; readonly folder: string; readonly page?: DeepLinkPage };

/** Reads a link. Every refusal is a value; nothing here throws for any string. */
export function parseStackiLink(raw: string): Result<StackiLink, DeepLinkRejection> {
  if (raw.length > DEEP_LINK_LIMITS.linkCharsMax) {
    return err('tooLong');
  }
  if (!raw.startsWith(`${DEEP_LINK_SCHEME}://`)) {
    return err('notStackiLink');
  }
  // Printable ASCII only, as a browser sends a link: a space, a control character or a raw non-ASCII letter is refused
  // before anything is decoded. A fragment has no meaning here, so `#` is refused too.
  for (let index = 0; index < raw.length; index++) {
    const code = raw.charCodeAt(index);
    if (code < 0x21 || code > 0x7e) {
      return err('badCharacters');
    }
  }
  if (raw.includes('#')) {
    return err('badCharacters');
  }
  if (!raw.startsWith(DEEP_LINK_PREFIX)) {
    return raw === `${DEEP_LINK_SCHEME}://open` ? err('missingProject') : err('unknownAction');
  }
  const fields = readParameters(raw.slice(DEEP_LINK_PREFIX.length));
  if (!fields.ok) {
    return fields;
  }
  return linkFromParameters(fields.value);
}

/** The canonical link for `link`, or undefined when it would not fit the grammar (a path past the length limit). */
export function buildStackiLink(link: StackiLink): string | undefined {
  const pairs: Array<readonly [DeepLinkKey, string]> = [];
  if (link.kind === 'repo') {
    pairs.push(['repo', remoteUrl(link.remote)]);
    if (link.branch !== undefined) {
      pairs.push(['branch', link.branch]);
    }
    if (link.subfolder !== undefined) {
      pairs.push(['path', link.subfolder]);
    }
  } else {
    pairs.push(['folder', link.folder]);
  }
  if (link.page !== undefined) {
    pairs.push(['page', link.page.kind === 'route' ? link.page.route : link.page.name]);
  }
  const built = DEEP_LINK_PREFIX + pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  const parsed = parseStackiLink(built);
  if (!parsed.ok) {
    return undefined;
  }
  // The postcondition the "Copy open link" item and other tools rely on: a link read back is the link written.
  assert(JSON.stringify(parsed.value) === JSON.stringify(link), 'buildStackiLink: the link parses back to its inputs');
  return built;
}

/** The address git clones from, rebuilt from the parsed parts, never the text the link carried. */
export function remoteUrl(remote: GitRemote): string {
  assert(remote.host.length > 0, 'remoteUrl: a host');
  assert(remote.repositoryPath.includes('/'), 'remoteUrl: an owner and a name');
  return remote.transport === 'https' ? `https://${remote.host}/${remote.repositoryPath}.git` : `git@${remote.host}:${remote.repositoryPath}.git`;
}

/** The same repository whether it is written with https or ssh, `.git` or not, in any letter case: what "already have it" compares. */
export function remoteKey(remote: GitRemote): string {
  return `${remote.host}/${remote.repositoryPath.toLowerCase()}`;
}

/** The repository's own name, the last segment: the folder a download goes into. */
export function remoteName(remote: GitRemote): string {
  const name = remote.repositoryPath.split('/').pop();
  assert(name !== undefined, 'remoteName: a repository path has a last segment');
  assert(name.length > 0, 'remoteName: a repository path ends in a name');
  return name;
}

/**
 * A project's own `origin` as a link may carry it, or undefined when it cannot be one (a local path, a port, an
 * unknown form). Unlike a link, a remote read from git may hold a token (`https://user:token@host/…`): it is
 * dropped here, so a copied link never carries a credential.
 */
export function remoteFromGitConfig(value: string): GitRemote | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (trimmed.length > DEEP_LINK_LIMITS.remoteCharsMax) {
    return undefined;
  }
  let candidate = trimmed;
  const https = /^https:\/\/([^/]*)(\/.*)$/i.exec(trimmed);
  if (https !== null) {
    const authority = https[1] ?? '';
    const host = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
    candidate = `https://${host}${https[2] ?? ''}`;
  } else {
    const scp = /^git@([^:/]+):(.*)$/.exec(trimmed);
    if (scp !== null) {
      candidate = `git@${(scp[1] ?? '').toLowerCase()}:${scp[2] ?? ''}`;
    }
  }
  const parsed = parseGitRemote(candidate.replace(/\/+$/, ''));
  return parsed.ok ? parsed.value : undefined;
}

/** Reads a remote a link names. Only https, `ssh://git@host/…` and `git@host:…`; everything else is refused. */
export function parseGitRemote(value: string): Result<GitRemote, DeepLinkRejection> {
  if (value.length === 0) {
    return err('badRemote');
  }
  if (value.length > DEEP_LINK_LIMITS.remoteCharsMax) {
    return err('badRemote');
  }
  if (value.startsWith('https://')) {
    return remoteParts('https', value.slice('https://'.length), '/');
  }
  if (value.startsWith('ssh://')) {
    const rest = value.slice('ssh://'.length);
    const at = rest.indexOf('@');
    const slash = rest.indexOf('/');
    if (at < 0) {
      return err('badRemote');
    }
    if (slash >= 0) {
      if (slash < at) {
        return err('badRemote');
      }
    }
    const user = rest.slice(0, at);
    if (user.includes(':')) {
      return err('credentialsInRemote');
    }
    if (user !== 'git') {
      return err('badRemote');
    }
    return remoteParts('ssh', rest.slice(at + 1), '/');
  }
  if (value.startsWith('git@')) {
    return remoteParts('ssh', value.slice('git@'.length), ':');
  }
  // A remote written with a user and password before the host, in any scheme the link might try.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/@]*:[^/@]*@/i.test(value)) {
    return err('credentialsInRemote');
  }
  // `file:`, `ext::`, `http:`, `git://`, an option (`--upload-pack=…`) and a scheme in capitals all end here.
  return err('badRemote');
}

/** A branch name as `git check-ref-format --branch` would take it, narrowed to ASCII letters, digits and `._/+-`. */
export function parseBranch(value: string): Result<string, DeepLinkRejection> {
  if (value.length > DEEP_LINK_LIMITS.branchCharsMax) {
    return err('badBranch');
  }
  if (!/^[A-Za-z0-9._/+-]+$/.test(value)) {
    return err('badBranch');
  }
  if (/^[-./]/.test(value)) {
    return err('badBranch');
  }
  if (/(\/|\.|\.lock)$/.test(value)) {
    return err('badBranch');
  }
  if (value.includes('..')) {
    return err('badBranch');
  }
  if (value.includes('//')) {
    return err('badBranch');
  }
  if (value.includes('/.')) {
    return err('badBranch');
  }
  return ok(value);
}

/** A folder inside the repository: relative, POSIX, at most 16 segments, none of them `.`, `..` or hidden. */
export function parseSubfolder(value: string): Result<string, DeepLinkRejection> {
  if (value.length > DEEP_LINK_LIMITS.subfolderCharsMax) {
    return err('badSubfolder');
  }
  const segments = value.split('/');
  if (segments.length > DEEP_LINK_LIMITS.subfolderSegmentsMax) {
    return err('badSubfolder');
  }
  // A segment starts with a letter, digit or underscore, so `.`, `..`, an empty segment (a leading, trailing or
  // doubled slash) and a hidden folder are all refused; a backslash or a drive letter never matches.
  for (const segment of segments) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(segment)) {
      return err('badSubfolder');
    }
  }
  return ok(value);
}

/** A route (`/`, `/about`, `/blog/post/`) or a file under the pages folder (`about.astro`, `blog/[slug].md`); never `..`. */
export function parsePage(value: string): Result<DeepLinkPage, DeepLinkRejection> {
  if (value.length > DEEP_LINK_LIMITS.pageCharsMax) {
    return err('badPage');
  }
  if (value.startsWith('/')) {
    if (value === '/') {
      return ok({ kind: 'route', route: value });
    }
    const segments = value.slice(1).replace(/\/$/, '').split('/');
    for (const segment of segments) {
      if (!/^[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/.test(segment)) {
        return err('badPage');
      }
    }
    return ok({ kind: 'route', route: value });
  }
  const segments = value.split('/');
  for (const segment of segments) {
    if (!/^[A-Za-z0-9_[][A-Za-z0-9._[\]-]*$/.test(segment)) {
      return err('badPage');
    }
  }
  if (!/\.(astro|md|mdx|html)$/.test(value)) {
    return err('badPage');
  }
  return ok({ kind: 'file', name: value });
}

/**
 * An absolute folder on this computer: `/Users/me/Sites/blog` or `C:\Users\me\blog` (or with forward slashes). A
 * network path (`\\server\share`) is refused: looking at one would send the person's Windows sign-in to that server.
 * Whether it exists, and is a project, main decides.
 */
export function parseFolder(value: string): Result<string, DeepLinkRejection> {
  if (value.length > DEEP_LINK_LIMITS.folderCharsMax) {
    return err('badFolder');
  }
  const posix = value.startsWith('/') && !value.startsWith('//');
  const windows = /^[A-Za-z]:[\\/]/.test(value);
  if (!posix) {
    if (!windows) {
      return err('badFolder');
    }
  }
  const segments = value.split(/[\\/]/).slice(1);
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const last = index === segments.length - 1;
    if (segment === '..' || segment === '.') {
      return err('badFolder');
    }
    if (segment === '' && !last) {
      return err('badFolder');
    }
  }
  return ok(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Internal: the query, its decoding, and the fields it may hold.
// ---------------------------------------------------------------------------------------------------------------

type Parameters = ReadonlyMap<DeepLinkKey, string>;

function readParameters(query: string): Result<Parameters, DeepLinkRejection> {
  if (query.length === 0) {
    return err('missingProject');
  }
  const pairs = query.split('&');
  if (pairs.length > DEEP_LINK_LIMITS.paramsMax) {
    return err('tooManyParameters');
  }
  const fields = new Map<DeepLinkKey, string>();
  for (const pair of pairs) {
    const equals = pair.indexOf('=');
    if (equals <= 0) {
      return err(pair.length === 0 ? 'emptyParameter' : 'unknownParameter');
    }
    // Keys are compared as written: an encoded or capitalized key is not a key version 1 knows.
    const key = DEEP_LINK_KEYS.find((known) => known === pair.slice(0, equals));
    if (key === undefined) {
      return err('unknownParameter');
    }
    if (fields.has(key)) {
      return err('duplicateParameter');
    }
    const encoded = pair.slice(equals + 1);
    if (encoded.length === 0) {
      return err('emptyParameter');
    }
    const decoded = decodeValue(encoded);
    if (decoded === undefined) {
      return err('badEncoding');
    }
    if (!allowedAfterDecoding(key, decoded)) {
      return err('badCharacters');
    }
    fields.set(key, decoded);
  }
  assert(fields.size <= DEEP_LINK_LIMITS.paramsMax, 'readParameters: bounded by the parameter limit');
  return ok(fields);
}

function linkFromParameters(fields: Parameters): Result<StackiLink, DeepLinkRejection> {
  const version = fields.get('v');
  if (version !== undefined) {
    if (version !== String(DEEP_LINK_VERSION)) {
      return err('unsupportedVersion');
    }
  }
  const repo = fields.get('repo');
  const folder = fields.get('folder');
  const page = optionalField(fields.get('page'), parsePage);
  if (!page.ok) {
    return page;
  }
  const pageField = page.value === undefined ? {} : { page: page.value };
  if (repo !== undefined) {
    if (folder !== undefined) {
      return err('repoAndFolder');
    }
    const remote = parseGitRemote(repo);
    if (!remote.ok) {
      return remote;
    }
    const branch = optionalField(fields.get('branch'), parseBranch);
    if (!branch.ok) {
      return branch;
    }
    const subfolder = optionalField(fields.get('path'), parseSubfolder);
    if (!subfolder.ok) {
      return subfolder;
    }
    return ok({
      kind: 'repo',
      remote: remote.value,
      ...(branch.value === undefined ? {} : { branch: branch.value }),
      ...(subfolder.value === undefined ? {} : { subfolder: subfolder.value }),
      ...pageField,
    });
  }
  if (folder === undefined) {
    return err('missingProject');
  }
  if (fields.has('branch') || fields.has('path')) {
    return err('repoOnlyParameter');
  }
  const local = parseFolder(folder);
  if (!local.ok) {
    return local;
  }
  return ok({ kind: 'folder', folder: local.value, ...pageField });
}

function optionalField<T>(value: string | undefined, parse: (value: string) => Result<T, DeepLinkRejection>): Result<T | undefined, DeepLinkRejection> {
  return value === undefined ? ok(undefined) : parse(value);
}

// Percent-decoding by hand: `%` must be followed by two hex digits, and the bytes must be well-formed UTF-8. `+` is
// a plus, never a space (RFC 3986; a space is `%20`). decodeURIComponent would accept more than this and throw on less.
function decodeValue(encoded: string): string | undefined {
  const bytes: number[] = [];
  for (let index = 0; index < encoded.length; index++) {
    const character = encoded.charCodeAt(index);
    if (character === 0x25) {
      const hex = encoded.slice(index + 1, index + 3);
      if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
        return undefined;
      }
      bytes.push(Number.parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(character);
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return undefined;
  }
}

// What a decoded value may hold. Everything but a folder is printable ASCII, so a lookalike letter can never reach
// a host, a branch or a page, and a `%` left after decoding (a value encoded twice) is refused. A folder may hold
// spaces and letters of any language, but never a control character, an invisible one or one that reorders text.
function allowedAfterDecoding(key: DeepLinkKey, value: string): boolean {
  if (/%[0-9A-Fa-f]{2}/.test(value)) {
    return false;
  }
  if (key !== 'folder') {
    return isPrintableAscii(value) && !value.includes('%');
  }
  for (const character of value) {
    if (isHiddenCharacter(character.codePointAt(0) ?? 0)) {
      return false;
    }
  }
  return true;
}

function isPrintableAscii(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x21 || code > 0x7e) {
      return false;
    }
  }
  return true;
}

/** Control characters (C0, DEL, C1), the soft hyphen, and the invisible marks that join, separate or reorder text. */
const HIDDEN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2069],
  [0xfeff, 0xfeff],
];

function isHiddenCharacter(code: number): boolean {
  return HIDDEN_RANGES.some(([first, last]) => code >= first && code <= last);
}

function remoteParts(transport: GitRemote['transport'], rest: string, separator: '/' | ':'): Result<GitRemote, DeepLinkRejection> {
  const split = rest.indexOf(separator);
  if (split <= 0) {
    return err('badRemote');
  }
  const authority = rest.slice(0, split);
  if (authority.includes('@')) {
    return err('credentialsInRemote');
  }
  // A port is refused: the hosts a link may reach answer on their usual one, and a port is how a link would aim at
  // some other service on a known name.
  if (authority.includes(':')) {
    return err('badRemote');
  }
  if (!isHostName(authority)) {
    return err('badRemote');
  }
  let path = rest.slice(split + 1);
  if (separator === ':' && path.startsWith('/')) {
    return err('badRemote');
  }
  if (path.endsWith('.git')) {
    path = path.slice(0, -'.git'.length);
  }
  const segments = path.split('/');
  if (segments.length < 2) {
    return err('badRemote');
  }
  if (segments.length > DEEP_LINK_LIMITS.remoteSegmentsMax) {
    return err('badRemote');
  }
  for (const segment of segments) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(segment)) {
      return err('badRemote');
    }
    if (segment.length > DEEP_LINK_LIMITS.remoteSegmentCharsMax) {
      return err('badRemote');
    }
    if (segment.includes('..')) {
      return err('badRemote');
    }
  }
  return ok({ transport, host: authority, repositoryPath: segments.join('/') });
}

// A lowercase DNS name with at least one dot and a top-level label that is not all digits: no IP address, no
// `localhost`, no capitals (a link builder writes the host lowercase), and an international name only as `xn--`.
function isHostName(host: string): boolean {
  if (host.length > DEEP_LINK_LIMITS.hostCharsMax) {
    return false;
  }
  const labels = host.split('.');
  if (labels.length < 2) {
    return false;
  }
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      return false;
    }
  }
  const top = labels[labels.length - 1] ?? '';
  return /[a-z]/.test(top);
}
