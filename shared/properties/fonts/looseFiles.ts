// Font files in the project that nothing sets up ("loose" files), grouped into the families a designer sees:
// `inter-regular.woff2`, `Inter-Bold.woff2` and `inter_700italic.woff` are one row, "Inter", with one "Set up".
// The family, weight and style come from the file names only, as a first guess for the row; the setup reads each
// file's own name table in the separate reading process and the person reviews it before anything is written.
// Pure, so the screen and the tests agree; every list is bounded (AGENTS.md §10).
import { assert } from '../../core/assert';
import { formatOfName } from './fontFormat';
import { FONT_LIMITS } from './fontLimits';
import type { FontsState, FontStyle, OtherSetup } from './fontsContract';

export const LOOSE_LIMITS = {
  /** Rows shown for loose files; the scan already bounds the files themselves. */
  groupsMax: 200,
  /** Files one row sets up at once: one setup's batch. A larger family is split into more rows. */
  filesPerGroupMax: FONT_LIMITS.batchFilesMax,
  /** Name parts read from one file name. */
  tokensMax: 16,
} as const satisfies Record<string, number>;

export interface LooseFile {
  readonly file: string;
  /** Guessed from the name; undefined when the name says nothing (a variable or a plain family file). */
  readonly weight: number | undefined;
  readonly style: FontStyle;
  readonly bytes: number | undefined;
}

export interface LooseGroup {
  /** The family the names share, as a person would write it ("Inter", "Clash Display"). */
  readonly family: string;
  readonly files: readonly LooseFile[];
}

export type SetupBlocker = 'blocked' | 'too-large' | 'format' | 'too-many';

const WEIGHT_WORDS: Readonly<Record<string, number>> = {
  thin: 100,
  hairline: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  book: 400,
  roman: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
};

const PREFIXES = new Set(['extra', 'ultra', 'semi', 'demi']);
const STYLE_WORDS = new Set(['italic', 'oblique', 'it']);
const OTHER_WORDS = new Set(['variable', 'vf', 'var', 'wght', 'webfont', 'web', 'subset', 'latin']);

/** `Inter-BoldItalic`, `inter_700italic` → `inter bold italic`, `inter 700 italic`. */
function tokensOf(stem: string): readonly string[] {
  const tokens = stem
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .split(/[\s._-]+/)
    .filter((token) => token.length > 0)
    .map((token) => token.toLowerCase());
  return tokens.slice(0, LOOSE_LIMITS.tokensMax);
}

function isNamedWeight(token: string): boolean {
  return WEIGHT_WORDS[token] !== undefined;
}

function isNumericWeight(token: string): boolean {
  const value = Number(token);
  return /^\d{3}$/.test(token) && value >= 100 && value <= 900 && value % 100 === 0;
}

/** Whether a name part says something about the face rather than the family. */
function isFaceWord(token: string): boolean {
  return isNamedWeight(token) || isNumericWeight(token) || STYLE_WORDS.has(token) || PREFIXES.has(token) || OTHER_WORDS.has(token);
}

/** The family, weight and style a file name suggests. */
export function guessFromName(file: string): { readonly key: string; readonly family: string; readonly weight: number | undefined; readonly style: FontStyle } {
  const base = file.split('/').at(-1) ?? file;
  const stem = base.replace(/\.[A-Za-z0-9]+$/, '');
  const tokens = tokensOf(stem);
  // The family is the name up to its first face word; a name made only of face words is its own family.
  const firstFace = tokens.findIndex(isFaceWord);
  const familyTokens = firstFace < 0 ? tokens : tokens.slice(0, firstFace);
  const faceTokens = firstFace < 0 ? [] : tokens.slice(firstFace);
  let weight: number | undefined;
  for (let index = 0; index < faceTokens.length; index += 1) {
    const token = faceTokens[index] ?? '';
    if (isNumericWeight(token)) {
      weight = Number(token);
    } else if (PREFIXES.has(token)) {
      // `extra light` → `extralight`; `semi bold` → `semibold`.
      const joined = `${token === 'demi' ? 'semi' : token}${faceTokens[index + 1] ?? ''}`;
      weight = WEIGHT_WORDS[joined] ?? weight;
      index += WEIGHT_WORDS[joined] === undefined ? 0 : 1;
    } else if (isNamedWeight(token)) {
      weight = WEIGHT_WORDS[token];
    }
  }
  const style: FontStyle = faceTokens.some((token) => STYLE_WORDS.has(token)) ? 'italic' : 'normal';
  // An italic file with no weight word is the regular italic.
  const settled = weight === undefined && style === 'italic' ? 400 : weight;
  const words = familyTokens.length === 0 ? [stem.toLowerCase()] : familyTokens;
  const family = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  assert(family.length > 0, 'A guessed family has a name');
  return { key: words.join(' '), family, weight: settled, style };
}

/** Loose-file rows grouped by family, in the order the scan found them; other kinds are left out. */
export function groupLooseFiles(setups: readonly OtherSetup[]): readonly LooseGroup[] {
  const groups: { key: string; family: string; files: LooseFile[] }[] = [];
  for (const setup of setups) {
    if (setup.kind !== 'loose-file') {
      continue;
    }
    const guess = guessFromName(setup.file);
    const file: LooseFile = { file: setup.file, weight: guess.weight, style: guess.style, bytes: setup.bytes };
    // The last open group of this family takes it while it has room; a full one starts another row.
    const open = [...groups].reverse().find((group) => group.key === guess.key);
    if (open !== undefined && open.files.length < LOOSE_LIMITS.filesPerGroupMax) {
      open.files.push(file);
      continue;
    }
    if (groups.length >= LOOSE_LIMITS.groupsMax) {
      break;
    }
    groups.push({ key: guess.key, family: guess.family, files: [file] });
  }
  assert(
    groups.every((group) => group.files.length > 0 && group.files.length <= LOOSE_LIMITS.filesPerGroupMax),
    'Every row has files, within one setup batch',
  );
  return groups.map((group) => ({ family: group.family, files: group.files }));
}

/** Why a row's "Set up" is disabled; undefined when it can be set up. The reason is the button's tip. */
export function setupBlocker(group: LooseGroup, state: Pick<FontsState, 'block'>): SetupBlocker | undefined {
  assert(group.files.length > 0, 'A row has files');
  if (state.block !== undefined) {
    return 'blocked';
  }
  const formats = group.files.map((each) => formatOfName(each.file));
  if (formats.some((format) => format === undefined || format === 'collection')) {
    return 'format';
  }
  if (group.files.some((each) => each.bytes !== undefined && each.bytes > FONT_LIMITS.fileBytesMax)) {
    return 'too-large';
  }
  const total = group.files.reduce((sum, each) => sum + (each.bytes ?? 0), 0);
  if (group.files.length > FONT_LIMITS.batchFilesMax || total > FONT_LIMITS.batchBytesMax) {
    return 'too-many';
  }
  return undefined;
}
