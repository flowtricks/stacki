// "Move to Astro fonts": a family loaded the older way — `@font-face` rules over the project's own files, a Google
// Fonts link or `@import`, a Fontsource package import — set up in Astro's font system instead, only when the
// person asks, one family at a time, with Astro 7.3 or later. The original is kept where it is (the approved
// plan: "keeps originals by default"), so nothing the site already loads disappears; the review says that it
// still loads until removed by hand. The move appends the family to astro.config, adds its `<Font>` tag, and when
// asked points role variables that name the family (`--primary-family: "Inter", sans-serif`) at the new variable.
// Files under `public/` are copied into the fonts folder (Astro's local provider reads project sources, not
// public addresses); files under `src/` are used where they are. Everything is one undo.
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { FontChangeRequest } from '../../../shared/properties/fonts/fontChanges';
import { formatOfName } from '../../../shared/properties/fonts/fontFormat';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { cssVariableFor, isCssVariable } from '../../../shared/properties/fonts/fontNames';
import type { FontChangeView, FontError } from '../../../shared/properties/fonts/fontsContract';
import { appendFont, type FontEntry, type FontEntryVariant } from '../astroConfig/configFonts';
import { ChangeBuilder, type ChangeContext, type ChangePlan } from './fontChangePlan';
import { firstFamily } from './fontCss';
import { addFontTag } from './fontHead';
import { connectRole } from './fontRoles';
import { bytesDigest } from './fontStaging';

type Migrate = Extract<FontChangeRequest, { readonly kind: 'migrate' }>;

const refuse = (code: FontError['code']): Result<never, FontError> => err({ code });

