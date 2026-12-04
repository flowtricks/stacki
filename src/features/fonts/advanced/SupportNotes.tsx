// The notes the Advanced section adds from what its font supports (supportModel.ts): one muted line, at the top of
// the section, when some of it could not be checked (those fields stay whole), and, for each value the config writes that the font lacks, a row with a warning
// mark (its tip says why), the value's name and a one-click remove. Nothing written is ever hidden.
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CloseIcon, WarningTriangleIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { Offer } from './supportModel';

export function UnknownSupport<T>({ offer }: { readonly offer: Offer<T> }) {
  const translate = useTranslate();
  if (offer.kind !== 'unknown') {
    return undefined;
  }
  return (
    <span className="fonts-helper fonts-support-unknown" data-support="unknown">
      {translate('fontProviders.support.unknown')}
    </span>
  );
}

export interface UnsupportedItem {
  readonly key: string;
  readonly name: string;
}

export function UnsupportedValues({
  items,
  editable,
  onRemove,
}: {
  readonly items: readonly UnsupportedItem[];
  readonly editable: boolean;
  readonly onRemove: (key: string) => void;
}) {
  const translate = useTranslate();
  if (items.length === 0) {
    return undefined;
  }
  return (
    <div className="fonts-unsupported" role="list" data-unsupported="">
      {items.map((item) => {
        const why = translate('fontProviders.support.missing', { name: item.name });
        return (
          <div key={item.key} className="fonts-unsupported-row" role="listitem" data-unsupported-value={item.key}>
            <TipAnchor text={why}>
              <span className="fonts-unsupported-mark" tabIndex={0} role="img" aria-label={why}>
                <WarningTriangleIcon size={12} />
              </span>
            </TipAnchor>
            <span className="fonts-unsupported-name">{item.name}</span>
            {editable && (
              <TipAnchor text={translate('fontProviders.support.remove', { name: item.name })}>
                <button
                  type="button"
                  className="fonts-icon-button"
                  aria-label={translate('fontProviders.support.remove', { name: item.name })}
                  data-remove-unsupported={item.key}
                  onClick={() => onRemove(item.key)}
                >
                  <CloseIcon size={12} />
                </button>
              </TipAnchor>
            )}
          </div>
        );
      })}
    </div>
  );
}
