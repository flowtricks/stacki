// A CMS list or group field as code, behind its label's `{}` (structuredCode.ts says what is read back and why). The
// draft is the view's own: it is written when the editor is left, and only when it reads as a value of the field's
// schema that differs from the stored one, as one change (one undo step). Code that is refused stays in the editor
// as typed, writes nothing, and says why once as a toast and as the warning mark's tip beside the editor, never as a
// paragraph. A change from elsewhere, while the draft is clean, shows in the code.
import { useEffect, useRef, useState } from 'react';
import type { RemoteSchemaField, RemoteValue } from '../../../shared/properties/cmsRemoteSchema';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import { WarningTriangleIcon } from '../../ui/Icons';
import RawCodeView from '../../ui/RawCodeView';
import TipAnchor from '../../ui/TipAnchor';
import { parseStructuredCode, structuredCodeOf, type StructuredFormat, type StructuredRefusal } from './structuredCode';

export function StructuredCodeView(props: {
  readonly field: RemoteSchemaField;
  readonly value: RemoteValue | undefined;
  readonly format: StructuredFormat;
  readonly onChange: (value: RemoteValue | undefined) => void;
}) {
  const translate = useTranslate();
  const code = structuredCodeOf(props.value, props.field.type, props.format);
  const [draft, setDraft] = useState(code);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  // The code the draft started from: a different one is a change from elsewhere, shown while nothing is typed.
  const known = useRef(code);
  useEffect(() => {
    if (code !== known.current) {
      if (draft === known.current) {
        setDraft(code);
      }
      known.current = code;
    }
  }, [code, draft]);
  const commit = (): void => {
    if (draft === known.current) {
      setRefusal(undefined);
      return;
    }
    const parsed = parseStructuredCode(draft, props.field, props.format, translate);
    if (!parsed.ok) {
      const message = refusalText(parsed.error, props.format, translate);
      setRefusal(message);
      reportErrorToast(message);
      return;
    }
    setRefusal(undefined);
    const written = structuredCodeOf(parsed.value, props.field.type, props.format);
    // Only a different value is written: spacing or key order alone changes nothing stored.
    if (written !== code) {
      known.current = written;
      setDraft(written);
      props.onChange(parsed.value);
    }
  };
  return (
    <div
      className="cms-structured-code"
      data-cms-structured-code={props.format}
      data-cms-structured-refused={refusal === undefined ? undefined : ''}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          commit();
        }
      }}
    >
      <RawCodeView language={props.format} value={draft} onChange={setDraft} />
      {refusal !== undefined && (
        <TipAnchor text={refusal} className="cms-structured-refusal">
          <span className="cms-structured-mark" role="img" aria-label={refusal} tabIndex={0} data-cms-structured-mark>
            <WarningTriangleIcon size={13} />
          </span>
        </TipAnchor>
      )}
    </div>
  );
}

function refusalText(refusal: StructuredRefusal, format: StructuredFormat, translate: Translator): string {
  switch (refusal.kind) {
    case 'syntax':
      return translate('cmsRemote.code.syntax', { language: format === 'json' ? 'JSON' : 'YAML' });
    case 'shape':
      return translate('cmsRemote.code.shape', { path: refusal.path });
    case 'rule':
      return translate('cmsRemote.code.rule', { message: refusal.message });
    default: {
      const exhaustive: never = refusal;
      return exhaustive;
    }
  }
}
