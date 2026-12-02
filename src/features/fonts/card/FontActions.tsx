// What can be done to a font as a whole: "Replace…" as the one visible button, and the rest in the `⋯` menu
// (Rename for uploaded fonts, Copy variable, Remove as its red last row). Remove still opens Review changes
// first; nothing here writes on its own.
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { copyText } from '../../../ui/copyText';
import { CopyIcon, PencilIcon, ReplaceIcon, TrashIcon } from '../../../ui/Icons';
import MoreMenu, { type MenuItem } from '../../../ui/MoreMenu';
import type { CardContext, Family } from './cardContext';

function menuItems(translate: ReturnType<typeof useTranslate>, context: CardContext, family: Family): readonly MenuItem[] {
  const copy: MenuItem = {
    label: translate('fonts.card.copyVariable'),
    icon: <CopyIcon size={12} />,
    onSelect: () =>
      void copyText(family.cssVariable).then((copied) =>
        context.notify(translate(copied === 'copied' ? 'fonts.card.copied' : 'fonts.card.copyFailed', { variable: family.cssVariable })),
      ),
  };
  if (!context.canChange) {
    return [copy];
  }
  const rename: MenuItem | undefined =
    family.provider === 'local'
      ? {
          label: translate('fonts.card.rename'),
          icon: <PencilIcon size={12} />,
          onSelect: () => context.act({ kind: 'rename', cssVariable: family.cssVariable, family: family.name }),
        }
      : undefined;
  const remove: MenuItem = {
    label: translate('fonts.card.remove'),
    icon: <TrashIcon size={12} />,
    danger: true,
    onSelect: () =>
      context.act({
        kind: 'review',
        title: translate('fonts.change.removeTitle', { family: family.name }),
        deleteSwitch: family.provider === 'local',
        state: context.state,
        changeOf: (current, options) => ({ kind: 'remove', revision: current.revision, cssVariable: family.cssVariable, deleteFiles: options.deleteFiles }),
      }),
  };
  return rename === undefined ? [copy, remove] : [rename, copy, remove];
}

export function FontActions({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  return (
    <div className="fonts-card-actions" data-section="actions">
      {context.canChange && (
        <button
          type="button"
          className="fonts-replace"
          data-action="replace"
          onClick={() =>
            context.act({
              kind: 'add',
              start: {
                mode: { kind: 'replace', cssVariable: family.cssVariable, family: family.name },
                cssVariable: undefined,
                tag: 'exists',
                search: undefined,
                files: [],
              },
            })
          }
        >
          <ReplaceIcon size={12} />
          {translate('fonts.card.replace')}
        </button>
      )}
      <MoreMenu
        items={menuItems(translate, context, family)}
        title={translate('fonts.card.moreActions', { family: family.name })}
        className="fonts-more-menu"
        width={180}
      />
    </div>
  );
}
