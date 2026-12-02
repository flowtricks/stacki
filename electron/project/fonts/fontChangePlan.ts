// A change to a font already set up (fontChanges.ts), turned into the files it writes and the notes the review
// shows: the astro.config entry edited in place (configFontEdit.ts), the font's variable renamed across the site
// (fontVariableRename.ts), `<Font>` tags added or taken out
// (fontHead.ts), a role variable pointed at the font (fontRoles.ts), new font files from staged uploads, and
// font files deleted only when asked and when nothing else names them. Styles that still name a removed font, and
// weights the site uses that a change takes away, are listed as notes: they are the person's CSS and stay as
// they are. The same plan is shown first and then written; this module never touches a file.
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { FontChangeRequest } from '../../../shared/properties/fonts/fontChanges';
import { ADVANCED_KEYS, advancedKeysFor } from '../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontChangeView, FontError, FontFamilyView, FontNote } from '../../../shared/properties/fonts/fontsContract';
import { editFontEntry, type EntryEdit } from '../astroConfig/configFontEdit';
import type { FontEntryVariant } from '../astroConfig/configFonts';
import { addFontTag, removeFontTags } from './fontHead';
import { connectRole, declareRole } from './fontRoles';
import type { FontScan } from './fontScan';
import { entryOf, uploadFiles, type SetupContext } from './fontSetup';
import { bytesDigest } from './fontStaging';
import { renameVariableFiles, takenVariables } from './fontVariableRename';
import { sourceFile } from './fontState';
import type { FontFileChange } from './fontStore';

export interface ChangeContext extends SetupContext {
  readonly scan: FontScan;
  /** A project file's bytes, within the upload limit; undefined when it cannot be read. */
  readonly readBytes: (file: string) => Uint8Array | undefined;
}

export interface ChangePlan {
  readonly changes: readonly FontFileChange[];
  readonly views: readonly FontChangeView[];
  readonly notes: readonly FontNote[];
}

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

const refuse = (code: FontError['code']): Result<never, FontError> => err({ code });

/** The plan being built: changes and their views in step, notes beside them. */
class Builder {
  readonly changes: FontFileChange[] = [];
  readonly views: FontChangeView[] = [];
  readonly notes: FontNote[] = [];

  text(kind: FontChangeView['kind'], file: string, before: string, after: string, shown: { readonly added: string; readonly removed: string }): void {
    this.changes.push({ kind: 'text', file, before, after });
    this.views.push({ kind, file, added: shown.added.length === 0 ? undefined : shown.added, removed: shown.removed.length === 0 ? undefined : shown.removed });
  }

  note(note: Omit<FontNote, 'count'> & { readonly count?: number }): void {
    if (this.notes.length < FONT_LIMITS.notesMax) {
      this.notes.push({ ...note, count: note.count ?? 1 });
    }
  }

  done(): Result<ChangePlan, FontError> {
    assert(this.views.length === this.changes.length, 'Every change is shown');
    if (this.changes.length === 0 || this.changes.length > FONT_LIMITS.changesMax) {
      return refuse('invalid');
    }
    return ok({ changes: this.changes, views: this.views, notes: this.notes });
  }
}

function familyOf(context: ChangeContext, cssVariable: string): Family | undefined {
  const found = context.state.families.filter((family): family is Family => family.kind === 'family' && family.cssVariable === cssVariable);
  return found.length === 1 ? found[0] : undefined;
}

function editConfig(context: ChangeContext, plan: Builder, cssVariable: string, edit: EntryEdit): Result<void, FontError> {
  const file = context.configFile;
  const text = file === undefined ? undefined : context.readText(file);
  if (file === undefined || text === undefined) {
    return refuse('not-found');
  }
  const written = editFontEntry(text, cssVariable, edit);
  if (written.kind === 'refused') {
    return refuse('unusual-config');
  }
  plan.text('edit-config', file, text, written.text, written);
  return ok(undefined);
}

/** The project files a local font's faces name. */
function filesOf(family: Family): readonly string[] {
  return [...new Set(family.faces.map((face) => face.file))];
}

