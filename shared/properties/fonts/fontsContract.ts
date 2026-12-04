// The Fonts screen's contract between the screen and whoever holds the project's files (Electron's main process
// on Desktop). The host describes the site's fonts; the screen sends back only structured requests: files to
// look at, a setup to preview or make, an undo step to run. Which files a setup writes follows from the
// project, never from the request, so a request cannot reach any other file. Replies are parsed in
// fontsReplies.ts.
import { boolean, count, digest, list, optional, pathText, record, text } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import type { FontAdvancedView } from './fontAdvanced';
import { FONT_FORMATS, type FontFormat } from './fontFormat';
import { FONT_LIMITS } from './fontLimits';
import { FONT_PROVIDER_SPECS, isAdobeProjectId, isPackageName, type FontProvider } from './fontProviderRegistry';
import { FALLBACKS, isCssVariable, isFamilyName, type Fallback } from './fontNames';

export { FONT_PROVIDERS, type FontProvider } from './fontProviderRegistry';

/** The online providers Stacki sets up: every provider Astro has except the person's own files (fontProviderRegistry.ts). */
export const ONLINE_PROVIDERS = ['google', 'fontsource', 'bunny', 'fontshare', 'adobe', 'npm', 'googleicons'] as const;
export type OnlineProvider = (typeof ONLINE_PROVIDERS)[number];
/** The online providers that need nothing but the family. */
export type PlainOnlineProvider = Exclude<OnlineProvider, 'adobe' | 'npm'>;

export const FONT_STYLES = ['normal', 'italic'] as const;
export type FontStyle = (typeof FONT_STYLES)[number];

export interface FontFaceView {
  /** Project-relative, as the config resolves it. */
  readonly file: string;
  readonly weight: string | undefined;
  readonly style: string | undefined;
  /** Undefined when the file is not there or is not in the project. */
  readonly bytes: number | undefined;
}

export const FONT_USE_KINDS = ['tag', 'css'] as const;
export type FontUseKind = (typeof FONT_USE_KINDS)[number];

/** A place that uses a font: a `<Font>` tag, or CSS that names its variable. */
export interface FontUse {
  readonly kind: FontUseKind;
  readonly file: string;
  /** 1-based. */
  readonly line: number;
}

export const PROVIDER_DETAIL_KINDS = ['none', 'adobe', 'npm', 'code'] as const;
/**
 * The provider's own values, as written. `adobe`: the web project IDs of `fontProviders.adobe({ id })`. `npm`: the
 * entry's `options.package`, undefined when Astro finds the package by the family's name. `code`: the provider's
 * arguments are written as code (an environment variable, a function call), shown and kept as written.
 */
export type ProviderDetail =
  | { readonly kind: 'none' }
  | { readonly kind: 'adobe'; readonly projects: readonly string[] }
  | { readonly kind: 'npm'; readonly package: string | undefined }
  | { readonly kind: 'code' };

/** The most web projects one Adobe provider call names that Stacki reads. */
export const ADOBE_PROJECTS_MAX = 8;

export type FontFamilyView =
  | {
      readonly kind: 'family';
      readonly name: string;
      readonly cssVariable: string;
      readonly provider: FontProvider;
      /** What the provider call and the entry's options say beyond the provider's name (an Adobe project, a package). */
      readonly detail: ProviderDetail;
      /** As written; undefined when not written (Astro's defaults apply). */
      readonly weights: readonly string[] | undefined;
      readonly styles: readonly string[] | undefined;
      readonly subsets: readonly string[] | undefined;
      readonly fallbacks: readonly string[] | undefined;
      readonly faces: readonly FontFaceView[];
      readonly uses: readonly FontUse[];
      /** CSS variables that point at this font, the "roles" it plays (`--primary-family`). */
      readonly roles: readonly string[];
      /** The advanced settings, each as data, code or not written (fontAdvanced.ts). */
      readonly advanced: FontAdvancedView;
      /** The entry's own code in astro.config, as the code view shows it; undefined when it is too long to show. */
      readonly code: string | undefined;
    }
  /** An entry built by code: nothing in it can be checked without running the project. */
  | { readonly kind: 'code'; readonly position: number };

