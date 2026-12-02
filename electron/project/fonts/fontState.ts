// The Fonts screen's description of a project, made from one scan (fontScan.ts): the configured families with
// their files, uses and roles; fonts set up some other way; where `<Font>` tags can go; and the mismatch
// finder's problems. Pure, so each problem can be recreated from fixtures. The finder says only what it can
// stand behind: once a list or a tag is built by code, the checks that depend on it are skipped, not guessed.
import type { FontAdvancedView } from '../../../shared/properties/fonts/fontAdvanced';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { closestName, isBuiltInFamily, isFamilyName } from '../../../shared/properties/fonts/fontNames';
import { googleFamilies } from './fontScan';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontFamilyView, FontProblem, FontsBlock, FontsState, FontUse, OtherSetup, WeightUse } from '../../../shared/properties/fonts/fontsContract';
import type { ConfigFont } from '../astroConfig/configFonts';
import { rolesOf } from './fontCss';
import { describeRoles } from './fontRoles';
import type { FontScan } from './fontScan';

type PlainFont = Extract<ConfigFont, { readonly kind: 'plain' }>;

const DEFAULT_FOLDER = 'src/assets/fonts';

/** The plainly written families, and whether they are the whole list (no entry is built by code). */
interface ReadFonts {
  readonly plain: readonly PlainFont[];
  readonly complete: boolean;
}

