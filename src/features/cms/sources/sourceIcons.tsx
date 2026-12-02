// Each source kind's icon, from the registry's icon names (shared/properties/cmsSources/sourceKinds.ts). Every icon is
// a Central icon (docs/central-icons.md). The feed has no Central RSS glyph: it shows Central's text page, a neutral
// stand-in, until one is chosen from the Central file.
import { assert } from '../../../../shared/core/assert';
import { sourceDescriptor, type CmsSourceKind, type SourceIcon } from '../../../../shared/properties/cmsSources/sourceKinds';
import { CmsIcon, CodeIcon, CollectionIcon, FileIcon, GlobeIcon, InstructionsIcon, LinkIcon, TableViewIcon } from '../../../ui/Icons';

type IconComponent = typeof CmsIcon;

/** The Central icon for a registry icon name. */
export function sourceIconComponent(icon: SourceIcon): IconComponent {
  switch (icon) {
    case 'collection':
      return CollectionIcon;
    case 'file':
      return FileIcon;
    case 'cms':
      return CmsIcon;
    case 'code':
      return CodeIcon;
    case 'table':
      return TableViewIcon;
    case 'link':
      return LinkIcon;
    case 'globe':
      return GlobeIcon;
    case 'feed':
      return InstructionsIcon;
    default: {
      const exhaustive: never = icon;
      return exhaustive;
    }
  }
}

export function SourceKindIcon(props: { readonly kind: CmsSourceKind; readonly size: number }) {
  assert(props.size > 0, 'A source icon has a size');
  const Icon = sourceIconComponent(sourceDescriptor(props.kind).icon);
  return <Icon size={props.size} />;
}
