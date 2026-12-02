// A rich text field's label row with the props panel's `{}` (CmsPropField.tsx):
// it swaps the rich text editor for the field's content as code, and back.
// Embedders that edit content only show no code, and so no `{}`.
import type { ReactNode } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useCodeAccess } from '../../ui/CodeAccess';
import { CmsFieldFrame } from './CmsPropField';

export function RichFieldFrame(props: {
  readonly name: string;
  readonly help: string;
  readonly icon: ReactNode;
  readonly set: boolean;
  /** Whether the code is showing. */
  readonly codeOn: boolean;
  readonly onCode: (on: boolean) => void;
  readonly code: ReactNode;
  /** The rich text editor. */
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const access = useCodeAccess();
  const on = access && props.codeOn;
  return (
    <CmsFieldFrame
      name={props.name}
      help={props.help}
      icon={props.icon}
      set={props.set}
      {...(access
        ? {
            plain: {
              on,
              onToggle: () => props.onCode(!on),
              offTitle: translate('props.richText.viewCode'),
              useTitle: translate('props.richText.useEditor'),
            },
          }
        : {})}
    >
      {on ? props.code : props.children}
    </CmsFieldFrame>
  );
}
