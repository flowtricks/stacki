// The consent a delete needs. Unused: one question. Used: the question names how many places use it and lists
// them, and the only way forward is the explicit "Remove it and N uses" (or "… N instances" for a component), so a
// reference is never left dangling and nothing on the page goes without the person seeing what.
import { confirmDialog } from '../../../ui/ConfirmDialog';
import { CodeInline } from '../../../ui/CodeBlock';
import type { Usage } from '../../../../shared/engine/frontmatterManager/managerTypes';
import type { Translator } from '../../../lib/i18n/localeContext';

/** Places listed in the consent; the count says how many more there are. */
const LISTED_MAX = 12;

export type DeleteChoice = 'cancel' | 'declaration' | 'with-uses';

export async function askDelete(what: {
  readonly name: string;
  readonly count: number;
  readonly usages: readonly Usage[];
  readonly instances: boolean;
  readonly translate: Translator;
}): Promise<DeleteChoice> {
  const { translate, count } = what;
  if (count === 0) {
    const answer = await confirmDialog({
      title: translate('frontmatter.delete.title', { name: what.name }),
      body: translate('frontmatter.delete.unused'),
      confirmLabel: translate('frontmatter.delete.confirm'),
      danger: true,
    });
    return answer === true ? 'declaration' : 'cancel';
  }
  const listed = what.usages.slice(0, LISTED_MAX);
  const body = (
    <div className="fm-consent">
      <p>{translate('frontmatter.delete.used', { count })}</p>
      <ul className="fm-consent-list">
        {listed.map((usage) => (
          <li key={`${usage.span.from}`}>
            <span className="fm-consent-line">{translate('frontmatter.delete.line', { line: usage.line })}</span>
            <CodeInline text={usage.excerpt} filename="page.astro" />
          </li>
        ))}
      </ul>
      {count > listed.length && <p className="fm-consent-more">{translate('frontmatter.delete.more', { count: count - listed.length })}</p>}
    </div>
  );
  const answer = await confirmDialog({
    title: translate('frontmatter.delete.title', { name: what.name }),
    body,
    confirmLabel: what.instances ? translate('frontmatter.delete.withInstances', { count }) : translate('frontmatter.delete.withUses', { count }),
    danger: true,
  });
  return answer === true ? 'with-uses' : 'cancel';
}