export const FONTS_SUPPORT = ['supported', 'untested', 'missing'] as const;
export type FontsSupportKind = (typeof FONTS_SUPPORT)[number];

/** Whether the installed Astro is one Stacki has tested the Fonts API with; decided by what is installed. */
export interface FontsSupport {
  readonly kind: FontsSupportKind;
  readonly version: string | undefined;
}

export const FONTS_CONFIG = ['plain', 'none', 'code', 'missing', 'unreadable'] as const;
/** `plain`: a written-out `fonts` list. `none`: the config lists no fonts. `code`: built by code. */
export type FontsConfigKind = (typeof FONTS_CONFIG)[number];

export const OTHER_SETUP_KINDS = ['font-face', 'google-link', 'fontsource-package', 'loose-file', 'tailwind-theme'] as const;
/** Fonts found outside Astro's font system, shown as they are and never rewritten unless asked. */
export type OtherSetupKind = (typeof OTHER_SETUP_KINDS)[number];

export interface OtherSetup {
  readonly kind: OtherSetupKind;
  /** The family, when the setup names one. */
  readonly family: string | undefined;
  readonly file: string;
  /** Whether "Move to Astro fonts" can set this one up (fontMigrate.ts); the rest stay look-only. */
  readonly movable: boolean;
  /** The code that loads it (the `@font-face` rule, the `<link>`, the import), for the code view; undefined for a loose file. */
  readonly code: string | undefined;
  /** A loose file's size; undefined for the other kinds or when it cannot be read. */
  readonly bytes: number | undefined;
}

export const ROLE_PURPOSES = ['heading', 'body', 'code', 'display', 'other'] as const;
/** What a role variable is for, read from its name (`--heading-family` → heading), for plain words on the cards. */
export type RolePurpose = (typeof ROLE_PURPOSES)[number];

/** A CSS variable that names a font for a part of the site (`--primary-family`), as the editor can see it. */
export interface FontRoleView {
  readonly variable: string;
  readonly purpose: RolePurpose;
  /** Where it is declared; undefined when nothing declares it. */
  readonly file: string | undefined;
  readonly line: number | undefined;
  /** The configured font's variable it points at, directly or through other roles. */
  readonly target: string | undefined;
  /** Whether "Use this font for…" can rewrite it (one plain declaration, fontRoles.ts); else "Set in code". */
  readonly editable: boolean;
}

/** How often the site's styles ask for a weight (`font-weight: 700`, `bold`, Tailwind's `font-bold`). */
export interface WeightUse {
  readonly weight: number;
  readonly uses: number;
}

/** A component or layout that writes the pages' `<head>`, where `<Font>` tags go. */
export interface HeadView {
  readonly file: string;
  /** Pages that reach it through their imports. */
  readonly pages: number;
  readonly hasFontTag: boolean;
}

export const FONT_PROBLEM_CODES = [
  'tag-not-configured',
  'tag-computed',
  'no-tag',
  'duplicate-variable',
  'file-missing',
  'variable-undefined',
  'name-not-loaded',
  'config-code',
  'config-unreadable',
] as const;
export type FontProblemCode = (typeof FONT_PROBLEM_CODES)[number];

export interface FontProblem {
  readonly code: FontProblemCode;
  /** The CSS variable, family or file the problem is about. */
  readonly subject: string;
  readonly file: string | undefined;
  readonly line: number | undefined;
  /** A configured name close to the one asked for. */
  readonly suggestion: string | undefined;
}

export const FONTS_BLOCKS = ['untested-astro', 'missing-astro', 'config-code', 'config-missing', 'config-unreadable'] as const;
/** Why Stacki will only look: the plan's rule is to write nothing it has not tested or cannot read. */
export type FontsBlock = (typeof FONTS_BLOCKS)[number];

