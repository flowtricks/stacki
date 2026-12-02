// The Redirects screen's one service, called by Desktop's IPC handlers. It describes where the site's
// redirects are kept and lists them with the rules other hosting files hold, previews an edit, writes it as one
// step, undoes it, and serves the `{}` view's source. Permissions: looking needs Site settings; an edit to
// `_redirects` (a published file, not code) needs only that; an edit to astro.config, and the `{}` view, need
// Code as well. Desktop gives its own person every permission; a host that serves others passes theirs.
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import { parseRedirectsFile } from '../../../shared/properties/redirects/redirectsFile';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import type {
  RedirectsChanged,
  RedirectsChangeRequest,
  RedirectsPlan,
  RedirectsResult,
  RedirectsRevertRequest,
  RedirectsSaveRequest,
  RedirectsSource,
  RedirectsState,
} from '../../../shared/properties/redirects/redirectsContract';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import { readConfigTree } from '../astroConfig/configAst';
import { applyTextStep, revertTextStep, TextUndoStore, type TextChange, type TextFilePort } from '../changeSteps/textSteps';
import { textDigest } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { plannedEdit } from './redirectsEdit';
import { readRedirects, type RedirectsSnapshot } from './redirectsState';

export interface RedirectsCaller {
  readonly siteSettings: boolean;
  readonly code: boolean;
}

export interface RedirectsHost {
  readonly port: (root: string) => TextFilePort;
}

const MISSING = '\u0000missing';

function sourceDigest(text: string | undefined): ReturnType<typeof textDigest> {
  return textDigest(text ?? MISSING);
}

export class RedirectsService {
  private readonly undo = new TextUndoStore(REDIRECT_LIMITS.undoEntriesMax);

  constructor(private readonly host: RedirectsHost) {}

  read(root: string, caller: RedirectsCaller): RedirectsResult<RedirectsState> {
    if (!caller.siteSettings) {
      return err({ code: 'needs-permission' });
    }
    return ok(readRedirects(root).state);
  }

  private plan(
    root: string,
    request: RedirectsChangeRequest,
    caller: RedirectsCaller,
  ): RedirectsResult<{ readonly snapshot: RedirectsSnapshot; readonly change: TextChange }> {
    if (!caller.siteSettings) {
      return err({ code: 'needs-permission' });
    }
    const snapshot = readRedirects(root);
    const source = snapshot.source;
    if (source.kind === 'config' && !caller.code) {
      return err({ code: 'needs-code' });
    }
    if (snapshot.state.revision !== request.revision) {
      return err({ code: 'changed' });
    }
    if (source.kind === 'none' || source.file === undefined) {
      return err({ code: 'blocked' });
    }
    const after = plannedEdit(source, request.edit);
    if (!after.ok) {
      return after;
    }
    return ok({ snapshot, change: { file: source.file, before: source.text, after: after.value } });
  }

  preview(root: string, request: RedirectsChangeRequest, caller: RedirectsCaller): RedirectsResult<RedirectsPlan> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { change } = planned.value;
    assert(change.after !== undefined, 'An edit leaves the file in place');
    return ok({ change: previewOf(change.file, change.before, change.after) });
  }

  change(root: string, request: RedirectsChangeRequest, caller: RedirectsCaller): RedirectsResult<RedirectsChanged> {
    const planned = this.plan(root, request, caller);
    return planned.ok ? this.write(root, planned.value.change) : planned;
  }

  private write(root: string, change: TextChange): RedirectsResult<RedirectsChanged> {
    try {
      const written = applyTextStep(this.host.port(root), [change]);
      if (!written.ok) {
        return err({ code: written.error });
      }
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
    const undo = this.undo.record({ root, changes: [change] });
    return ok({ state: readRedirects(root).state, undo });
  }

  revert(root: string, request: RedirectsRevertRequest, caller: RedirectsCaller): RedirectsResult<RedirectsChanged> {
    if (!caller.siteSettings) {
      return err({ code: 'needs-permission' });
    }
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const snapshot = readRedirects(root);
    if (step.changes.some((change) => change.file === snapshot.model.configFile) && !caller.code) {
      return err({ code: 'needs-code' });
    }
    const port = this.host.port(root);
    try {
      const written = request.direction === 'undo' ? revertTextStep(port, step.changes) : applyTextStep(port, step.changes);
      return written.ok ? ok({ state: readRedirects(root).state, undo: request.token }) : err({ code: written.error });
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  /** The list's file for the `{}` view: `_redirects` (empty when it is not there yet) or astro.config. */
  readSource(root: string, caller: RedirectsCaller): RedirectsResult<RedirectsSource> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const { source } = readRedirects(root);
    if (source.file === undefined) {
      return err({ code: 'not-found' });
    }
    if (source.kind === 'none' && source.text === undefined) {
      return err({ code: 'unreadable' });
    }
    return ok({ file: source.file, text: source.text ?? '', revision: sourceDigest(source.text), writable: source.kind !== 'none' });
  }

  /** Saves the `{}` view's text over the text it was opened on; a config must still read as code. */
  saveSource(root: string, request: RedirectsSaveRequest, caller: RedirectsCaller): RedirectsResult<RedirectsChanged> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const { source } = readRedirects(root);
    if (source.kind === 'none' || source.file === undefined) {
      return err({ code: 'blocked' });
    }
    if (sourceDigest(source.text) !== request.revision) {
      return err({ code: 'changed' });
    }
    if (request.text.length > REDIRECT_LIMITS.fileCharsMax && source.kind === 'file') {
      return err({ code: 'too-large' });
    }
    const valid = source.kind === 'file' ? !parseRedirectsFile(request.text).truncated : readConfigTree(request.text) !== undefined;
    if (!valid) {
      return err({ code: 'invalid' });
    }
    if (request.text === (source.text ?? '')) {
      return ok({ state: readRedirects(root).state, undo: undefined });
    }
    return this.write(root, { file: source.file, before: source.text, after: request.text });
  }
}
