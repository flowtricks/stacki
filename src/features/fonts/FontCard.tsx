// One configured font, one card: one surface (src/ui/rowSurface.css's `.ui-row`) whose top is the header
// (card/FontRowHead.tsx) and whose details (card/FontDetails.tsx) continue beneath it, on the same fill, with no
// gap and no second background. Opening grows the details out of the header and closing shrinks them back
// (card/cardMotion.ts), so nothing below jumps.
// The `{}` button switches the card to the font's code (card/FontCodeView.tsx) and back; the controls stay
// mounted underneath, hidden, so switching never loses what was open, typed or drafted. Leaving the code with
// edits that are not reviewed asks first, in the app's own dialog. The screen decides which card is open (one at
// a time, remembered per project).
import { useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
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
import { useCardPhase } from './card/cardMotion';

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
  const expanded = opening.open || code;
  const { phase, settle } = useCardPhase({ expanded });
  // What the details hold while they close: the code or the controls, as they were when the card was last open.
  const [shown, setShown] = useState<{ readonly code: boolean; readonly open: boolean }>({ code, open: opening.open });
  if (expanded && (shown.code !== code || shown.open !== opening.open)) {
    setShown({ code, open: opening.open });
  }
  assert(shown.code || shown.open || phase === 'closed' || phase === 'closing', 'Open details show the code or the controls');
  return (
    <div
      className="ui-row fonts-item"
      data-font={family.cssVariable}
      data-sample={sample.kind}
      data-open={opening.open ? 'true' : 'false'}
      data-code={code ? 'true' : 'false'}
      data-expanded={expanded ? 'true' : 'false'}
    >
      <FontRowHead
        context={context}
        family={family}
        sample={sample}
        stack={stack}
        open={expanded}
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
      {phase !== 'closed' && (
        <div
          className="fonts-item-slot"
          data-phase={phase}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === 'grid-template-rows') {
              settle();
            }
          }}
        >
          <div className="fonts-item-clip">
            {shown.code && (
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
            {shown.open && (
              <div className="fonts-item-body" hidden={shown.code}>
                <FontDetails context={context} family={family} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