export interface FontsState {
  /** Changes whenever any file the description rests on changes. A setup names the one it was made from. */
  readonly revision: Digest;
  readonly support: FontsSupport;
  readonly config: { readonly kind: FontsConfigKind; readonly file: string | undefined };
  readonly families: readonly FontFamilyView[];
  readonly other: readonly OtherSetup[];
  readonly heads: readonly HeadView[];
  readonly problems: readonly FontProblem[];
  /** Where uploaded files go: the folder the project's fonts already use, else `src/assets/fonts`. */
  readonly folder: string;
  /** Undefined when a setup may be made. */
  readonly block: FontsBlock | undefined;
  readonly roles: readonly FontRoleView[];
  readonly weightUses: readonly WeightUse[];
  /** Places asking for italic (`font-style: italic`, `<em>` excluded). */
  readonly italicUses: number;
  /** Files an earlier change left half written (a crash midway); undefined when there is none. */
  readonly unfinished: readonly string[] | undefined;
}

export const FONT_REFUSALS = ['not-font', 'collection', 'too-large', 'mismatch', 'damaged', 'unreadable', 'batch-full'] as const;
export type FontRefusal = (typeof FONT_REFUSALS)[number];

export interface FontAxis {
  readonly tag: string;
  readonly min: number;
  readonly max: number;
}

export type FontFileInspection =
  | {
      readonly kind: 'ready';
      /** Names the staged bytes for a setup; the host keeps them, the screen never sends them back. */
      readonly token: Digest;
      readonly name: string;
      readonly format: FontFormat;
      readonly bytes: number;
      /** What the file says about itself; undefined when it says nothing. */
      readonly family: string | undefined;
      readonly weight: number | undefined;
      readonly style: FontStyle;
      readonly axes: readonly FontAxis[];
      readonly license: string | undefined;
      /** The same bytes are already in the project, at this file. */
      readonly existing: string | undefined;
    }
  | { readonly kind: 'refused'; readonly name: string; readonly reason: FontRefusal };

export interface FontInspection {
  readonly files: readonly FontFileInspection[];
}

/** One face of an upload: a staged file and the weight and style it is set up as. */
export interface UploadFace {
  readonly token: Digest;
  /** One weight, or a variable font's range (`100 900`). */
  readonly weight: string;
  readonly style: FontStyle;
}

/** The provider of an online font and the value it needs: an Adobe Fonts web project, or an npm package. */
export type OnlineChoice =
  | { readonly provider: PlainOnlineProvider }
  | { readonly provider: 'adobe'; readonly project: string }
  | { readonly provider: 'npm'; readonly package: string };

export type FontSource =
  | { readonly kind: 'upload'; readonly faces: readonly UploadFace[] }
  | ({
      readonly kind: 'online';
      readonly weights: readonly number[];
      readonly italic: boolean;
      /** Empty for a provider that takes no subsets (fontProviderRegistry.ts). */
      readonly subsets: readonly string[];
    } & OnlineChoice);

export interface FontSetupRequest {
  readonly revision: Digest;
  readonly family: string;
  readonly cssVariable: string;
  readonly fallback: Fallback;
  /** Load the regular upright face early: only for the font of the text visible first. */
  readonly preload: boolean;
  /** Which head component gets the `<Font>` tag; undefined adds none. */
  readonly head: string | undefined;
  readonly source: FontSource;
}

export const FONT_CHANGE_KINDS = ['add-file', 'remove-file', 'edit-config', 'edit-head', 'edit-css'] as const;
export type FontChangeKind = (typeof FONT_CHANGE_KINDS)[number];

/** One file a setup writes, shown before it is made. */
export interface FontChangeView {
  readonly kind: FontChangeKind;
  readonly file: string;
  /** What is added, as code, for the code-highlighted preview; undefined for a font file. */
  readonly added: string | undefined;
  /** What is taken out, as code; undefined when nothing is. */
  readonly removed: string | undefined;
}

export const FONT_NOTE_KINDS = ['css-use', 'weight-in-use', 'italic-in-use', 'old-setup-stays', 'file-kept'] as const;
/** Something a change does not touch but the person should know: styles that still name the font, weights in use. */
export type FontNoteKind = (typeof FONT_NOTE_KINDS)[number];

export interface FontNote {
  readonly kind: FontNoteKind;
  /** A file, a weight or a family, by kind. */
  readonly subject: string;
  readonly file: string | undefined;
  readonly line: number | undefined;
  /** How many places, for the weight notes. */
  readonly count: number;
}

