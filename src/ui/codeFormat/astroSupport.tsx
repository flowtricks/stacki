// "Add Astro support to Prettier", the one-click fix for the main file type of every Stacki project (docs/formatting.md,
// "Astro files"). Main installs `prettier-plugin-astro` with the project's package manager and registers it in the
// project's config; a config written as code is not edited, and its lines are shown in the app's own dialog to copy.
// The Format button's menu and the shortcut's toast both call this. Every outcome is a toast or that dialog.
import type { Translator } from '../../lib/i18n/localeContext';
import { addAstroSupport } from '../../ipc/codeFormatBridge';
import { CodeBlock } from '../CodeBlock';
import { confirmDialog } from '../ConfirmDialog';
import { reportActionToast } from '../errorNotices';
import { refreshProjectFormatting } from './projectFormatting';
import type { FormatBlocker } from './formatCode';
import { astroSupportActionText, formatBlockerText } from './formatMessages';

/** True when Prettier can now format `.astro` files: the caller formats then. */
export async function runAddAstroSupport(projectPath: string, translate: Translator): Promise<boolean> {
  reportActionToast(translate('formatting.astro.adding'), 'info', [], { key: 'astro-support' });
  let reply;
  try {
    reply = await addAstroSupport(projectPath);
  } catch {
    reportActionToast(translate('formatting.astro.failed'), 'error', [], { key: 'astro-support' });
    return false;
  }
  await refreshProjectFormatting(projectPath);
  if (!reply.ok) {
    const detail = reply.error.detail;
    const message = detail === undefined ? translate('formatting.astro.failed') : translate('formatting.astro.failedDetail', { detail });
    reportActionToast(message, 'error', [], { key: 'astro-support' });
    return false;
  }
  const done = reply.value;
  if (done.kind === 'done') {
    reportActionToast(translate('formatting.astro.added'), 'success', [], { key: 'astro-support' });
    return true;
  }
  const answer = await confirmDialog({
    title: translate('formatting.astro.manualTitle', { file: done.file }),
    body: (
      <>
        <p>{translate('formatting.astro.manualBody')}</p>
        {/* YAML's flow style is shown as JavaScript-like code: the highlighter has no YAML grammar, and the lines read the same. */}
        <CodeBlock language={done.language === 'toml' ? 'toml' : 'javascript'} text={done.snippet} />
      </>
    ),
    confirmLabel: translate('formatting.astro.copy'),
  });
  if (answer === true) {
    await navigator.clipboard.writeText(done.snippet).catch(() => undefined);
  }
  return false;
}

/**
 * What a press of Format says when it cannot format: the reason as a toast, with the one-click fix on it when the
 * file is `.astro` and Prettier lacks its plugin (`retry` formats once the fix is in).
 */
export function reportFormatBlocker(blocker: FormatBlocker, projectPath: string | undefined, translate: Translator, retry: () => void): void {
  const recovery =
    blocker.kind === 'astro-support' && projectPath !== undefined
      ? [{ label: astroSupportActionText(translate), run: () => runAddAstroSupport(projectPath, translate).then((added) => (added ? retry() : undefined)) }]
      : [];
  reportActionToast(formatBlockerText(translate, blocker), 'info', recovery, { key: 'code-format' });
}
