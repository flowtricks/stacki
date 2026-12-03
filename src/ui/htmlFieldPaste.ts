// What a rich text field's paste may bring in, by what the field's text is kept as:
//
//   Markdown (a body's file)   tables as Markdown tables; images saved under src/ and written relative to the entry,
//                              which Astro optimizes.
//   rich text in a component   tables as HTML; images saved under src/ and written as their paths, which the page
//                              turns into imports.
//   HTML kept as text          (a prop's string, a data file's field) tables as HTML; images saved under public/ and
//                              written as the addresses the site serves, which work once built and are not optimized.
//   a CMS's own blocks         tables as lines; no images.
import { useCallback, useMemo, useRef, useState } from 'react';
import { assert } from '../../shared/core/assert';
import type { PreparedImages } from '../../shared/ipc/pasteImagePrepare';
import type { settlePendingImage } from '../../shared/page/paste/pendingImages';
import type { RichPasteTarget } from '../../shared/page/richPaste';
import type { PasteImageUse } from '../../shared/properties/pasteImport';
import type { Translator } from '../lib/i18n/localeContext';
import { sourceCandidates } from './AssetThumb';
import { useAssetEntries } from './AssetField';
import { assetValueFor } from './assetPath';
import type { RichImages } from './HtmlImages';
import { pastedMarkdownHTML } from '../../shared/page/paste/pasteMarkdown';
import { reportPastedImagesFailed, savePastedImages } from './pastedImages';
import { usePasteImportProject } from './pasteImportSlot';
import { imageEntryOf, imageResolver, markdownImageAddress, showWrittenImage, type ResolveImage } from './richTextImages';

/** `html`: HTML kept as text, even in an editor that writes a page's content as nodes elsewhere. */
export type PasteAs = 'html' | 'markdown' | 'portable';

interface ImagePlan {
  readonly use: PasteImageUse;
  /** The address a saved file is written with; undefined when it cannot be written here. */
  readonly address: (path: string) => string | undefined;
  readonly keep: (address: string) => string | undefined;
}

export interface FieldPaste {
  readonly pasteAs: PasteAs | undefined;
  /** Where this field's images go; undefined when none can be saved here. */
  readonly plan: ImagePlan | undefined;
  /** An address the field keeps: an image the project already holds. */
  readonly keep: (address: string) => string | undefined;
  /** How the field shows project images while they are edited. */
  readonly resolve: ResolveImage | undefined;
  /** The field is in use: its project's images are read, to be shown and recognized. */
  readonly use: () => void;
  /** Begins work on `host`'s content; the answer says whether that content is still the one being edited. */
  readonly session: (host: Element) => () => boolean;
  /** The content was replaced: work begun on it is over. */
  readonly reset: () => void;
}

export function useFieldPaste(field: {
  readonly value: string;
  readonly images: RichImages | undefined;
  readonly pasteAs: PasteAs | undefined;
  readonly media: boolean;
}): FieldPaste {
  const { images, pasteAs, media } = field;
  const project = usePasteImportProject();
  const [used, setUsed] = useState(false);
  // HTML kept as text names files by their addresses: they are shown from the project, read only once the field needs it.
  const plain = images === undefined && (pasteAs === undefined || pasteAs === 'html');
  const entries = useAssetEntries(plain && (used || /<img\b/i.test(field.value)) ? project : undefined);
  const resolve = useMemo(
    () =>
      images !== undefined
        ? images.resolve
        : plain && project !== undefined
          ? imageResolver('', entries, (entry) => sourceCandidates(entry.abs)[0])
          : undefined,
    [images, plain, project, entries],
  );
  const generation = useRef(0);
  const use = useCallback(() => setUsed(true), []);
  const reset = useCallback(() => {
    generation.current += 1;
  }, []);
  const session = useCallback((host: Element) => {
    const begun = generation.current;
    return () => generation.current === begun && host.isConnected;
  }, []);
  const keep = (address: string): string | undefined => {
    if (pasteAs === 'portable') {
      return undefined;
    }
    if (images !== undefined) {
      return images.relOf(address) === '' ? undefined : address;
    }
    const entry = imageEntryOf(address, '', entries);
    // In HTML kept as text only what the site serves as it is stays right once built.
    return entry !== undefined && ((media && pasteAs === undefined) || entry.rel.startsWith('public/')) ? address : undefined;
  };
  return { pasteAs, plan: project === undefined ? undefined : planOf({ images, pasteAs, media, keep }), keep, resolve, use, session, reset };
}

