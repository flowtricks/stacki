// The content collections' Add source menu: a plain collection (named in place, as before), then every source kind
// whose Add source step is built (registeredSteps.ts), each with its Central icon, its name and one plain line
// about it. A kind this site cannot take (Astro before 5) is listed but off, with the reason as the row's tooltip; so
// is every kind for a role that may not change the CMS's sources (`settings:cms`, sourcePermissions.ts).
import { canChangeSources } from '../../../../shared/properties/cmsSources/sourcePermissions';
import { sourceDescriptor, type GeneratedSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { SourceStart } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { useCurrentRole } from '../../../lib/useCurrentRole';
import Menu, { useMenuTrigger, type MenuEntry } from '../../../ui/Menu';
import { PlusIcon } from '../../../ui/Icons';
import { kindHint, supportText } from './addSource/AddSourceDialog';
import { registeredKinds, sourceStepUnavailable } from './addSource/registeredSteps';
import { SourceKindIcon } from './sourceIcons';

export function AddSourceMenu(props: {
  /** What the site supports, once read (the menu opens at once either way; the dialog checks again). */
  readonly start: SourceStart | undefined;
  readonly onCollection: () => void;
  readonly onSource: (kind: GeneratedSourceKind) => void;
}) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const menu = useMenuTrigger();
  const allowed = canChangeSources(role);
  const unsupported = props.start?.support.kind === 'unsupported' ? supportText(props.start.support.reason, translate) : undefined;
  const reason = allowed ? unsupported : translate('cmsSources.menu.noPermission');
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'collection',
      icon: <SourceKindIcon kind="content-collection" size={14} />,
      label: translate('cmsSources.kind.contentCollection'),
      description: translate('cmsSources.kindHint.collection'),
      onSelect: props.onCollection,
    },
    ...registeredKinds().map((kind): MenuEntry => {
      const unavailable = sourceStepUnavailable(kind);
      const why = reason ?? (unavailable === undefined ? undefined : translate(unavailable));
      return {
        kind: 'item',
        id: kind,
        icon: <SourceKindIcon kind={kind} size={14} />,
        label: translate(sourceDescriptor(kind).labelKey),
        description: kindHint(kind, translate),
        disabled: why !== undefined,
        ...(why === undefined ? {} : { tooltip: why }),
        onSelect: () => props.onSource(kind),
      };
    }),
  ];
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost"
        data-tooltip={translate('cmsSources.menu.add')}
        aria-label={translate('cmsSources.menu.add')}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <PlusIcon size={14} />
      </button>
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        entries={entries}
        label={translate('cmsSources.menu.add')}
        placement="below-end"
        widthPxMin={260}
        onClose={menu.close}
      />
    </>
  );
}
