// The rendering changes the Page settings dialog makes, worked out from disk as text steps (before and after for
// every file) and never written here: Desktop writes them through the page settings store (one undo token), and the
// adapter's review shows exactly these texts before anything is written.
//
// A page's mode is one edit to the page file. Adding an adapter is one edit to astro.config plus the page's own
// edit, so the person's one choice is one step, undone together.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { described, type MessageKey } from '../../../shared/properties/i18n/messageRef';
import { ASTRO_CONFIG_FILES } from '../../../shared/properties/astroSourceDirectory';
import { ADAPTER_PACKAGES, type ProjectRendering, type RenderingAdapter, type RenderingMode } from '../../../shared/properties/pageRendering';
import { readRenameText } from '../pageRenameInventory';
import { NO_FOLDERS, type RelocationStep } from '../pageRelocationWrite';
import { hasStaticPaths, setPrerender } from './pagePrerender';
import { addAdapter, readProjectRendering } from './renderingConfig';

export interface RenderingText {
  /** Project-relative and `/`-separated. */
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

/** The config Astro loads, project-relative, and its text; undefined when the project has none. */
export function readRenderingConfig(root: string): { readonly file: string; readonly text: string } | undefined {
  for (const file of ASTRO_CONFIG_FILES) {
    const full = path.join(root, file);
    if (fs.existsSync(full)) {
      return { file, text: fs.readFileSync(full, 'utf8') };
    }
  }
  return undefined;
}

export function projectRenderingAt(root: string): ProjectRendering {
  return readProjectRendering(readRenderingConfig(root)?.text);
}

function refused(key: MessageKey, code: string, params?: Readonly<Record<string, string>>): Result<never> {
  return err({ code, ...described(key, params) });
}

// The page's own edit for `mode`, read from disk; every refusal says why in the person's language.
function pageText(root: string, page: string, mode: RenderingMode, project: ProjectRendering): Result<RenderingText> {
  if (!page.toLowerCase().endsWith('.astro')) {
    return refused('pages.rendering.error.notAstro', 'not-astro');
  }
  const file = 'src/pages/' + page;
  if (!fs.existsSync(path.join(root, ...file.split('/')))) {
    return refused('pages.rename.error.missing', 'missing');
  }
  const read = readRenameText(root, file);
  if (read === undefined) {
    return refused('pages.settings.error.notText', 'encoding', { file });
  }
  if (mode === 'static' && page.includes('[') && !hasStaticPaths(read.source)) {
    return refused('pages.rendering.error.needsPaths', 'needs-paths');
  }
  const next = setPrerender(read.source, mode, project);
  if (!next.ok) {
    return refused('pages.rendering.error.code', 'code');
  }
  return ok({ file, before: read.source, after: next.value });
}

/** Choosing `mode` for a page whose project already has what that mode needs: one edit to the page file. */
export function pageModeStep(root: string, page: string, mode: RenderingMode): Result<RelocationStep> {
  assert(path.isAbsolute(root), 'A rendering change writes under an absolute project root');
  const project = projectRenderingAt(root);
  if (mode === 'server') {
    if (project.adapter === 'none') {
      return refused('pages.rendering.error.needsAdapter', 'needs-adapter');
    }
    if (project.adapter === 'code') {
      return refused('pages.rendering.adapterCode', 'adapter-code');
    }
  }
  const text = pageText(root, page, mode, project);
  if (!text.ok) {
    return text;
  }
  if (text.value.after === text.value.before) {
    return refused('pages.rendering.error.unchanged', 'unchanged');
  }
  return ok({ root, texts: [text.value], files: [], folders: NO_FOLDERS });
}

/** Adding `adapter` to astro.config and building the page on each visit: the texts the review shows, then writes. */
export function adapterTexts(root: string, page: string, adapter: RenderingAdapter): Result<readonly RenderingText[]> {
  assert(path.isAbsolute(root), 'An adapter is added under an absolute project root');
  const config = readRenderingConfig(root);
  if (config === undefined) {
    return refused('pages.rendering.error.noConfig', 'no-config');
  }
  const project = readProjectRendering(config.text);
  if (project.adapter !== 'none') {
    return refused('pages.rendering.adapterCode', 'adapter-set');
  }
  const after = addAdapter(config.text, ADAPTER_PACKAGES[adapter]);
  if (after === undefined) {
    return refused('pages.rendering.error.configCode', 'config-code', { file: config.file });
  }
  // The page's edit is worked out against the config as it will be: the adapter changes nothing about the default.
  const pageEdit = pageText(root, page, 'server', readProjectRendering(after));
  if (!pageEdit.ok) {
    return pageEdit;
  }
  const texts: RenderingText[] = [{ file: config.file, before: config.text, after }];
  if (pageEdit.value.after !== pageEdit.value.before) {
    texts.push(pageEdit.value);
  }
  assert(texts.length <= 2, 'An adapter step changes the config and at most the one page');
  return ok(texts);
}

export function stepOf(root: string, texts: readonly RenderingText[]): RelocationStep {
  assert(texts.length > 0, 'A rendering step changes a file');
  return { root, texts, files: [], folders: NO_FOLDERS };
}