/** Files named anywhere else: another configured font, or an `@font-face` rule (by file name, as browsers resolve them). */
function namedElsewhere(context: ChangeContext, cssVariable: string): ReadonlySet<string> {
  const other = context.state.families.flatMap((family) => (family.kind === 'family' && family.cssVariable !== cssVariable ? filesOf(family) : []));
  const faces = context.scan.css.fontFaces.flatMap((face) => face.sources.map((source) => path.posix.basename(source.split(/[?#]/)[0] ?? '')));
  return new Set([...other, ...faces.map((name) => `basename:${name}`)]);
}

/** Deletes font files when asked and nothing else names them; the rest are noted as kept. */
function deleteFiles(context: ChangeContext, plan: Builder, cssVariable: string, files: readonly string[]): Result<void, FontError> {
  const elsewhere = namedElsewhere(context, cssVariable);
  const onDisk = new Set(context.fontFiles.map((each) => each.file));
  let bytesTotal = 0;
  for (const file of files.slice(0, FONT_LIMITS.deletedFilesMax)) {
    const shared = elsewhere.has(file) || elsewhere.has(`basename:${path.posix.basename(file)}`);
    const bytes = !shared && onDisk.has(file) ? context.readBytes(file) : undefined;
    if (bytes === undefined || bytesTotal + bytes.length > FONT_LIMITS.deletedBytesMax) {
      plan.note({ kind: 'file-kept', subject: file, file, line: undefined });
      continue;
    }
    bytesTotal += bytes.length;
    plan.changes.push({ kind: 'delete', file, bytes, digest: bytesDigest(bytes) });
    plan.views.push({ kind: 'remove-file', file, added: undefined, removed: undefined });
  }
  return ok(undefined);
}

/** Notes for weights and italic the site uses that a change takes away. */
function noteLostWeights(context: ChangeContext, plan: Builder, lost: { readonly weights: readonly number[]; readonly italic: boolean }): void {
  for (const weight of lost.weights) {
    const used = context.state.weightUses.find((each) => each.weight === weight);
    if (used !== undefined) {
      plan.note({ kind: 'weight-in-use', subject: String(weight), file: undefined, line: undefined, count: used.uses });
    }
  }
  if (lost.italic && context.state.italicUses > 0) {
    plan.note({ kind: 'italic-in-use', subject: 'italic', file: undefined, line: undefined, count: context.state.italicUses });
  }
}

function noteStyleUses(context: ChangeContext, plan: Builder, family: Family): void {
  for (const use of family.uses) {
    if (use.kind === 'css') {
      plan.note({ kind: 'css-use', subject: family.cssVariable, file: use.file, line: use.line });
    }
  }
  for (const named of context.scan.css.families) {
    if (named.family.toLowerCase() === family.name.toLowerCase()) {
      plan.note({ kind: 'css-use', subject: family.name, file: named.file, line: named.line });
    }
  }
}

/** A local font's faces as config variants, each with its project file. */
function variantsOf(family: Family): readonly FontEntryVariant[] | undefined {
  const variants: FontEntryVariant[] = [];
  for (const face of family.faces) {
    if (face.weight === undefined || face.style === undefined || sourceFile(`./${face.file}`) === undefined) {
      return undefined;
    }
    variants.push({ weight: face.weight, style: face.style, file: face.file });
  }
  return variants;
}

function weightNumbers(weight: string): readonly number[] {
  return weight.split(' ').map(Number);
}

function planFaces(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'faces' }>,
): Result<void, FontError> {
  if (family.provider !== 'local') {
    return refuse('invalid');
  }
  const current = variantsOf(family);
  if (current === undefined || request.remove.some((file) => !current.some((variant) => variant.file === file))) {
    return refuse('unusual-config');
  }
  const kept = current.filter((variant) => !request.remove.includes(variant.file));
  const added = uploadFiles(context, { family: family.name }, request.add);
  if (!added.ok) {
    return added;
  }
  const variants = [...kept, ...added.value.variants];
  if (variants.length === 0) {
    return refuse('last-weight');
  }
  if (new Set(variants.map((variant) => `${variant.weight}/${variant.style}`)).size !== variants.length) {
    return refuse('invalid');
  }
  plan.changes.push(...added.value.added);
  plan.views.push(...added.value.added.map((change): FontChangeView => ({ kind: 'add-file', file: change.file, added: undefined, removed: undefined })));
  const edited = editConfig(context, plan, family.cssVariable, { kind: 'variants', variants });
  if (!edited.ok) {
    return edited;
  }
  const left = new Set(variants.flatMap((variant) => weightNumbers(variant.weight)));
  const removed = current.filter((variant) => request.remove.includes(variant.file));
  noteLostWeights(context, plan, {
    weights: removed.flatMap((variant) => weightNumbers(variant.weight)).filter((weight) => !left.has(weight)),
    italic: removed.some((variant) => variant.style === 'italic') && !variants.some((variant) => variant.style === 'italic'),
  });
  return request.deleteFiles ? deleteFiles(context, plan, family.cssVariable, request.remove) : ok(undefined);
}

function planStyles(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'styles' }>,
): Result<void, FontError> {
  if (family.provider === 'local' || family.provider === 'other') {
    return refuse('invalid');
  }
  const weights = [...request.weights].sort((first, second) => first - second);
  assert(weights.length > 0, 'A font keeps at least one weight');
  const styles = request.italic ? ['normal', 'italic'] : ['normal'];
  const edited = editConfig(context, plan, family.cssVariable, { kind: 'styles', weights, styles });
  if (!edited.ok) {
    return edited;
  }
  // Astro loads weight 400 when none is written: that is what a font without `weights` has now.
  const before = (family.weights ?? ['400']).flatMap((weight) => weightNumbers(weight));
  const hadItalic = family.styles === undefined || family.styles.includes('italic');
  noteLostWeights(context, plan, { weights: before.filter((weight) => !weights.includes(weight)), italic: hadItalic && !request.italic });
  return ok(undefined);
}

function planReplace(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'replace' }>,
): Result<void, FontError> {
  const uploaded = request.source.kind === 'upload' ? uploadFiles(context, request, request.source.faces) : ok({ variants: [], added: [] });
  if (!uploaded.ok) {
    return uploaded;
  }
  plan.changes.push(...uploaded.value.added);
  plan.views.push(...uploaded.value.added.map((change): FontChangeView => ({ kind: 'add-file', file: change.file, added: undefined, removed: undefined })));
  const entry = entryOf({ ...request, cssVariable: family.cssVariable }, uploaded.value.variants);
  const edited = editConfig(context, plan, family.cssVariable, { kind: 'replace', entry });
  if (!edited.ok) {
    return edited;
  }
  const reused = new Set(uploaded.value.variants.map((variant) => variant.file));
  const old = family.provider === 'local' ? filesOf(family).filter((file) => !reused.has(file)) : [];
  if (request.deleteFiles) {
    return deleteFiles(context, plan, family.cssVariable, old);
  }
  return ok(undefined);
}

function planRemove(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'remove' }>,
): Result<void, FontError> {
  const edited = editConfig(context, plan, family.cssVariable, { kind: 'remove' });
  if (!edited.ok) {
    return edited;
  }
  const tagFiles = [...new Set(context.scan.tags.filter((tag) => tag.cssVariable === family.cssVariable).map((tag) => tag.file))];
  for (const file of tagFiles) {
    const text = context.readText(file);
    const removed = text === undefined ? undefined : removeFontTags(text, family.cssVariable);
    if (text === undefined || removed === undefined || removed.kind === 'refused') {
      return refuse('unusual-head');
    }
    plan.text('edit-head', file, text, removed.text, { added: '', removed: removed.added });
  }
  noteStyleUses(context, plan, family);
  for (const role of context.state.roles) {
    if (role.target === family.cssVariable) {
      plan.note({ kind: 'css-use', subject: role.variable, file: role.file, line: role.line });
    }
  }
  return request.deleteFiles && family.provider === 'local' ? deleteFiles(context, plan, family.cssVariable, filesOf(family)) : ok(undefined);
}

function planConnect(context: ChangeContext, plan: Builder, request: Extract<FontChangeRequest, { readonly kind: 'connect' }>): Result<void, FontError> {
  const role = context.state.roles.find((each) => each.variable === request.role);
  if (role === undefined) {
    return refuse('invalid');
  }
  if (!role.editable) {
    return refuse('set-in-code');
  }
  const file = role.file ?? context.scan.css.fontVariables.find((use) => use.variable === role.variable && use.file.endsWith('.css'))?.file;
  const text = file === undefined ? undefined : context.readText(file);
  if (file === undefined || text === undefined) {
    return refuse('set-in-code');
  }
  const edited = role.file === undefined ? declareRole(text, role.variable, request.cssVariable) : connectRole(file, text, role.variable, request.cssVariable);
  if (edited.kind === 'refused') {
    return refuse('set-in-code');
  }
  plan.text('edit-css', file, text, edited.text, edited);
  return ok(undefined);
}

/**
 * A new main variable: the astro.config entry's `cssVariable`, then every `<Font>` tag and `var()` that names the
 * old one (fontVariableRename.ts). Refused whole when the new name is taken anywhere in the project, so a rename
 * can never make two things answer to one variable.
 */
function planVariable(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'variable' }>,
): Result<void, FontError> {
  assert(request.cssVariable === family.cssVariable, 'The renamed font is the one asked for');
  const taken = takenVariables(
    context.scan,
    context.state.roles.map((role) => role.variable),
  );
  if (taken.has(request.to) || context.state.families.some((each) => each.kind === 'family' && each.cssVariable === request.to)) {
    return refuse('variable-taken');
  }
  const edited = editConfig(context, plan, family.cssVariable, { kind: 'variable', cssVariable: request.to });
  if (!edited.ok) {
    return edited;
  }
  const files = context.scan.variableFiles.get(family.cssVariable) ?? [];
  const renamed = renameVariableFiles(
    files.filter((file) => file !== context.configFile),
    { from: family.cssVariable, to: request.to },
    context.readText,
  );
  if (!renamed.ok) {
    return renamed;
  }
  for (const file of renamed.value) {
    plan.text(file.kind, file.file, file.before, file.after, file);
  }
  assert(plan.changes.length === renamed.value.length + 1, 'The config and each renamed file are one change each');
  return ok(undefined);
}

