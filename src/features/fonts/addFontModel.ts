// The "Add a font" dialog's draft and the rules that turn it into a setup request. Pure, so each default and
// each refusal is tested without a screen: a variable file covers its whole weight range; a WOFF2 copy of a
// face is preferred over a TTF, OTF or WOFF of the same face; the family comes from the files when they agree.
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import type { FontFormat } from '../../../shared/properties/fonts/fontFormat';
import { cssVariableFor, isCssVariable, isFamilyName, type Fallback } from '../../../shared/properties/fonts/fontNames';
import type { FontChangeRequest } from '../../../shared/properties/fonts/fontChanges';
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import { FONT_PROVIDER_SPECS, isAdobeProjectId, isPackageName } from '../../../shared/properties/fonts/fontProviderRegistry';
import type {
  FontFileInspection,
  FontSetupRequest,
  FontSource,
  FontStyle,
  FontsState,
  OnlineChoice,
  OnlineProvider,
} from '../../../shared/properties/fonts/fontsContract';
import type { AddFontStart, AddMode } from './fontActions';

export const ADD_SOURCES = ['upload', 'online'] as const;
export type AddSource = (typeof ADD_SOURCES)[number];

export interface DraftFace {
  readonly token: Digest;
  readonly name: string;
  readonly format: FontFormat;
  readonly bytes: number;
  /** What the file says; kept to show beside a corrected value. */
  readonly fileFamily: string | undefined;
  readonly fileWeight: number | undefined;
  readonly fileStyle: FontStyle;
  /** A variable font's weight range, `100 900`. */
  readonly range: string | undefined;
  readonly license: string | undefined;
  readonly existing: string | undefined;
  readonly weight: string;
  readonly style: FontStyle;
  /** Left out of the setup: a WOFF2 copy of the same face was added. */
  readonly skipped: boolean;
}

export interface AddDraft {
  readonly source: AddSource;
  readonly faces: readonly DraftFace[];
  readonly provider: OnlineProvider;
  /** The Adobe Fonts web project ID, as typed; checked before a setup is made. */
  readonly project: string;
  /** The npm package the family comes from, as chosen or typed. */
  readonly packageName: string;
  readonly family: string;
  /** Undefined while it follows the family name. */
  readonly cssVariable: string | undefined;
  readonly fallback: Fallback;
  readonly weights: readonly number[];
  readonly italic: boolean;
  readonly subsets: readonly string[];
  readonly preload: boolean;
  /** Undefined: add no `<Font>` tag. */
  readonly head: string | undefined;
  /** The catalog family picked from a search, which fixes the name and offers its own weights and character sets. */
  readonly picked: CatalogFamily | undefined;
}

export const ONLINE_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;
export const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'greek', 'vietnamese'] as const;

export function initialDraft(
  state: FontsState,
  start: Pick<AddFontStart, 'cssVariable' | 'tag'> & Partial<Pick<AddFontStart, 'mode' | 'search' | 'provider'>>,
): AddDraft {
  const mode = start.mode ?? { kind: 'add' };
  const kept = mode.kind === 'add' ? start.cssVariable : mode.cssVariable;
  return {
    source: start.search === undefined && start.provider === undefined ? 'upload' : 'online',
    faces: [],
    provider: start.provider ?? 'google',
    project: '',
    packageName: '',
    family: mode.kind === 'faces' ? mode.family : (start.search ?? ''),
    cssVariable: kept,
    picked: undefined,
    fallback: 'sans-serif',
    weights: [400, 700],
    italic: false,
    subsets: ['latin'],
    preload: false,
    head: start.tag === 'exists' ? undefined : state.heads[0]?.file,
  };
}

function rangeOf(file: Extract<FontFileInspection, { readonly kind: 'ready' }>): string | undefined {
  const axis = file.axes.find((each) => each.tag === 'wght');
  if (axis === undefined) {
    return undefined;
  }
  const low = Math.max(1, Math.round(axis.min));
  const high = Math.min(1000, Math.round(axis.max));
  return low < high ? `${low} ${high}` : undefined;
}

function faceKey(face: Pick<DraftFace, 'weight' | 'style'>): string {
  return `${face.weight}/${face.style}`;
}

/** Adds checked files, keeping one entry per file and preferring WOFF2 for a face given twice. */
export function withFiles(draft: AddDraft, files: readonly FontFileInspection[]): AddDraft {
  const faces = [...draft.faces];
  for (const file of files) {
    if (file.kind !== 'ready' || faces.some((face) => face.token === file.token)) {
      continue;
    }
    const range = rangeOf(file);
    faces.push({
      token: file.token,
      name: file.name,
      format: file.format,
      bytes: file.bytes,
      fileFamily: file.family,
      fileWeight: file.weight,
      fileStyle: file.style,
      range,
      license: file.license,
      existing: file.existing,
      weight: range ?? String(file.weight ?? 400),
      style: file.style,
      skipped: false,
    });
  }
  const woff2 = new Set(faces.filter((face) => face.format === 'woff2').map(faceKey));
  const marked = faces.map((face) => ({ ...face, skipped: face.format !== 'woff2' && woff2.has(faceKey(face)) }));
  const families = marked.flatMap((face) => (face.fileFamily === undefined ? [] : [face.fileFamily]));
  const family = draft.family.length > 0 ? draft.family : (families[0] ?? '');
  return { ...draft, faces: marked, family: isFamilyName(family) ? family : family.replace(/[^\p{L}\p{N} _.&+-]/gu, '').trim() };
}

