// The kind switch at the top of a mixed list's Item dialog: Text | Image, or
// the kinds the list's union names. Switching starts the item fresh as the
// other kind (an image's alt text is not words in a paragraph, and guessing a
// conversion would write something nobody asked for); the switch is a step of
// its own in the undo history, so Undo brings back the item as it was.

import { useTranslate } from '../../lib/i18n/useTranslate';
import SegmentedControl from '../../ui/SegmentedControl';
import { variantName } from './ListAddButton';
import { VariantIcon } from './ListRowLook';
import type { ItemVariant } from './listItemVariants';
import './listRowLook.css';

export interface ItemKindSwitchProps {
  readonly variants: readonly ItemVariant[];
  /** The item's kind now; undefined for code, which no kind describes. */
  readonly current: ItemVariant | undefined;
  readonly onSwitch: (variant: ItemVariant) => void;
}

export default function ItemKindSwitch({ variants, current, onSwitch }: ItemKindSwitchProps) {
  const translate = useTranslate();
  if (current === undefined) {
    return undefined;
  }
  const options = variants.map((variant) => ({
    value: variant.id,
    label: (
      <span className="list-item-kind-option">
        <VariantIcon variant={variant} />
        {variantName(variant, translate)}
      </span>
    ),
    ariaLabel: variantName(variant, translate),
  }));
  return (
    <SegmentedControl
      className="list-item-kind"
      ariaLabel={translate('props.list.kindSwitch')}
      options={options}
      value={current.id}
      onChange={(id) => {
        const next = variants.find((variant) => variant.id === id);
        if (next !== undefined && next.id !== current.id) {
          onSwitch(next);
        }
      }}
    />
  );
}