/** A free CSS variable for the family: Astro's own pattern, numbered when it is taken. */
function variableFor(context: ChangeContext, family: string): string | undefined {
  const taken = new Set([
    ...context.state.families.flatMap((each) => (each.kind === 'family' ? [each.cssVariable] : [])),
    ...context.scan.css.definitions.keys(),
  ]);
  const base = cssVariableFor(family);
  // One more attempt than there are taken names is always enough.
  for (let attempt = 1; attempt <= taken.size + 1; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base}-${attempt}`;
    if (!taken.has(candidate) && isCssVariable(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** `wght@400;700`, `ital,wght@0,400;1,700` → weights and italic, from a Google Fonts link for one family. */
export function googleAxes(url: string, family: string): { readonly weights: readonly number[]; readonly italic: boolean } {
  const wanted = family.replace(/ /g, '+');
  for (const match of url.matchAll(/[?&]family=([^&"'\s)]+)/g)) {
    const [name, spec] = (match[1] ?? '').split(':');
    if (name?.replace(/%20/g, '+') !== wanted || spec === undefined) {
      continue;
    }
    const [axes, values] = spec.split('@');
    const names = (axes ?? '').split(',');
    const weightAt = names.indexOf('wght');
    const italicAt = names.indexOf('ital');
    const tuples = (values ?? '').split(';').map((tuple) => tuple.split(','));
    const weights = tuples.flatMap((tuple) => {
      const weight = Number(tuple[weightAt] ?? '');
      return weightAt >= 0 && Number.isSafeInteger(weight) && weight % 100 === 0 && weight >= 100 && weight <= 900 ? [weight] : [];
    });
    const italic = italicAt >= 0 && tuples.some((tuple) => tuple[italicAt] === '1');
    return { weights: weights.length === 0 ? [400] : [...new Set(weights)].sort((first, second) => first - second), italic };
  }
  return { weights: [400], italic: false };
}

/** Weights a file imports from a Fontsource package: `@fontsource/inter/700.css`, plain `@fontsource/inter` is 400. */
export function fontsourceWeights(text: string, family: string): { readonly weights: readonly number[]; readonly italic: boolean } {
  const slug = family.toLowerCase().replace(/ /g, '-');
  const weights = new Set<number>();
  let italic = false;
  for (const match of text.matchAll(/['"]@fontsource(?:-variable)?\/([a-z0-9-]+)(?:\/(\d{3})(-italic)?(?:\.css)?|\/index\.css)?['"]/g)) {
    if (match[1] !== slug) {
      continue;
    }
    weights.add(match[2] === undefined ? 400 : Number(match[2]));
    italic ||= match[3] !== undefined;
  }
  const valid = [...weights].filter((weight) => weight >= 100 && weight <= 900 && weight % 100 === 0);
  return { weights: valid.length === 0 ? [400] : valid.sort((first, second) => first - second), italic };
}

/** A `@font-face` source as a project file: relative to the stylesheet, or `/x` from `public/`. */
function faceSource(cssFile: string, source: string): string | undefined {
  const clean = source.split(/[?#]/)[0] ?? '';
  if (/^[a-z]+:|^\/\//i.test(clean) || formatOfName(clean) === undefined || formatOfName(clean) === 'collection') {
    return undefined;
  }
  const joined = clean.startsWith('/') ? path.posix.join('public', clean) : path.posix.normalize(path.posix.join(path.posix.dirname(cssFile), clean));
  return joined.startsWith('..') || joined.startsWith('/') ? undefined : joined;
}

const FORMAT_RANK = ['woff2', 'woff', 'ttf', 'otf'] as const;

function bestSource(cssFile: string, sources: readonly string[]): string | undefined {
  const files = sources.flatMap((source) => {
    const file = faceSource(cssFile, source);
    return file === undefined ? [] : [file];
  });
  const rank = (file: string): number => FORMAT_RANK.findIndex((format) => format === formatOfName(file));
  return [...files].sort((first, second) => rank(first) - rank(second))[0];
}

function faceWeight(value: string | undefined): string | undefined {
  const weight = value === undefined ? '400' : value === 'normal' ? '400' : value === 'bold' ? '700' : value;
  return /^\d{1,4}( \d{1,4})?$/.test(weight) ? weight : undefined;
}

/** The variants of the family's `@font-face` rules, with files to copy out of `public/`. */
function localVariants(context: ChangeContext, plan: ChangeBuilder, family: string): Result<readonly FontEntryVariant[], FontError> {
  const faces = context.scan.css.fontFaces.filter((face) => face.family.toLowerCase() === family.toLowerCase());
  const onDisk = new Set(context.fontFiles.map((each) => each.file));
  const variants: FontEntryVariant[] = [];
  const taken = new Set(context.fontFiles.map((each) => each.file));
  for (const face of faces) {
    const file = bestSource(face.file, face.sources);
    const weight = faceWeight(face.weight);
    const style = face.style === undefined || face.style === 'normal' ? 'normal' : face.style === 'italic' ? 'italic' : undefined;
    if (file === undefined || weight === undefined || style === undefined || !onDisk.has(file)) {
      return refuse('set-in-code');
    }
    if (variants.some((variant) => variant.weight === weight && variant.style === style)) {
      continue;
    }
    if (file.startsWith('src/')) {
      variants.push({ weight, style, file });
      continue;
    }
    const bytes = context.readBytes(file);
    let copy = path.posix.join(context.state.folder, path.posix.basename(file));
    for (let attempt = 2; (taken.has(copy) || context.exists(copy)) && attempt < PLATFORM_LIMITS.arrayLengthMax; attempt += 1) {
      const extension = path.posix.extname(file);
      copy = path.posix.join(context.state.folder, `${path.posix.basename(file, extension)}-${attempt}${extension}`);
    }
    if (bytes === undefined || taken.has(copy) || context.exists(copy)) {
      return refuse('exists');
    }
    taken.add(copy);
    plan.changes.push({ kind: 'binary', file: copy, bytes, digest: bytesDigest(bytes) });
    plan.views.push({ kind: 'add-file', file: copy, added: undefined, removed: undefined });
    variants.push({ weight, style, file: copy });
  }
  return variants.length === 0 ? refuse('set-in-code') : ok(variants);
}

function entryFor(context: ChangeContext, plan: ChangeBuilder, request: Migrate, cssVariable: string): Result<FontEntry, FontError> {
  const { family, kind, file } = request.setup;
  const shared = { name: family, cssVariable, fallbacks: ['sans-serif'] };
  switch (kind) {
    case 'font-face': {
      const variants = localVariants(context, plan, family);
      return variants.ok ? ok({ ...shared, provider: 'local', weights: [], styles: [], subsets: [], variants: variants.value }) : variants;
    }
    case 'google-link':
    case 'fontsource-package': {
      const text = context.readText(file);
      if (text === undefined) {
        return refuse('not-found');
      }
      const axes = kind === 'google-link' ? googleAxes(text.replaceAll('&amp;', '&'), family) : fontsourceWeights(text, family);
      return ok({
        ...shared,
        provider: kind === 'google-link' ? 'google' : 'fontsource',
        weights: axes.weights,
        styles: axes.italic ? ['normal', 'italic'] : ['normal'],
        subsets: ['latin'],
        variants: [],
      });
    }
    case 'loose-file':
    case 'tailwind-theme':
      return refuse('set-in-code');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** Role variables whose value names the family first (`"Inter", sans-serif`), each pointed at the new variable. */
function connectRoles(context: ChangeContext, plan: ChangeBuilder, family: string, cssVariable: string): void {
  for (const declaration of context.scan.css.fontDeclarations) {
    const role = context.state.roles.find((each) => each.variable === declaration.variable);
    if (role === undefined || !role.editable || firstFamily(declaration.value)?.toLowerCase() !== family.toLowerCase()) {
      continue;
    }
    const text = context.readText(declaration.file);
    const edited = text === undefined ? undefined : connectRole(declaration.file, text, declaration.variable, cssVariable);
    if (text !== undefined && edited !== undefined && edited.kind === 'written' && !plan.changes.some((change) => change.file === declaration.file)) {
      plan.text('edit-css', declaration.file, text, edited.text, edited);
    }
  }
}

export function planMigration(context: ChangeContext, request: Migrate): Result<ChangePlan, FontError> {
  const { state } = context;
  if (state.block !== undefined) {
    return refuse('blocked');
  }
  if (state.revision !== request.revision) {
    return refuse('changed');
  }
  const setup = state.other.find(
    (each) => each.kind === request.setup.kind && each.file === request.setup.file && each.family?.toLowerCase() === request.setup.family.toLowerCase(),
  );
  if (setup === undefined || !setup.movable) {
    return refuse('set-in-code');
  }
  const cssVariable = variableFor(context, request.setup.family);
  if (cssVariable === undefined) {
    return refuse('variable-taken');
  }
  const plan = new ChangeBuilder();
  const entry = entryFor(context, plan, request, cssVariable);
  if (!entry.ok) {
    return entry;
  }
  const configFile = context.configFile;
  const configText = configFile === undefined ? undefined : context.readText(configFile);
  if (configFile === undefined || configText === undefined) {
    return refuse('not-found');
  }
  const appended = appendFont(configText, entry.value);
  if (appended.kind === 'refused') {
    return refuse(appended.reason === 'taken' ? 'variable-taken' : 'unusual-config');
  }
  plan.text('edit-config', configFile, configText, appended.text, { added: appended.added, removed: '' });
  if (request.head !== undefined) {
    if (!state.heads.some((head) => head.file === request.head)) {
      return refuse('invalid');
    }
    const headText = context.readText(request.head);
    const tagged = headText === undefined ? undefined : addFontTag(headText, { cssVariable, preload: false });
    if (headText === undefined || tagged === undefined || tagged.kind === 'refused') {
      return refuse('unusual-head');
    }
    plan.text('edit-head', request.head, headText, tagged.text, { added: tagged.added, removed: '' });
  }
  if (request.connectRoles) {
    connectRoles(context, plan, request.setup.family, cssVariable);
  }
  plan.note({ kind: 'old-setup-stays', subject: request.setup.family, file: request.setup.file, line: undefined });
  const views: readonly FontChangeView[] = plan.views;
  assert(
    views.some((view) => view.kind === 'edit-config'),
    'A move always adds the family to astro.config',
  );
  return plan.done();
}
