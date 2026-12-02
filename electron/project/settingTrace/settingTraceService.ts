// The one service behind "where does this setting come from": called by Desktop's IPC handlers. It reads the
// project's astro.config, finds the lines of the setting a screen names (key through value) and follows its value
// to the source (traceResolve.ts), all as text and never run. It previews and writes a change of one literal the
// trace found (literalEdit.ts) as one step, and undoes it. Looking needs Code permission, because it shows the
// project's code; so does every write. Desktop gives its own person every permission (it does not enforce roles).
import * as fs from 'node:fs';
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import { ASTRO_CONFIG_FILES } from '../../../shared/properties/astroSourceDirectory';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import type {
  LiteralChanged,
  LiteralEditRequest,
  LiteralPlan,
  SettingTrace,
  TraceRequest,
  TraceResult,
  TraceRevertRequest,
} from '../../../shared/properties/settingTrace/settingTraceContract';
import { SETTING_TRACE_LIMITS } from '../../../shared/properties/settingTrace/settingTraceLimits';
import { readConfigTree, type ConfigTree } from '../astroConfig/configAst';
import { decidingNodeAt } from '../astroConfig/configPaths';
import { applyTextStep, revertTextStep, TextUndoStore, type TextFilePort } from '../changeSteps/textSteps';
import { projectPath, textDigest } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { replacedLiteral } from './literalEdit';
import { traceExpression } from './traceResolve';
import { spanOf, traceableFile, type SourceRead, type TraceFiles, type TraceModule } from './traceModules';

export interface TraceCaller {
  readonly code: boolean;
}

export interface TraceHost {
  readonly port: (root: string) => TextFilePort;
  readonly files: (root: string) => TraceFiles;
}

/** Desktop's way to read a project's files for a trace: inside the project, through no link, bounded before reading. */
export function projectTraceFiles(root: string): TraceFiles {
  return {
    read: (file): SourceRead => {
      const absolute = projectPath(root, file);
      if (absolute === undefined) {
        return { kind: 'unreadable' };
      }
      try {
        const status = fs.statSync(absolute);
        if (!status.isFile()) {
          return { kind: 'missing' };
        }
        // UTF-8 is at most four bytes a character: a file this large cannot be under the bound.
        if (status.size > SETTING_TRACE_LIMITS.sourceCharsMax * 4) {
          return { kind: 'too-large' };
        }
        const text = fs.readFileSync(absolute, 'utf8');
        if (text.length > SETTING_TRACE_LIMITS.sourceCharsMax) {
          return { kind: 'too-large' };
        }
        return text.includes('\0') || text.includes('�') ? { kind: 'unreadable' } : { kind: 'text', text };
      } catch (error: unknown) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
        return code === 'ENOENT' || code === 'ENOTDIR' ? { kind: 'missing' } : { kind: 'unreadable' };
      }
    },
  };
}

type ConfigRead =
  { readonly kind: 'read'; readonly module: TraceModule; readonly tree: ConfigTree } | { readonly kind: 'failed'; readonly code: 'not-found' | 'unreadable' };

function readConfig(files: TraceFiles): ConfigRead | { readonly kind: 'unparsed'; readonly file: string } {
  for (const file of ASTRO_CONFIG_FILES) {
    const read = files.read(file);
    if (read.kind === 'missing') {
      continue;
    }
    if (read.kind !== 'text') {
      return { kind: 'failed', code: 'unreadable' };
    }
    const tree = readConfigTree(read.text);
    if (tree === undefined) {
      return { kind: 'unparsed', file };
    }
    return { kind: 'read', module: { file, text: read.text, source: tree.source, json: undefined }, tree };
  }
  return { kind: 'failed', code: 'not-found' };
}