/** A local font's source as a project file; undefined for a package path, a URL or a path that leaves. */
export function sourceFile(source: string): string | undefined {
  if (!source.startsWith('./') && !source.startsWith('src/') && !source.startsWith('public/')) {
    return undefined;
  }
  const normal = path.posix.normalize(source.replace(/^\.\//, ''));
  return normal.startsWith('..') || normal.startsWith('/') ? undefined : normal;
}

function problem(
  code: FontProblem['code'],
  subject: string,
  at?: { readonly file: string; readonly line: number | undefined },
  suggestion?: string,
): FontProblem {
  return { code, subject, file: at?.file, line: at?.line, suggestion };
}

function usesOf(scan: FontScan, variable: string, roles: readonly string[]): readonly FontUse[] {
  const tags: FontUse[] = scan.tags.filter((tag) => tag.cssVariable === variable).map((tag) => ({ kind: 'tag', file: tag.file, line: tag.line }));
  const reading = new Set([variable, ...roles]);
  const css: FontUse[] = scan.css.fontVariables
    .filter((use) => reading.has(use.variable) && use.from !== variable)
    .map((use) => ({ kind: 'css', file: use.file, line: use.line }));
  return [...tags, ...css].slice(0, FONT_LIMITS.usesMax);
}

function familyView(scan: FontScan, font: ConfigFont, position: number): FontFamilyView {
  if (font.kind === 'code') {
    return { kind: 'code', position };
  }
  const sizes = new Map(scan.fontFiles.map((each) => [each.file, each.bytes]));
  const faces = font.variants.flatMap((variant) =>
    variant.sources.map((source) => {
      const file = sourceFile(source) ?? source;
      return { file, weight: variant.weight, style: variant.style, bytes: sizes.get(file) };
    }),
  );
  const roles = rolesOf(font.cssVariable, scan.css);
  return {
    kind: 'family',
    name: font.name,
    cssVariable: font.cssVariable,
    provider: font.provider,
    weights: font.weights,
    styles: font.styles,
    subsets: font.subsets,
    fallbacks: font.fallbacks,
    faces: faces.slice(0, FONT_LIMITS.facesMax),
    uses: usesOf(scan, font.cssVariable, roles),
    roles: roles.slice(0, FONT_LIMITS.usesMax),
    // Placeholder until the reader fills them (fontAdvanced.ts).
    advanced: UNREAD_ADVANCED,
    code: undefined,
  };
}

function configProblems(scan: FontScan, read: ReadFonts): FontProblem[] {
  const { plain, complete } = read;
  const problems: FontProblem[] = [];
  const at = scan.configFile === undefined ? undefined : { file: scan.configFile, line: undefined };
  if (scan.fonts.kind === 'code') {
    problems.push(problem('config-code', 'fonts', at));
  } else if (scan.fonts.kind === 'unreadable') {
    problems.push(problem('config-unreadable', scan.configFile ?? 'astro.config', at));
  } else if (scan.fonts.kind === 'list' && !complete) {
    problems.push(problem('config-code', 'fonts', at));
  }
  const seen = new Map<string, PlainFont>();
  for (const font of plain) {
    const earlier = seen.get(font.cssVariable);
    // Astro merges entries that match in family and provider; only a real conflict is flagged.
    if (earlier !== undefined && (earlier.name !== font.name || earlier.provider !== font.provider)) {
      problems.push(problem('duplicate-variable', font.cssVariable, at));
    }
    seen.set(font.cssVariable, font);
    const onDisk = new Set(scan.fontFiles.map((each) => each.file));
    for (const variant of font.variants) {
      for (const source of variant.sources) {
        const file = sourceFile(source);
        if (file !== undefined && !onDisk.has(file)) {
          problems.push(problem('file-missing', file, at));
        }
      }
    }
  }
  return problems;
}

function tagProblems(scan: FontScan, read: ReadFonts): FontProblem[] {
  const { plain, complete } = read;
  const problems: FontProblem[] = [];
  const variables = plain.map((font) => font.cssVariable);
  for (const tag of scan.tags) {
    if (tag.cssVariable === undefined) {
      problems.push(problem('tag-computed', '', tag));
    } else if (complete && !variables.includes(tag.cssVariable)) {
      problems.push(problem('tag-not-configured', tag.cssVariable, tag, closestName(tag.cssVariable, variables)));
    }
  }
  const everyTagRead = scan.tags.every((tag) => tag.cssVariable !== undefined);
  if (everyTagRead) {
    for (const font of plain) {
      if (!scan.tags.some((tag) => tag.cssVariable === font.cssVariable)) {
        problems.push(problem('no-tag', font.cssVariable, scan.configFile === undefined ? undefined : { file: scan.configFile, line: undefined }));
      }
    }
  }
  return problems;
}

function cssProblems(scan: FontScan, read: ReadFonts): FontProblem[] {
  const { plain, complete } = read;
  const problems: FontProblem[] = [];
  const configured = new Set(plain.map((font) => font.cssVariable));
  const reported = new Set<string>();
  for (const use of scan.css.fontVariables) {
    const defined = scan.css.definitions.has(use.variable) || configured.has(use.variable) || scan.inlineVariables.has(use.variable);
    if (!defined && !use.fallback && complete && !reported.has(use.variable)) {
      reported.add(use.variable);
      problems.push(problem('variable-undefined', use.variable, use));
    }
  }
  // A Google stylesheet can load any family, so names are not checked against it.
  const anyGoogle = scan.linked.some((each) => each.kind === 'google-link') || scan.css.imports.some((each) => /googleapis/.test(each.url));
  if (anyGoogle || !complete) {
    return problems;
  }
  const loaded = new Set(
    [
      ...plain.map((font) => font.name),
      ...scan.css.fontFaces.map((face) => face.family),
      ...scan.linked.flatMap((each) => (each.family === undefined ? [] : [each.family])),
    ].map((name) => name.toLowerCase()),
  );
  for (const named of scan.css.families) {
    const key = named.family.toLowerCase();
    if (!isBuiltInFamily(named.family) && !loaded.has(key) && !reported.has(key)) {
      reported.add(key);
      problems.push(problem('name-not-loaded', named.family, named));
    }
  }
  return problems;
}

const UNREAD_ADVANCED: FontAdvancedView = {
  fallbacks: { kind: 'unset' },
  optimizedFallbacks: { kind: 'unset' },
  display: { kind: 'unset' },
  subsets: { kind: 'unset' },
  formats: { kind: 'unset' },
  unicodeRange: { kind: 'unset' },
  featureSettings: { kind: 'unset' },
  variationSettings: { kind: 'unset' },
  stretch: { kind: 'unset' },
  variableAxis: { kind: 'unset' },
};

function otherSetups(scan: FontScan, plain: readonly PlainFont[]): readonly OtherSetup[] {
  const other: OtherSetup[] = [];
  const configured = new Set(plain.map((font) => font.name.toLowerCase()));
  // Movable when "Move to Astro fonts" can read everything it needs and the family is not already set up there.
  const movable = (family: string | undefined): boolean => family !== undefined && isFamilyName(family) && !configured.has(family.toLowerCase());
  for (const face of scan.css.fontFaces) {
    const local = face.sources.length > 0 && face.sources.every((source) => /^[^:?#]+\.(woff2?|ttf|otf)([?#].*)?$/i.test(source) && !source.startsWith('//'));
    other.push({ kind: 'font-face', family: face.family, file: face.file, movable: local && movable(face.family), code: undefined, bytes: undefined });
  }
  for (const each of scan.linked) {
    other.push({ kind: each.kind, family: each.family, file: each.file, movable: movable(each.family), code: undefined, bytes: undefined });
  }
  for (const each of scan.css.imports) {
    const google = /googleapis/.test(each.url);
    const families = google ? googleFamilies(each.url) : [fontsourceFamily(each.url)].flatMap((family) => (family === undefined ? [] : [family]));
    for (const family of families.length === 0 ? [undefined] : families) {
      other.push({ kind: google ? 'google-link' : 'fontsource-package', family, file: each.file, movable: movable(family), code: undefined, bytes: undefined });
    }
  }
  for (const each of scan.tailwind) {
    other.push({ kind: 'tailwind-theme', family: each.family, file: each.file, movable: false, code: undefined, bytes: undefined });
  }
  // A font file nothing names: by its file name, since `@font-face` URLs are written relative to many places.
  const named = new Set([
    ...plain.flatMap((font) => font.variants.flatMap((variant) => variant.sources.map((source) => path.posix.basename(source)))),
    ...scan.css.fontFaces.flatMap((face) => face.sources.map((source) => path.posix.basename(source.split(/[?#]/)[0] ?? ''))),
  ]);
  for (const file of scan.fontFiles) {
    if (!named.has(path.posix.basename(file.file))) {
      other.push({ kind: 'loose-file', family: undefined, file: file.file, movable: false, code: undefined, bytes: undefined });
    }
  }
  const unique = new Map(other.map((each) => [`${each.kind}\0${each.family ?? ''}\0${each.file}`, each]));
  return [...unique.values()].slice(0, FONT_LIMITS.usesMax);
}

// Where uploads go: the folder the configured local fonts already use, else one under src/ holding fonts.
function folderOf(scan: FontScan, plain: readonly PlainFont[]): string {
  const configured = plain.flatMap((font) => font.variants.flatMap((variant) => variant.sources.map(sourceFile))).find((file) => file?.startsWith('src/'));
  const loose = scan.fontFiles.find((each) => each.file.startsWith('src/'))?.file;
  const chosen = configured ?? loose;
  return chosen === undefined ? DEFAULT_FOLDER : path.posix.dirname(chosen);
}

function blockOf(scan: FontScan): FontsBlock | undefined {
  if (scan.support.kind !== 'supported') {
    return scan.support.kind === 'missing' ? 'missing-astro' : 'untested-astro';
  }
  switch (scan.fonts.kind) {
    case 'missing':
      return 'config-missing';
    case 'unreadable':
      return 'config-unreadable';
    case 'code':
      return 'config-code';
    case 'list':
      if (scan.fonts.where === 'experimental') {
        return 'untested-astro';
      }
      return scan.fonts.entries.some((entry) => entry.kind === 'code') ? 'config-code' : undefined;
    case 'none':
      return undefined;
    default: {
      const exhaustive: never = scan.fonts;
      return exhaustive;
    }
  }
}

/** The weights the site's styles and templates ask for, most used first. */
function weightUsesOf(scan: FontScan): readonly WeightUse[] {
  const all = new Map(scan.css.weights);
  for (const [weight, uses] of scan.templateWeights) {
    all.set(weight, (all.get(weight) ?? 0) + uses);
  }
  return [...all]
    .filter(([, uses]) => uses > 0)
    .map(([weight, uses]) => ({ weight, uses }))
    .sort((first, second) => second.uses - first.uses || first.weight - second.weight)
    .slice(0, FONT_LIMITS.valuesMax);
}

/** A Fontsource package's family from its import: `@fontsource/dm-sans/400.css` → DM Sans is not knowable, `Dm Sans` is shown. */
export function fontsourceFamily(specifier: string): string | undefined {
  const slug = /@fontsource(?:-variable)?\/([a-z0-9-]+)/.exec(specifier)?.[1];
  return slug === undefined ? undefined : slug.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function describeFonts(scan: FontScan, unfinished: readonly string[] | undefined = undefined): FontsState {
  const entries = scan.fonts.kind === 'list' ? scan.fonts.entries : [];
  const plain = entries.filter((entry): entry is PlainFont => entry.kind === 'plain');
  const complete = (scan.fonts.kind === 'list' || scan.fonts.kind === 'none') && plain.length === entries.length;
  const read = { plain, complete };
  const problems = [...tagProblems(scan, read), ...configProblems(scan, read), ...cssProblems(scan, read)];
  const config = { kind: scan.fonts.kind === 'list' ? ('plain' as const) : scan.fonts.kind, file: scan.configFile };
  const state: FontsState = {
    revision: scan.revision,
    support: scan.support,
    config,
    families: entries.slice(0, FONT_LIMITS.familiesMax).map((font, position) => familyView(scan, font, position)),
    other: otherSetups(scan, plain),
    heads: scan.heads.slice(0, FONT_LIMITS.usesMax),
    problems: problems.slice(0, FONT_LIMITS.problemsMax),
    folder: folderOf(scan, plain),
    block: blockOf(scan),
    roles: describeRoles(scan.css, new Set(plain.map((font) => font.cssVariable))),
    weightUses: weightUsesOf(scan),
    italicUses: scan.css.italic + scan.templateItalic,
    unfinished,
  };
  assert(state.support.kind === 'supported' || state.block !== undefined, 'An untested Astro is look-only');
  return state;
}