function planOf(field: {
  readonly images: RichImages | undefined;
  readonly pasteAs: PasteAs | undefined;
  readonly media: boolean;
  readonly keep: ImagePlan['keep'];
}): ImagePlan | undefined {
  const { images, pasteAs, media, keep } = field;
  if (images !== undefined) {
    return {
      use: 'optimized',
      keep,
      address: (path) => {
        const written = markdownImageAddress(path, images.folder);
        return written.ok ? written.value : undefined;
      },
    };
  }
  // Markdown that is no project file, and a CMS's own blocks, hold no new images.
  if (pasteAs === 'markdown' || pasteAs === 'portable') {
    return undefined;
  }
  return { use: media && pasteAs === undefined ? 'optimized' : 'served', keep, address: (path) => assetValueFor(path) };
}

/** The parts of a paste's target that the field's kind decides. */
export function pasteSurface(pasting: FieldPaste): Pick<RichPasteTarget, 'tables' | 'markdown' | 'images' | 'markdownHTML'> {
  const portable = pasting.pasteAs === 'portable';
  return {
    tables: portable ? 'lines' : pasting.pasteAs === 'markdown' ? 'gfm' : 'html',
    markdown: pasting.pasteAs === 'markdown',
    images: portable ? undefined : { saves: pasting.plan !== undefined, keep: pasting.keep },
    markdownHTML: pastedMarkdownHTML,
  };
}

/**
 * Saves a paste's pending images and fills their placeholders. An editor closed or turned to other content meanwhile
 * takes none of them: nothing of them was written, and they are reported with the rest that could not be brought in.
 */
export async function bringPastedImages(job: {
  readonly pasting: FieldPaste;
  /** The batch of the paste's pending images that starts at `from`, in the order of `elements`. */
  readonly prepare: (from: number) => Promise<PreparedImages>;
  readonly dropped: number;
  /** Each placeholder by its token. */
  readonly elements: ReadonlyMap<string, HTMLImageElement | undefined>;
  readonly settle: typeof settlePendingImage;
  readonly live: () => boolean;
  readonly changed: () => void;
  readonly translate: Translator;
}): Promise<void> {
  const total = job.elements.size;
  const { plan, resolve } = job.pasting;
  if (total === 0 || plan === undefined) {
    assert(total === 0, 'A placeholder is only made where its image can be saved');
    reportPastedImagesFailed(job.dropped, job.translate);
    return;
  }
  // A batch at a time, each saved before the next is read: a paste of any number of images holds one batch's bytes.
  const saved = new Map<string, string>();
  for (let from = 0; from < total && job.live();) {
    const prepared = await job.prepare(from);
    assert(prepared.next > from, 'Every batch of images moves on');
    from = prepared.next;
    if (job.live()) {
      for (const [token, path] of await savePastedImages(plan.use, prepared.images)) {
        saved.set(token, path);
      }
    }
  }
  const live = job.live();
  let failed = 0;
  for (const [token, element] of job.elements) {
    const path = saved.get(token);
    const address = path === undefined ? undefined : plan.address(path);
    failed += address === undefined || element === undefined ? 1 : 0;
    if (element !== undefined) {
      job.settle(element, address, resolve === undefined ? undefined : (image, written) => showWrittenImage(image, written, resolve));
    }
  }
  if (live) {
    job.changed();
  }
  reportPastedImagesFailed(job.dropped + (live ? failed : total), job.translate);
}
