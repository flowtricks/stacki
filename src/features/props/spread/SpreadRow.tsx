// A spread on a component with no Attributes section: the line as the file
// writes it. It is read only; the code panel is where a spread is edited.

import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import { CAPTION_LABEL_FOR } from '../../../ui/captionLabel';
import './spreadMark.css';

export function SpreadRow({ expression }: { readonly expression: string }) {
  const translate = useTranslate();
  return (
    <div className="props-field">
      <label htmlFor={CAPTION_LABEL_FOR} onClick={(event) => event.preventDefault()}>
        <span className="prop-label" data-tooltip={translate('props.spread.rowTip')}>
          {translate('props.spread.row')}
        </span>
      </label>
      <CodeInline className="prop-spread-row" language="typescript" text={`{...${expression}}`} />
    </div>
  );
}