function planAdvanced(
  context: ChangeContext,
  plan: Builder,
  family: Family,
  request: Extract<FontChangeRequest, { readonly kind: 'advanced' }>,
): Result<void, FontError> {
  // One setting, or a group's settings reset together: every key checked first, then the edits applied one after
  // another to the same text and written as one change of the config, so the review and the undo step are one.
  const edits = [request.edit, ...(request.also ?? [])];
  assert(edits.length <= ADVANCED_KEYS.length, 'A step changes each advanced setting at most once');
  for (const edit of edits) {
    if (!advancedKeysFor(family.provider).includes(edit.key)) {
      return refuse('invalid');
    }
    if (family.advanced[edit.key].kind === 'code') {
      return refuse('set-in-code');
    }
  }
  assert(family.provider !== 'other', 'A provider Stacki cannot name has no advanced settings offered');
  if (edits.length === 1) {
    return editConfig(context, plan, family.cssVariable, { kind: 'advanced', edit: request.edit });
  }
  const file = context.configFile;
  const text = file === undefined ? undefined : context.readText(file);
  if (file === undefined || text === undefined) {
    return refuse('not-found');
  }
  let current = text;
  let added = '';
  let removed: string | undefined;
  for (const edit of edits) {
    const written = editFontEntry(current, family.cssVariable, { kind: 'advanced', edit });
    if (written.kind === 'refused') {
      return refuse('unusual-config');
    }
    current = written.text;
    added = written.added;
    removed ??= written.removed;
  }
  assert(current !== text, 'A group reset changes the config');
  plan.text('edit-config', file, text, current, { added, removed: removed ?? '' });
  return ok(undefined);
}

