// The one "format this text for this file" service every surface calls (docs/formatting.md, "The shared service"):
// the Files editor, the Code panel, the code windows, the Style panel's CSS area and the canvas's code popups. A fragment
// is wrapped so the formatter sees a whole file, the host formats it with the project's own formatter, and the answer
// is unwrapped. Every failure is a value; nothing here throws for an expected failure.
import { err, ok, type Result } from '../../../shared/core/result';
import { parseExplorerPath } from '../../../shared/ipc/fileExplorer';
import type { FormatError, FormatInfo } from '../../../shared/ipc/formatting';
import { infoFormats } from '../../../shared/ipc/formatting';
import { unwrapFragment, wrapFragment, type FormatFragment } from '../../../shared/properties/formatting/formatFragment';
import { extensionOf } from '../../../shared/properties/formatting/formatterRegistry';
import { formatProjectText } from '../../ipc/codeFormatBridge';
import type { ProjectFormatting } from './projectFormatting';

/** What an editor formats as: the project file it stands for and which part of a file its text is. */
export interface CodeFormatTarget {
  /** Project-relative, `/`-separated. */
  readonly path: string;
  readonly fragment: FormatFragment;
}

export interface CodeFormatRequest extends CodeFormatTarget {
  readonly projectPath: string;
  readonly text: string;
}

/** Why an editor cannot format now, for the disabled button's tooltip; undefined when it can. */
export type FormatBlocker =
  | { readonly kind: 'unhosted' }
  | { readonly kind: 'no-project' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'not-running'; readonly info: FormatInfo }
  | { readonly kind: 'unsupported'; readonly info: FormatInfo; readonly extension: string }
  /** An `.astro` file with Prettier but not its Astro plugin: Format offers to add it (astroSupport.tsx). */
  | { readonly kind: 'astro-support'; readonly info: FormatInfo };

/** The target a code field of `language` formats as when its host names no file: a snippet in the project root. */
export function snippetTarget(language: string | undefined): CodeFormatTarget {
  const extension = SNIPPET_EXTENSIONS[language ?? ''] ?? '.ts';
  return { path: `snippet${extension}`, fragment: 'file' };
}

const SNIPPET_EXTENSIONS: Readonly<Record<string, string>> = {
  astro: '.astro',
  css: '.css',
  html: '.html',
  javascript: '.ts',
  json: '.json',
  markdown: '.md',
  typescript: '.ts',
};

/** What stops `target` from being formatted in the project as it is now, or undefined. */
export function formatBlockerOf(state: ProjectFormatting, target: CodeFormatTarget): FormatBlocker | undefined {
  switch (state.kind) {
    case 'unhosted':
    case 'no-project':
    case 'reading':
    case 'failed':
      return { kind: state.kind };
    case 'ready': {
      if (state.info.resolved.kind === 'none') {
        return { kind: 'not-running', info: state.info };
      }
      const formatted = wrapFragment(target.fragment, target.path, '').path;
      if (!infoFormats(state.info, formatted)) {
        const extension = extensionOf(formatted);
        const astro = extension === '.astro' && state.info.prettierAstro !== undefined && state.info.prettierAstro !== 'ready';
        return astro ? { kind: 'astro-support', info: state.info } : { kind: 'unsupported', info: state.info, extension };
      }
      return undefined;
    }
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

/** `request.text` formatted with the project's formatter, or why it was not. */
export async function formatCode(request: CodeFormatRequest): Promise<Result<string, FormatError>> {
  const wrapped = wrapFragment(request.fragment, request.path, request.text);
  let path;
  try {
    path = parseExplorerPath(wrapped.path);
  } catch {
    return err({ code: 'unsupported' });
  }
  let reply;
  try {
    reply = await formatProjectText(request.projectPath, path, wrapped.text);
  } catch {
    // The host itself failed (the window is closing, the reply did not parse): the formatter could not answer.
    return err({ code: 'failed' });
  }
  if (!reply.ok) {
    return reply;
  }
  const unwrapped = unwrapFragment(request.fragment, request.text, reply.value.text);
  return unwrapped.ok ? ok(unwrapped.value) : err({ code: 'output-invalid' });
}