/** Where `request.path` is written in the project's astro.config, and where its value comes from. */
export function traceSetting(files: TraceFiles, request: TraceRequest): TraceResult<SettingTrace> {
  const config = readConfig(files);
  if (config.kind === 'failed') {
    return err({ code: config.code });
  }
  if (config.kind === 'unparsed') {
    return ok({ file: config.file, span: undefined, hops: [], value: { kind: 'unresolved', reason: 'unreadable' } });
  }
  const { module, tree } = config;
  const deciding = decidingNodeAt(tree, request.path);
  if (deciding === undefined) {
    return ok({ file: module.file, span: undefined, hops: [], value: { kind: 'unresolved', reason: tree.options === undefined ? 'computed' : 'unset' } });
  }
  const span = spanOf(module, deciding.node);
  const first = request.path[0];
  assert(first !== undefined, 'A path names a setting');
  // Code that changes the config after it is written decides this key, whatever the property says.
  const changedLater = tree.changed === 'all' || tree.changed.has(first);
  const node = deciding.node;
  let expression: ts.Expression | undefined;
  if (ts.isPropertyAssignment(node)) {
    expression = node.initializer;
  } else if (ts.isShorthandPropertyAssignment(node)) {
    expression = node.name;
  }
  if (expression === undefined || changedLater) {
    return ok({ file: module.file, span, hops: [], value: { kind: 'unresolved', reason: 'computed' } });
  }
  const outcome = traceExpression(files, module, expression, request.path.slice(deciding.passed), textDigest);
  return ok({ file: module.file, span, hops: outcome.hops, value: outcome.value });
}

type Planned = { readonly file: string; readonly before: string; readonly after: string };

export class SettingTraceService {
  private readonly undo = new TextUndoStore(SETTING_TRACE_LIMITS.undoEntriesMax);

  constructor(private readonly host: TraceHost) {}

  trace(root: string, request: TraceRequest, caller: TraceCaller): TraceResult<SettingTrace> {
    if (!caller.code) {
      return err({ code: 'needs-permission' });
    }
    return traceSetting(this.host.files(root), request);
  }

  private plan(root: string, request: LiteralEditRequest, caller: TraceCaller): TraceResult<Planned> {
    if (!caller.code) {
      return err({ code: 'needs-permission' });
    }
    const file = request.site.file;
    // Only a script or JSON in the project's own files: never a package, never an environment file.
    if (!traceableFile(file) || file.split('/').includes('node_modules') || file.split('/').some((part) => part.startsWith('.env'))) {
      return err({ code: 'not-literal' });
    }
    const read = this.host.files(root).read(file);
    if (read.kind === 'missing') {
      return err({ code: 'not-found' });
    }
    if (read.kind !== 'text') {
      return err({ code: 'unreadable' });
    }
    const after = replacedLiteral(read.text, request.site, request.value, textDigest);
    if (!after.ok) {
      return err({ code: after.error });
    }
    assert(after.value !== read.text || request.site.original === after.value.slice(request.site.start, request.site.end), 'An unchanged text kept its token');
    return ok({ file, before: read.text, after: after.value });
  }

  preview(root: string, request: LiteralEditRequest, caller: TraceCaller): TraceResult<LiteralPlan> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { file, before, after } = planned.value;
    return ok({ changes: before === after ? [] : [previewOf(file, before, after)] });
  }

  change(root: string, request: LiteralEditRequest, caller: TraceCaller): TraceResult<LiteralChanged> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { file, before, after } = planned.value;
    if (before === after) {
      return ok({ undo: undefined });
    }
    const changes = [{ file, before, after }];
    try {
      const written = applyTextStep(this.host.port(root), changes);
      if (!written.ok) {
        return err({ code: written.error });
      }
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
    return ok({ undo: this.undo.record({ root, changes }) });
  }

  revert(root: string, request: TraceRevertRequest, caller: TraceCaller): TraceResult<LiteralChanged> {
    if (!caller.code) {
      return err({ code: 'needs-permission' });
    }
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const port = this.host.port(root);
    try {
      const written = request.direction === 'undo' ? revertTextStep(port, step.changes) : applyTextStep(port, step.changes);
      return written.ok ? ok({ undo: request.token }) : err({ code: written.error });
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }
}
