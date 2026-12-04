// What a prop holds, as the icon its label leads with: a number, a switch,
// options, attributes, code, a slot, or words. One mapping, read by a prop
// field's label (PropFieldLabel.tsx) and by a conditional's property menu
// (ConditionalValue.tsx), so a prop wears the same icon wherever it is named.
// The kinds a chip can also show (words, a number, a switch, attributes, code)
// come from the chips' own table (src/ui/chipKind/chipIcons.tsx), so a field's label
// and a chip bound into it agree.

import type { PropField } from '../../../shared/properties/propSchema';
import { ComponentPropertiesIcon, ElementSlotIcon, FieldListIcon } from '../../ui/Icons';
import { CHIP_KIND_ICONS } from '../../ui/chipKind/chipIcons';
import { IMAGE_LIMITS, isImageType } from '../../editor/imagePropDefault';

/**
 * The type a field's icon is drawn for. A prop that holds a list (`string[]`,
 * a list of objects, a list of a union) is `code` with no code kind in the
 * schema, and the panel edits it as rows (controlKind 'list'), so its icon is
 * the list's, not code's; an object (`codeKind: 'object'`) and a value only
 * code can give keep their own.
 */
export function fieldIconType(field: Pick<PropField, 'type' | 'codeKind'> & { readonly typeText?: string | undefined }): string {
  if (field.type === 'code' && field.codeKind === undefined) {
    return 'list';
  }
  // An image typed as Astro's ImageMetadata wears the image icon, never the unknown one.
  const typeText = field.typeText ?? '';
  if (typeText.length <= IMAGE_LIMITS.sourceCharsMax) {
    if (isImageType(typeText)) {
      return 'image';
    }
  }
  return field.type;
}

export function FieldTypeIcon({ type, name, size = 12 }: { readonly type: string; readonly name: string; readonly size?: number }) {
  // The type rides on the class too, so what an icon stands for can be read back.
  const className = `prop-label-icon is-${type}`;
  if (type === 'slot' || name === 'slot') {
    return <ElementSlotIcon size={size} className={className} />;
  }
  switch (type) {
    case 'list':
      return <FieldListIcon size={size} className={className} />;
    case 'image': {
      const Icon = CHIP_KIND_ICONS.image;
      return <Icon size={size} className={className} />;
    }
    case 'number': {
      const Icon = CHIP_KIND_ICONS.number;
      return <Icon size={size} className={className} />;
    }
    case 'boolean': {
      const Icon = CHIP_KIND_ICONS.boolean;
      return <Icon size={size} className={className} />;
    }
    case 'enum':
      return <ComponentPropertiesIcon size={size} className={className} />;
    case 'attrs': {
      const Icon = CHIP_KIND_ICONS.object;
      return <Icon size={size} className={className} />;
    }
    case 'code':
    case 'style': {
      const Icon = CHIP_KIND_ICONS.expression;
      return <Icon size={size} className={className} />;
    }
    case 'string':
    case 'other': {
      const Icon = CHIP_KIND_ICONS.text;
      return <Icon size={size} className={className} />;
    }
    default:
      return undefined;
  }
}