export interface FontPlan {
  readonly changes: readonly FontChangeView[];
  readonly notes: readonly FontNote[];
}

export const FONT_ERROR_CODES = [
  'changed',
  'invalid',
  'blocked',
  'needs-permission',
  'exists',
  'variable-taken',
  'unusual-config',
  'unusual-head',
  'staged-gone',
  'not-found',
  'unreadable',
  'undo-gone',
  'filesystem',
  'set-in-code',
  'last-weight',
  'online-unreachable',
  'online-unexpected',
  'nothing-to-recover',
] as const;
export type FontErrorCode = (typeof FONT_ERROR_CODES)[number];

export interface FontError {
  readonly code: FontErrorCode;
}

export type FontsResult<T> = Result<T, FontError>;

export interface FontsChanged {
  readonly state: FontsState;
  /** Names the step for undo and redo; undefined when nothing was written. */
  readonly undo: string | undefined;
}

export interface FontInspectRequest {
  /** Files the person dropped or chose, as absolute paths on this computer. */
  readonly paths: readonly string[];
  /** Font files already in the project (a loose file's "Set up"), project-relative; the host resolves them. */
  readonly projectFiles: readonly string[];
}

export interface FontRevertRequest {
  readonly token: string;
  readonly direction: 'undo' | 'redo';
}

// ---------------------------------------------------------------------------
// Request parsers
// ---------------------------------------------------------------------------

export function oneOf<const T extends readonly string[]>(values: T): (input: unknown) => T[number] {
  return (input) => {
    const found = values.find((value) => value === input);
    if (found === undefined) {
      throw new Error('Unexpected value');
    }
    return found;
  };
}

export function bounded<T>(max: number, parse: (input: unknown) => T): (input: unknown) => readonly T[] {
  return (input) => {
    const values = list(parse)(input);
    if (values.length > max) {
      throw new Error('A list is too long');
    }
    return values;
  };
}

export function familyName(input: unknown): string {
  const value = text(input);
  if (!isFamilyName(value)) {
    throw new Error('A family name is short plain text');
  }
  return value;
}

export function cssVariable(input: unknown): string {
  const value = text(input);
  if (!isCssVariable(value)) {
    throw new Error('A CSS variable starts with -- and holds letters, digits and dashes');
  }
  return value;
}

/** A project-relative file the host listed. */
export function projectFile(input: unknown): string {
  const value = pathText(input);
  if (
    value.length === 0 ||
    value.length > 500 ||
    value.startsWith('/') ||
    value.includes('\\') ||
    value.split('/').some((part) => part === '..' || part === '')
  ) {
    throw new Error('A file is a path inside the project');
  }
  return value;
}

function weightText(input: unknown): string {
  const value = text(input);
  const match = /^(\d{1,4})(?: (\d{1,4}))?$/.exec(value);
  const low = Number(match?.[1]);
  const high = match?.[2] === undefined ? low : Number(match[2]);
  if (match === null || !(low >= 1 && high <= 1000 && low <= high)) {
    throw new Error('A weight is 1 to 1000, or a range of them');
  }
  return value;
}

export function onlineWeight(input: unknown): number {
  const value = count(input);
  if (value < 100 || value > 900 || value % 100 !== 0) {
    throw new Error('An online weight is a hundred from 100 to 900');
  }
  return value;
}

function subset(input: unknown): string {
  const value = text(input);
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(value)) {
    throw new Error('A character set is a short lowercase name');
  }
  return value;
}

export const parseUploadFace = (input: unknown): UploadFace => {
  const value = record(input);
  return { token: digest(value['token']), weight: weightText(value['weight']), style: oneOf(FONT_STYLES)(value['style']) };
};

