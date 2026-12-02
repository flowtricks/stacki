// A font setup turned into the files it writes: uploaded files into the project's fonts folder (an identical
// file already there is reused), one entry appended to astro.config's `fonts` list, and a `<Font>` tag in the
// chosen head component. Which files those are follows from the project; the request only chooses among what
// the description offered. The same plan is shown to the person first and then written.
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { slugOf } from '../../../shared/properties/fonts/fontNames';
import type { FontChangeView, FontError, FontSetupRequest, FontsState, UploadFace } from '../../../shared/properties/fonts/fontsContract';
import { appendFont, type FontEntry, type FontEntryVariant } from '../astroConfig/configFonts';
import { addFontTag } from './fontHead';
import type { FontFileOnDisk } from './fontScan';
import type { StagedFont } from './fontStaging';
import type { FontFileChange } from './fontStore';

export interface SetupContext {
  readonly state: FontsState;
  readonly configFile: string | undefined;
  readonly readText: (file: string) => string | undefined;
  /** Whether anything is at a project path. */
  readonly exists: (file: string) => boolean;
  readonly staged: (face: UploadFace) => StagedFont | undefined;
  readonly fontFiles: readonly FontFileOnDisk[];
  /** The project file holding these exact bytes, when there is one. */
  readonly existing: (font: StagedFont) => string | undefined;
}

export interface SetupPlan {
  readonly changes: readonly FontFileChange[];
  readonly views: readonly FontChangeView[];
}

const refuse = (code: FontError['code']): Result<never, FontError> => err({ code });

function weightLabel(weight: string): string {
  return weight.replace(' ', '-');
}

// Each face's file: reused when the project already holds its bytes, else a new name in the fonts folder
// that nothing uses yet.
export function uploadFiles(
  context: SetupContext,
  request: Pick<FontSetupRequest, 'family'>,
  faces: readonly UploadFace[],
): Result<{ readonly variants: FontEntryVariant[]; readonly added: FontFileChange[] }, FontError> {
  const keys = new Set(faces.map((face) => `${face.weight}/${face.style}`));
  if (keys.size !== faces.length) {
    return refuse('invalid');
  }
  const taken = new Set(context.fontFiles.map((each) => each.file));
  const variants: FontEntryVariant[] = [];
  const added: FontFileChange[] = [];
  const slug = slugOf(request.family) ?? 'font';
  for (const face of faces) {
    const font = context.staged(face);
    if (font === undefined) {
      return refuse('staged-gone');
    }
    const reused = context.existing(font);
    if (reused !== undefined) {
      variants.push({ weight: face.weight, style: face.style, file: reused });
      continue;
    }
    const stem = `${slug}-${weightLabel(face.weight)}${face.style === 'italic' ? '-italic' : ''}`;
    let file: string | undefined;
    for (let attempt = 1; attempt <= 20 && file === undefined; attempt += 1) {
      const candidate = path.posix.join(context.state.folder, `${stem}${attempt === 1 ? '' : `-${attempt}`}.${font.format}`);
      if (!taken.has(candidate) && !context.exists(candidate)) {
        file = candidate;
      }
    }
    if (file === undefined) {
      return refuse('exists');
    }
    taken.add(file);
    variants.push({ weight: face.weight, style: face.style, file });
    added.push({ kind: 'binary', file, bytes: font.bytes, digest: font.digest });
  }
  return ok({ variants, added });
}

export function entryOf(request: Pick<FontSetupRequest, 'family' | 'cssVariable' | 'fallback' | 'source'>, variants: readonly FontEntryVariant[]): FontEntry {
  const shared = { name: request.family, cssVariable: request.cssVariable, fallbacks: [request.fallback] };
  if (request.source.kind === 'upload') {
    return { ...shared, provider: 'local', weights: [], styles: [], subsets: [], variants };
  }
  const { provider, weights, italic, subsets } = request.source;
  const ordered = [...new Set(weights)].sort((first, second) => first - second);
  return { ...shared, provider, weights: ordered, styles: italic ? ['normal', 'italic'] : ['normal'], subsets: [...new Set(subsets)], variants: [] };
}

export function planFontSetup(context: SetupContext, request: FontSetupRequest): Result<SetupPlan, FontError> {
  const { state } = context;
  if (state.block !== undefined) {
    return refuse('blocked');
  }
  if (state.revision !== request.revision) {
    return refuse('changed');
  }
  if (state.families.some((family) => family.kind === 'family' && family.cssVariable === request.cssVariable)) {
    return refuse('variable-taken');
  }
  if (request.head !== undefined && !state.heads.some((head) => head.file === request.head)) {
    return refuse('invalid');
  }
  const files = request.source.kind === 'upload' ? uploadFiles(context, request, request.source.faces) : ok({ variants: [], added: [] });
  if (!files.ok) {
    return files;
  }
  const configFile = context.configFile;
  const configText = configFile === undefined ? undefined : context.readText(configFile);
  if (configFile === undefined || configText === undefined) {
    return refuse('not-found');
  }
  const appended = appendFont(configText, entryOf(request, files.value.variants));
  if (appended.kind === 'refused') {
    return refuse(appended.reason === 'taken' ? 'variable-taken' : 'unusual-config');
  }
  const changes: FontFileChange[] = [...files.value.added, { kind: 'text', file: configFile, before: configText, after: appended.text }];
  const views: FontChangeView[] = [
    ...files.value.added.map((change): FontChangeView => ({ kind: 'add-file', file: change.file, added: undefined, removed: undefined })),
    { kind: 'edit-config', file: configFile, added: appended.added, removed: undefined },
  ];
  if (request.head !== undefined) {
    const headText = context.readText(request.head);
    const tag = { cssVariable: request.cssVariable, preload: request.preload };
    const edited = headText === undefined ? undefined : addFontTag(headText, tag);
    if (headText === undefined || edited === undefined || edited.kind === 'refused') {
      return refuse('unusual-head');
    }
    changes.push({ kind: 'text', file: request.head, before: headText, after: edited.text });
    views.push({ kind: 'edit-head', file: request.head, added: edited.added, removed: undefined });
  }
  assert(views.length === changes.length, 'Every change is shown');
  assert(changes.filter((change) => change.kind === 'text').length <= 2, 'A setup edits the config and at most one head');
  return ok({ changes, views });
}
