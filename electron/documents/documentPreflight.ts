// The pre-flight gate of main's document actors (shared/engine/preflight.ts, docs/error-proofing.md):
// every candidate `.astro` file is parsed by the real parser and compared with the file before the
// edit, and a gesture that would ADD an error is refused before a byte is written. Typed code is
// advised, never blocked (the operation table says which is which).
//
// Cost: two parses per checked write at most, each memoised by checksum in a small cache (the base
// is usually the previous write's candidate), and one walk of the tree. The time of every pass is
// measured; a pass over the budget is logged so a slow file is seen, never silently paid for.
//
// First of all, for every operation and every page format, the page-wipe guard
// (shared/engine/pageWipe.ts): a write that would leave a sizeable page all but empty is refused,
// whoever wrote it, unless it is a person's own undo or typed code; those go ahead, and the page
// as it was is kept as a recovery copy (pageRecovery.ts), as it is for any write that removes most
// of a page.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { Digest } from '../../shared/core/brand';
import { decodeUtf8 } from '../../shared/core/span';
import type { PreflightGate } from '../../shared/engine/documentActor';
import { PREFLIGHT_CHECKS, preflightVerdict, type ImportResolver, type PreflightFile } from '../../shared/engine/preflight';
import type { Snapshot } from '../../shared/page/snapshot';
import { ENGLISH_TRANSLATE } from '../../shared/properties/i18n/englishTranslator';
import { preflightFindingText, preflightRefusalText } from '../../shared/ipc/preflightMessages';
import { parsePage } from '../parse/astroParser';
import { parsePageResult } from '../../shared/page/pageNode';
import { pageWipeOf, type PageWipe } from '../../shared/engine/pageWipe';
import type { Operation } from '../../shared/engine/intent';
import type { Result } from '../../shared/core/result';
import { keepRecoveryCopy } from './pageRecovery';

export const DOCUMENT_PREFLIGHT_LIMITS = {
  /** Parsed files kept by checksum: a base and its candidate, for a few files edited in turn. */
  cachedFilesMax: 16,
  /** A pass slower than this is logged (docs/error-proofing.md: the real-time budget). */
  passMsBudget: 50,
} as const satisfies Record<string, number>;

// Extensions a bare relative specifier may resolve to, in Vite's order.
const RESOLVED_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.astro', '.json', '/index.ts', '/index.js', '/index.astro'] as const;

/** The gate, with the disk check for import targets and a log line for advice and slow passes. */
export function createDocumentPreflight(options: {
  readonly log: (line: string) => void;
  readonly exists?: (file: string) => boolean;
  /** Keeps the page before a write that removes most of it (pageRecovery.ts); tests pass their own. */
  readonly keep?: (file: string, bytes: Uint8Array) => Result<string, string>;
}): PreflightGate {
  const cache = new Map<Digest, PreflightFile | undefined>();
  const exists = options.exists ?? ((file: string): boolean => fs.existsSync(file));
  const resolve: ImportResolver = (fromPath, specifier) => resolvedImport(fromPath, specifier, exists);
  const fileOf = (snapshot: Snapshot): PreflightFile | undefined => {
    if (cache.has(snapshot.checksum)) {
      return cache.get(snapshot.checksum);
    }
    const read = readable(snapshot);
    if (cache.size >= DOCUMENT_PREFLIGHT_LIMITS.cachedFilesMax) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }
    cache.set(snapshot.checksum, read);
    assert(cache.size <= DOCUMENT_PREFLIGHT_LIMITS.cachedFilesMax, 'The pre-flight cache stays bounded');
    return read;
  };
  const keep = options.keep ?? ((file: string, bytes: Uint8Array): Result<string, string> => keepRecoveryCopy(file, bytes));
  return (base, candidate, operation) => {
    const wipe = pageWipeOfSnapshots(base, candidate);
    switch (wipe.tag) {
      case 'kept':
        break;
      case 'shrinks': {
        keepBefore(base, `shrinks ${wipe.linesBefore}->${wipe.linesAfter}`, keep, options.log);
        break;
      }
      case 'wiped': {
        if (wipeAllowed(operation)) {
          keepBefore(base, `wipe allowed ${operation.tag} ${wipe.cause} ${wipe.linesBefore}->${wipe.linesAfter}`, keep, options.log);
          break;
        }
        options.log(`preflight refused ${operation.tag} page-wipe ${wipe.cause} ${wipe.linesBefore}->${wipe.linesAfter}`);
        return { tag: 'refuse', message: ENGLISH_TRANSLATE('editor.preflight.refused') };
      }
      default: {
        const exhaustive: never = wipe;
        return exhaustive;
      }
    }
    if (!/\.astro$/i.test(candidate.path)) {
      return { tag: 'pass' };
    }
    if (PREFLIGHT_CHECKS[operation.tag].policy === 'advise') {
      // Typed code is never held, so its write does not pay for a parse on the keystroke path; the
      // compile-error recovery speaks for it once the server renders.
      return { tag: 'pass' };
    }
    const started = performance.now();
    const after = fileOf(candidate);
    if (after === undefined) {
      return { tag: 'pass' }; // A candidate that does not parse is the candidate check's to refuse, and it has.
    }
    const verdict = preflightVerdict(operation.tag, { before: fileOf(base), after }, resolve);
    const elapsedMs = performance.now() - started;
    if (elapsedMs > DOCUMENT_PREFLIGHT_LIMITS.passMsBudget) {
      options.log(`preflight slow ${operation.tag} ${Math.round(elapsedMs)}ms`);
    }
    if (!verdict.ok) {
      options.log(`preflight refused ${operation.tag} ${verdict.error.findings.map((finding) => finding.code).join(',')}`);
      return { tag: 'refuse', message: preflightRefusalText(verdict.error.findings, ENGLISH_TRANSLATE) };
    }
    if (verdict.value.length > 0) {
      // Warnings of a gesture that went ahead: on record beside the compile-error recovery.
      options.log(`preflight warned ${operation.tag} ${verdict.value.map((finding) => preflightFindingText(finding, ENGLISH_TRANSLATE)).join(' | ')}`);
    }
    return { tag: 'pass' };
  };
}

