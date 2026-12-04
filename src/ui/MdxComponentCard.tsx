// An MDX component block shown as what it is: the component's name and a field per prop, in the props panel's look
// (a blue label for a prop the block sets, which resets it; a typed editor for its value). It is drawn over the block's
// source while the caret is elsewhere (RichBodyTools.tsx), and every change rewrites only that prop's bytes in the
// source (mdxComponentSource.ts). A prop whose value only code can give shows its code, coloured, and is edited in the
// block's own source, which the code button puts the caret in.
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { PropField } from '../../shared/properties/propSchema';
import type { ScanComponent } from '../../shared/properties/projectScan';
import { useTranslate } from '../lib/i18n/useTranslate';
import { CodeInline } from './CodeBlock';
import Dropdown from './Dropdown';
import { readMdxTag, writeMdxProp, type MdxAttribute, type MdxPropWrite } from './mdxComponentSource';
import { attributeShown, propEditor, propWrite } from './mdxPropEditors';
import { ResetLabel } from './ResetLabel';
import { HtmlBlockIcon } from './richTextIcons';
import { Switch } from './Switch';

export const MDX_CARD_LIMITS = {
  /** The most props a card lists; a component with more is edited past them in its source. */
  propsMax: 60,
} as const;

export function MdxComponentCard(props: {
  readonly source: string;
  readonly component: ScanComponent | undefined;
  readonly style: CSSProperties;
  readonly editable: boolean;
  /** The source with a prop changed: the card's block takes it and the field writes it. */
  readonly onWrite: (source: string) => void;
  /** Put the caret in the block's own source, to edit what the card does not. */
  readonly onEditSource: () => void;
  /** The card's drawn height, which its block is sized to. */
  readonly onHeight: (heightPx: number) => void;
}) {
  const translate = useTranslate();
  const box = useRef<HTMLDivElement>(null);
  const { onHeight } = props;
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) {
      return undefined;
    }
    onHeight(element.offsetHeight);
    const observer = new ResizeObserver(() => onHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  const tag = readMdxTag(props.source);
  const name = tag?.name ?? props.component?.name ?? '';
  const attributes = tag?.attributes ?? [];
  const named = new Map(attributes.flatMap((attribute) => (attribute.kind === 'spread' ? [] : [[attribute.name, attribute] as const])));
  const schema = (props.component?.schema ?? []).slice(0, MDX_CARD_LIMITS.propsMax);
  const known = new Set(schema.map((field) => field.name));
  // Attributes the component does not declare (or a component the scan does not know) are shown as their code.
  const others = attributes.filter((attribute) => attribute.kind === 'spread' || !known.has(attribute.name));
  const write = (prop: string, next: MdxPropWrite): void => {
    if (tag !== undefined && props.editable) {
      props.onWrite(writeMdxProp(props.source, prop, next));
    }
  };
  const editLabel = translate('ui.richMdx.editSource');
  return (
    <div ref={box} className="rich-mdx-card" style={props.style} role="group" aria-label={translate('ui.richMdx.component', { name })}>
      <div className="rich-mdx-card-head">
        <span className="rich-mdx-card-name">{name}</span>
        <button
          type="button"
          className="rich-mdx-card-code"
          aria-label={editLabel}
          data-tooltip={editLabel}
          onMouseDown={(event) => {
            event.preventDefault();
            props.onEditSource();
          }}
        >
          <HtmlBlockIcon size={12} />
        </button>
      </div>
      {schema.map((field) => (
        <PropRow
          key={field.name}
          field={field}
          attribute={named.get(field.name)}
          editable={props.editable && tag !== undefined}
          onWrite={(next) => write(field.name, next)}
        />
      ))}
      {others.map((attribute) => (
        <div key={`${String(attribute.start)}`} className="props-field rich-mdx-card-other">
          <label>{attribute.kind === 'spread' ? '…' : attribute.name}</label>
          <CodeInline text={attribute.kind === 'string' ? `"${attribute.value}"` : (attributeShown(attribute) ?? '')} language="typescript" />
        </div>
      ))}
    </div>
  );
}

function PropRow(props: {
  readonly field: PropField;
  readonly attribute: MdxAttribute | undefined;
  readonly editable: boolean;
  readonly onWrite: (next: MdxPropWrite) => void;
}) {
  const translate = useTranslate();
  const { field } = props;
  const editor = propEditor(field);
  const shown = attributeShown(props.attribute);
  const fallback = field.default === undefined ? '' : String(field.default);
  const label = <ResetLabel label={field.name} active={props.attribute !== undefined && props.editable} onReset={() => props.onWrite({ kind: 'remove' })} />;
  const change = (value: string): void => props.onWrite(propWrite(editor, value));
  switch (editor.kind) {
    case 'switch':
      return (
        <div className="props-field rich-mdx-card-switch">
          <label>{label}</label>
          <Switch
            label={field.name}
            checked={(shown ?? fallback) === 'true'}
            disabled={!props.editable}
            onToggle={() => change((shown ?? fallback) === 'true' ? 'false' : 'true')}
          />
        </div>
      );
    case 'choice':
      return (
        <div className="props-field">
          <label>{label}</label>
          <Dropdown
            ariaLabel={field.name}
            value={shown ?? fallback}
            disabled={!props.editable}
            options={editor.options.map((option) => ({ value: option, label: option }))}
            livePreview={false}
            onChange={change}
          />
        </div>
      );
    case 'code':
      return (
        <div className="props-field">
          <label>{label}</label>
          {shown === undefined ? (
            <span className="rich-mdx-card-unset">{fallback === '' ? translate('ui.richMdx.unset') : fallback}</span>
          ) : (
            <CodeInline text={shown} language="typescript" />
          )}
        </div>
      );
    case 'text':
    case 'number':
      return (
        <div className="props-field">
          <label>{label}</label>
          <input
            type="text"
            inputMode={editor.kind === 'number' ? 'decimal' : undefined}
            value={shown ?? ''}
            placeholder={fallback}
            disabled={!props.editable}
            spellCheck={false}
            aria-label={field.name}
            onChange={(event) => change(event.target.value)}
          />
        </div>
      );
    default: {
      const exhaustive: never = editor;
      return exhaustive;
    }
  }
}
