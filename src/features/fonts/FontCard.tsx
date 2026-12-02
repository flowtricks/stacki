// One configured font: closed, a single row (card/FontRowHead.tsx); opened, its sections (card/FontDetails.tsx).
// The `{}` button switches the card to the font's code (card/FontCodeView.tsx) and back; the controls stay
// mounted underneath, hidden, so switching never loses what was open, typed or drafted. Leaving the code with
// edits that are not reviewed asks first, in the app's own dialog. The screen decides which card is open (one at
// a time, remembered per project).
import { useRef, useState } from 'react';
import type { FontFamilyView } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { SeoChip } from '../../ui/seo/SeoFrame';
import type { CardContext, Family } from './card/cardContext';
import { FontCodeView } from './card/FontCodeView';
import { FontDetails } from './card/FontDetails';
import { FontRowHead } from './card/FontRowHead';
import { previewStack } from './fontFaces';
import { useFontSample } from './useFontSample';

export type { CardContext } from './card/cardContext';

function backupOf(family: Family): string {
  const last = family.fallbacks?.at(-1);
  return last === 'serif' || last === 'monospace' ? last : 'sans-serif';
}

export interface CardOpening {
  readonly open: boolean;
  readonly onToggle: () => void;
}

export function FontCard({ family, context, opening }: { readonly family: FontFamilyView; readonly context: CardContext; readonly opening: CardOpening }) {
  const translate = useTranslate();
  if (family.kind === 'code') {
    return (
      <div className="ui-row fonts-row fonts-row-code">
        <span className="fonts-row-text">
          <span className="fonts-card-name">{translate('fonts.card.code')}</span>
        </span>
        <SeoChip label={translate('fonts.card.cantCheck')} help={translate('fonts.card.codeHelp')} />
      </div>
    );
  }
  return <ConfiguredCard family={family} context={context} opening={opening} />;
}

function ConfiguredCard({ family, context, opening }: { readonly family: Family; readonly context: CardContext; readonly opening: CardOpening }) {
  const translate = useTranslate();
  const [code, setCode] = useState(false);
  const dirty = useRef(false);
  const sample = useFontSample(context.host, { cssVariable: family.cssVariable, revision: context.state.revision, online: context.online });
  const stack = previewStack(sample.kind === 'ready' ? sample.family : undefined, backupOf(family));
  const toggleCode = (): void => {
    if (!code || !dirty.current) {
      setCode(!code);
      return;
    }
    void confirmDialog({
      title: translate('seo.code.discard.title'),
      body: translate('seo.code.discard.body'),
      confirmLabel: translate('seo.code.discard.confirm'),
      cancelLabel: translate('seo.code.discard.keep'),
      danger: true,
    }).then((answer) => {
      if (answer === true) {
        dirty.current = false;
        setCode(false);
      }
    });
  };
  return (
    <div
      className="fonts-item"
      data-font={family.cssVariable}
      data-sample={sample.kind}
      data-open={opening.open ? 'true' : 'false'}
      data-code={code ? 'true' : 'false'}
    >
      <FontRowHead
        context={context}
        family={family}
        sample={sample}
        stack={stack}
        open={opening.open || code}
        code={code}
        onToggle={() => {
          if (code) {
            toggleCode();
          } else {
            opening.onToggle();
          }
        }}
        onCode={toggleCode}
      />
      {code && (
        <div className="fonts-item-body">
          <FontCodeView
            context={context}
            family={family}
            onDirtyChange={(next) => {
              dirty.current = next;
            }}
          />
        </div>
      )}
      {opening.open && (
        <div className="fonts-item-body" hidden={code}>
          <FontDetails context={context} family={family} stack={stack} />
        </div>
      )}
    </div>
  );
}
