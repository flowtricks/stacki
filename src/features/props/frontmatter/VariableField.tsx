// One variable's control, under its row: a text box for words, a number box, a switch, the list editor for a list
// (the list prop editor itself: drag, remove, Add item, an item editor per row, an object's fields for a list of
// objects) and the object fields for an object. Every change is the whole new value as code, which the planner
// writes as the smallest edit of the literal as written (valueEdit.ts), so a list keeps its lines and its quotes.
// A value that is code shows "Set in code" with its code in a tooltip, and is never rewritten.
import { useEffect, useState } from 'react';
import type { ManagedVariable, StaticValue } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { quoted } from '../../../../shared/engine/frontmatterManager/valueEdit';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import { CodeInline } from '../../../ui/CodeBlock';
import { Switch } from '../../../ui/Switch';
import TipAnchor from '../../../ui/TipAnchor';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import ListField from '../ListField';
import ObjectField from '../ObjectField';

export interface VariableFieldProps {
  readonly variable: ManagedVariable;
  /** The value as the file writes it. */
  readonly source: string;
  readonly projectPath: string | undefined;
  readonly filePath: string | undefined;
  readonly disabled: boolean;
  readonly onChange: (text: string) => void;
}

export default function VariableField(props: VariableFieldProps) {
  const { variable } = props;
  if (variable.value.kind === 'code') {
    return <SetInCode source={props.source} />;
  }
  const value = variable.value.value;
  switch (value.kind) {
    case 'string':
      return <TextValue value={value} disabled={props.disabled} label={variable.name} onChange={props.onChange} />;
    case 'number':
      return <NumberValue value={value.value} disabled={props.disabled} label={variable.name} onChange={props.onChange} />;
    case 'boolean':
      return (
        <div className="fm-value-switch">
          <Switch label={variable.name} checked={value.value} disabled={props.disabled} onToggle={() => props.onChange(value.value ? 'false' : 'true')} />
        </div>
      );
    case 'null':
      return <CodeInline text="null" language="javascript" className="fm-value-null" />;
    case 'array':
      return (
        <ListField
          value={props.source}
          disabled={props.disabled}
          projectPath={props.projectPath}
          filePath={props.filePath}
          itemsMax={FRONTMATTER_MANAGER_LIMITS.valueEntriesMax}
          onChange={(text) => props.onChange(text)}
        />
      );
    case 'object':
      return <ObjectField value={props.source} onChange={(text) => props.onChange(text)} />;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// A box that commits on Enter and when it loses focus, so a typed word is one undo step, not one per letter.
function TextValue(props: {
  readonly value: Extract<StaticValue, { readonly kind: 'string' }>;
  readonly disabled: boolean;
  readonly label: string;
  readonly onChange: (text: string) => void;
}) {
  const [draft, setDraft] = useState(props.value.value);
  useEffect(() => setDraft(props.value.value), [props.value.value]);
  const commit = (): void => {
    if (draft !== props.value.value) {
      props.onChange(quoted(draft, props.value.quote));
    }
  };
  return (
    <input
      className="fm-value-input"
      aria-label={props.label}
      value={draft}
      disabled={props.disabled}
      maxLength={FRONTMATTER_MANAGER_LIMITS.valueCharsMax}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

function NumberValue(props: { readonly value: number; readonly disabled: boolean; readonly label: string; readonly onChange: (text: string) => void }) {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => setDraft(String(props.value)), [props.value]);
  const commit = (): void => {
    const next = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(next) && next !== props.value) {
      props.onChange(String(next));
    } else {
      setDraft(String(props.value));
    }
  };
  return (
    <input
      type="number"
      className="fm-value-input"
      aria-label={props.label}
      value={draft}
      disabled={props.disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

function SetInCode({ source }: { readonly source: string }) {
  const translate = useTranslate();
  const max = FRONTMATTER_MANAGER_LIMITS.sourceExcerptCharsMax;
  const shown = source.length > max ? `${source.slice(0, max)}…` : source;
  return (
    <TipAnchor text={translate('frontmatter.setInCodeTip', { source: shown })} className="fm-set-in-code">
      <span className="fm-chip" tabIndex={0}>
        {translate('frontmatter.setInCode')}
      </span>
      <CodeInline text={shown.split('\n')[0] ?? ''} language="typescript" className="fm-set-in-code-source" />
    </TipAnchor>
  );
}
