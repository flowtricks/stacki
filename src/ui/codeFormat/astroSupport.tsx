// "Add Astro support to Prettier", the one-click fix for the main file type of every Stacki project (docs/formatting.md,
// "Astro files"). Main installs `prettier-plugin-astro` with the project's package manager and registers it in the
// project's config; a config written as code is not edited, and its lines are shown in the app's own dialog to copy.
// A Format that meets an `.astro` file Prettier cannot read yet offers this on its toast (useCodeFormat.ts).
import type { Translator } from '../../lib/i18n/localeContext';
import { addAstroSupport } from '../../ipc/formattingBridge';
import { CodeBlock } from '../CodeBlock';
import { confirmDialog } from '../ConfirmDialog';
import { reportActionToast } from '../errorNotices';
import { refreshProjectFormatting } from './projectFormatting';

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

/** The toast for an `.astro` file Prettier cannot read yet, with the fix on it; `retry` formats once the fix is in. */
export function reportAstroSupportNeeded(projectPath: string, translate: Translator, retry: () => void): void {
  reportActionToast(
    translate('formatting.reason.astroSupport'),
    'info',
    [
      {
        label: translate('formatting.action.addAstroSupport'),
        run: () => runAddAstroSupport(projectPath, translate).then((added) => (added ? retry() : undefined)),
      },
    ],
    { key: 'code-format' },
  );
}