export function withoutFace(draft: AddDraft, token: Digest): AddDraft {
  return withFiles({ ...draft, faces: draft.faces.filter((face) => face.token !== token) }, []);
}

export function variableOf(draft: AddDraft): string {
  return draft.cssVariable ?? cssVariableFor(draft.family);
}

export const DRAFT_PROBLEMS = ['family', 'variable', 'variable-taken', 'no-files', 'same-face', 'no-weights', 'project', 'package'] as const;
export type DraftProblem = (typeof DRAFT_PROBLEMS)[number];

/** What stops the draft from being set up, first problem first; undefined when it is ready. */
export function draftProblem(draft: AddDraft, state: FontsState, mode: AddMode = { kind: 'add' }): DraftProblem | undefined {
  if (!isFamilyName(draft.family)) {
    return 'family';
  }
  const variable = variableOf(draft);
  if (!isCssVariable(variable)) {
    return 'variable';
  }
  // Replacing or adding files keeps the font's own variable: it is meant to be taken, by that font.
  if (mode.kind === 'add' && state.families.some((family) => family.kind === 'family' && family.cssVariable === variable)) {
    return 'variable-taken';
  }
  if (draft.source === 'online') {
    if (draft.provider === 'adobe' && !isAdobeProjectId(draft.project.trim())) {
      return 'project';
    }
    if (draft.provider === 'npm' && !isPackageName(draft.packageName.trim())) {
      return 'package';
    }
    return draft.weights.length === 0 ? 'no-weights' : undefined;
  }
  const used = draft.faces.filter((face) => !face.skipped);
  if (used.length === 0) {
    return 'no-files';
  }
  return new Set(used.map(faceKey)).size === used.length ? undefined : 'same-face';
}

export function requestOf(draft: AddDraft, state: FontsState, mode: AddMode = { kind: 'add' }): FontSetupRequest | undefined {
  if (draftProblem(draft, state, mode) !== undefined) {
    return undefined;
  }
  const shared = {
    revision: state.revision,
    family: draft.family,
    cssVariable: variableOf(draft),
    fallback: draft.fallback,
    preload: draft.preload,
    head: draft.head,
  };
  if (draft.source === 'online') {
    return { ...shared, source: onlineSourceOf(draft) };
  }
  const faces = draft.faces.filter((face) => !face.skipped).map((face) => ({ token: face.token, weight: face.weight, style: face.style }));
  assert(faces.length > 0, 'An upload sets up at least one file');
  return { ...shared, source: { kind: 'upload', faces } };
}

/** The provider and the value it needs, from what the draft holds; the draft was checked first (draftProblem). */
export function onlineChoiceOf(draft: Pick<AddDraft, 'provider' | 'project' | 'packageName'>): OnlineChoice {
  switch (draft.provider) {
    case 'adobe':
      assert(isAdobeProjectId(draft.project.trim()), 'An Adobe setup has a checked project ID');
      return { provider: draft.provider, project: draft.project.trim() };
    case 'npm':
      assert(isPackageName(draft.packageName.trim()), 'A package setup has a checked package name');
      return { provider: draft.provider, package: draft.packageName.trim() };
    case 'google':
    case 'fontsource':
    case 'bunny':
    case 'fontshare':
    case 'googleicons':
      return { provider: draft.provider };
    default: {
      const exhaustive: never = draft.provider;
      return exhaustive;
    }
  }
}

function onlineSourceOf(draft: AddDraft): Extract<FontSource, { readonly kind: 'online' }> {
  const spec = FONT_PROVIDER_SPECS[draft.provider];
  const weights = [...draft.weights].sort((first, second) => first - second);
  assert(weights.length > 0, 'An online setup has a weight');
  return { kind: 'online', weights, italic: spec.italic && draft.italic, subsets: spec.subsets ? draft.subsets : [], ...onlineChoiceOf(draft) };
}

/** The weights a file can be set up as: a variable file's range, or one of the nine named weights. */
export function weightChoices(face: Pick<DraftFace, 'range'>): readonly string[] {
  return [...(face.range === undefined ? [] : [face.range]), ...ONLINE_WEIGHTS.map(String)];
}

/** The change a replace or "add files" draft makes; undefined until the draft is ready. */
export function changeRequestOf(draft: AddDraft, state: FontsState, mode: Exclude<AddMode, { readonly kind: 'add' }>): FontChangeRequest | undefined {
  const setup = draftProblem(draft, state, mode) === undefined ? requestOf({ ...draft, cssVariable: mode.cssVariable }, state, mode) : undefined;
  if (setup === undefined) {
    return undefined;
  }
  if (mode.kind === 'faces') {
    assert(setup.source.kind === 'upload', 'Files are added by upload');
    return { kind: 'faces', revision: state.revision, cssVariable: mode.cssVariable, add: setup.source.faces, remove: [], deleteFiles: false };
  }
  return {
    kind: 'replace',
    revision: state.revision,
    cssVariable: mode.cssVariable,
    family: setup.family,
    fallback: setup.fallback,
    source: setup.source,
    deleteFiles: false,
  };
}