export function parseFontSource(input: unknown): FontSource {
  const value = record(input);
  const kind = oneOf(['upload', 'online'])(value['kind']);
  if (kind === 'upload') {
    const faces = bounded(FONT_LIMITS.batchFilesMax, parseUploadFace)(value['faces']);
    if (faces.length === 0) {
      throw new Error('An upload has at least one file');
    }
    return { kind, faces };
  }
  const weights = bounded(9, onlineWeight)(value['weights']);
  const provider = oneOf(ONLINE_PROVIDERS)(value['provider']);
  const spec = FONT_PROVIDER_SPECS[provider];
  // A provider without subsets takes none: an old caller's `['latin']` for one is dropped, never written.
  const subsets = spec.subsets ? bounded(FONT_LIMITS.valuesMax, subset)(value['subsets']) : [];
  if (weights.length === 0) {
    throw new Error('An online font has a weight');
  }
  if (spec.subsets && subsets.length === 0) {
    throw new Error('An online font of this provider has a character set');
  }
  const italic = spec.italic && boolean(value['italic']);
  const shared = { kind, weights, italic, subsets } as const;
  return { ...shared, ...parseOnlineChoice(provider, value) };
}

/** The provider and the value it needs, checked: an Adobe project ID or a package name, never anything else. */
export function parseOnlineChoice(provider: OnlineProvider, value: Readonly<Record<string, unknown>>): OnlineChoice {
  switch (provider) {
    case 'adobe': {
      const project = text(value['project']);
      if (!isAdobeProjectId(project)) {
        throw new Error('An Adobe Fonts project ID is short lowercase letters and digits');
      }
      return { provider, project };
    }
    case 'npm': {
      const name = text(value['package']);
      if (!isPackageName(name)) {
        throw new Error('A package is an npm package name');
      }
      return { provider, package: name };
    }
    case 'google':
    case 'fontsource':
    case 'bunny':
    case 'fontshare':
    case 'googleicons':
      return { provider };
    default: {
      const exhaustive: never = provider;
      return exhaustive;
    }
  }
}

export function parseFontSetupRequest(input: unknown): FontSetupRequest {
  const value = record(input);
  return {
    revision: digest(value['revision']),
    family: familyName(value['family']),
    cssVariable: cssVariable(value['cssVariable']),
    fallback: oneOf(FALLBACKS)(value['fallback']),
    preload: boolean(value['preload']),
    head: optional(projectFile)(value['head']),
    source: parseFontSource(value['source']),
  };
}

function absolutePath(input: unknown): string {
  const value = pathText(input);
  // POSIX roots and Windows drive or network roots; the host checks the file itself.
  if (!/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(value)) {
    throw new Error('A chosen file is an absolute path');
  }
  return value;
}

export function parseFontInspectRequest(input: unknown): FontInspectRequest {
  const value = record(input);
  const paths = bounded(FONT_LIMITS.batchFilesMax * 4, absolutePath)(value['paths']);
  // Older callers send only paths: no project files.
  const projectFiles = value['projectFiles'] === undefined ? [] : bounded(FONT_LIMITS.batchFilesMax, projectFile)(value['projectFiles']);
  if (paths.length + projectFiles.length > FONT_LIMITS.batchFilesMax * 4) {
    throw new Error('Too many files at once');
  }
  return { paths, projectFiles };
}

export function parseFontRevertRequest(input: unknown): FontRevertRequest {
  const value = record(input);
  const token = text(value['token']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(token)) {
    throw new Error('Unknown undo step');
  }
  return { token, direction: oneOf(['undo', 'redo'])(value['direction']) };
}

export const parseFontFormat = oneOf(FONT_FORMATS);

/** A provider detail as the host describes it; a host that sends none (an older one) means none. */
export function parseProviderDetail(input: unknown): ProviderDetail {
  if (input === undefined) {
    return { kind: 'none' };
  }
  const value = record(input);
  const kind = oneOf(PROVIDER_DETAIL_KINDS)(value['kind']);
  switch (kind) {
    case 'none':
    case 'code':
      return { kind };
    case 'adobe': {
      const projects = bounded(ADOBE_PROJECTS_MAX, text)(value['projects']);
      if (projects.length === 0 || !projects.every(isAdobeProjectId)) {
        throw new Error('An Adobe provider names its web projects');
      }
      return { kind, projects };
    }
    case 'npm': {
      const name = optional(text)(value['package']);
      if (name !== undefined && !isPackageName(name)) {
        throw new Error('A package is an npm package name');
      }
      return { kind, package: name };
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