function planTag(context: ChangeContext, plan: Builder, family: Family, head: string): Result<void, FontError> {
  if (!context.state.heads.some((each) => each.file === head)) {
    return refuse('invalid');
  }
  const text = context.readText(head);
  const edited = text === undefined ? undefined : addFontTag(text, { cssVariable: family.cssVariable, preload: false });
  if (text === undefined || edited === undefined || edited.kind === 'refused') {
    return refuse('unusual-head');
  }
  plan.text('edit-head', head, text, edited.text, { added: edited.added, removed: '' });
  return ok(undefined);
}

export function planFontChange(context: ChangeContext, request: Exclude<FontChangeRequest, { readonly kind: 'migrate' }>): Result<ChangePlan, FontError> {
  if (context.state.block !== undefined) {
    return refuse('blocked');
  }
  if (context.state.revision !== request.revision) {
    return refuse('changed');
  }
  const family = familyOf(context, request.cssVariable);
  if (family === undefined) {
    return refuse('not-found');
  }
  const plan = new Builder();
  let planned: Result<void, FontError>;
  switch (request.kind) {
    case 'rename':
      // Online families are named by the provider: their name is what identifies them, so it stays.
      planned = family.provider === 'local' ? editConfig(context, plan, family.cssVariable, { kind: 'rename', name: request.family }) : refuse('invalid');
      if (planned.ok) {
        noteStyleUses(context, plan, { ...family, uses: [] });
      }
      break;
    case 'variable':
      planned = planVariable(context, plan, family, request);
      break;
    case 'styles':
      planned = planStyles(context, plan, family, request);
      break;
    case 'faces':
      planned = planFaces(context, plan, family, request);
      break;
    case 'replace':
      planned = planReplace(context, plan, family, request);
      break;
    case 'remove':
      planned = planRemove(context, plan, family, request);
      break;
    case 'tag':
      planned = planTag(context, plan, family, request.head);
      break;
    case 'connect':
      planned = planConnect(context, plan, request);
      break;
    case 'advanced':
      planned = planAdvanced(context, plan, family, request);
      break;
    case 'entry-code':
      planned = editConfig(context, plan, family.cssVariable, { kind: 'entry-code', code: request.code });
      break;
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
  return planned.ok ? plan.done() : planned;
}

export { Builder as ChangeBuilder, editConfig as planConfigEdit };