// What the write does to the page, read from both snapshots' text.
function pageWipeOfSnapshots(base: Snapshot, candidate: Snapshot): PageWipe {
  assert(base.path === candidate.path, 'A candidate is of the file its base is');
  const before = decodeUtf8(base.bytes);
  const after = decodeUtf8(candidate.bytes);
  if (!before.ok) {
    return { tag: 'kept' }; // Bytes that are not text are not a page the guard can read.
  }
  if (!after.ok) {
    return { tag: 'kept' };
  }
  return pageWipeOf(candidate.path, before.value, after.value);
}

// A person's own undo or redo, and code a person types, may empty a page: the step restores what
// they made, and the code editor is where they say exactly what the file holds. Every gesture and
// every program's rewrite (a batch of gestures, a settings writer) may not.
function wipeAllowed(operation: Operation): boolean {
  switch (operation.tag) {
    case 'revert-splices':
    case 'apply-code-patch':
      return true;
    case 'set-attribute':
    case 'remove-attribute':
    case 'insert-node':
    case 'remove-node':
    case 'move-node':
    case 'rename-binding':
    case 'set-inline-style':
    case 'edit-frontmatter-slot':
    case 'rename-tag':
    case 'rename-attribute':
    case 'rewrite-node':
    case 'wrap-nodes':
    case 'append-body':
    case 'insert-frontmatter':
    case 'rewrite-text':
      return false;
    default: {
      const exhaustive: never = operation;
      return exhaustive;
    }
  }
}

// The page as it is, kept before a write that removes most of it. Best effort: a copy that cannot
// be made is logged and never holds the write.
function keepBefore(base: Snapshot, why: string, keep: (file: string, bytes: Uint8Array) => Result<string, string>, log: (line: string) => void): void {
  assert(base.bytes.length > 0, 'A page that loses lines held some');
  const kept = keep(base.path, base.bytes);
  log(kept.ok ? `preflight kept a recovery copy (${why})` : `preflight could not keep a recovery copy (${why}): ${kept.error}`);
}

function readable(snapshot: Snapshot): PreflightFile | undefined {
  const text = decodeUtf8(snapshot.bytes);
  if (!text.ok) {
    return undefined;
  }
  try {
    // Validated at the parser boundary, as every snapshot's model is (documentDisk.ts).
    const parsed = parsePageResult(parsePage(text.value, {}));
    return parsed.editable ? { path: snapshot.path, model: parsed.model } : undefined;
  } catch {
    return undefined; // The parser's own failure is reported by the candidate check, never here.
  }
}

/** Whether a relative import names a file on disk, the way Vite would look for it. */
export function resolvedImport(fromPath: string, specifier: string, exists: (file: string) => boolean): 'exists' | 'missing' | 'unknown' {
  if (!specifier.startsWith('.') || /[?#*]/.test(specifier)) {
    return 'unknown';
  }
  const target = path.resolve(path.dirname(fromPath), specifier);
  if (exists(target)) {
    return 'exists';
  }
  if (path.extname(specifier) !== '' && !/\.(js|mjs)$/.test(specifier)) {
    return 'missing';
  }
  // `./util.js` is often `./util.ts` written the TypeScript way; a bare name may take any extension.
  const stem = target.replace(/\.(js|mjs)$/, '');
  return RESOLVED_EXTENSIONS.some((extension) => exists(`${stem}${extension}`)) ? 'exists' : 'missing';
}
