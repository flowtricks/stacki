import Popup from '../../ui/Popup';
import React, { useRef, useState } from 'react';
import type { Result } from '../../../shared/core/result';
import type { FieldType } from './cmsSchema';
import type { PickedAsset } from '../../ui/AssetField';
import { assert } from '../../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../../shared/core/boundary';
import { toArray, toRecord } from '../../../shared/core/record';
import { blankItem, contentFieldsOf, isExpr, titleOf, EXPR_KEY } from './cmsSchema';
import { ChevronRightIcon, CloseIcon, DragIcon, PlusIcon, TrashIcon, VariableTextSizeIcon } from '../../ui/Icons';
import AssetField from '../../ui/AssetField';
import AutoTextarea from '../../ui/AutoTextarea';
import CalendarField from '../../ui/DateField';
import HtmlField from '../../ui/HtmlField';
import RawCodeView from '../../ui/RawCodeView';
import { RichFieldFrame } from './RichFieldFrame';
import { containsHTML } from '../../ui/htmlFieldModel';
import { calendarValue } from '../../ui/dateFieldModel';
import ExprInput from '../../ui/ExprInput';
import useListReorder from '../../ui/useListReorder';
import { CmsListField } from './CmsListField';
import { CmsFieldFrame, CmsPropField, type CmsScalar, type CmsScalarKind } from './CmsPropField';
import { FIELD_TYPES } from './cmsFieldTypes';
import { CmsColorInput } from './CmsColorInput';
import { useTranslate } from '../../lib/i18n/useTranslate';

export interface CmsFieldContext {
  readonly projectPath: string;
  readonly baseDir: string;
  readonly pickAsset?: ((picked: PickedAsset) => Promise<Result<unknown, string>>) | undefined;
}
interface ValueProps extends CmsFieldContext {
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
  readonly depth: number;
}
interface ControlProps extends ValueProps {
  readonly type: FieldType;
  readonly label: string;
}
export interface CmsFieldProps extends CmsFieldContext {
  readonly label: string;
  readonly type: FieldType;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
  readonly depth?: number;
}
interface ListProps {
  readonly value: readonly unknown[];
  readonly onChange: (value: unknown) => void;
}
interface RepeaterProps extends ListProps, CmsFieldContext {
  readonly depth: number;
}
interface GroupProps extends CmsFieldContext {
  readonly value: Readonly<Record<string, unknown>>;
  readonly onChange: (value: unknown) => void;
  readonly depth: number;
}
interface DialogProps extends CmsFieldContext {
  readonly entry: unknown;
  readonly title: string;
  readonly depth: number;
  readonly onChange: (value: unknown) => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}

export default function CmsField({ label, type, depth = 0, ...props }: CmsFieldProps) {
  assert(Number.isSafeInteger(depth), 'CMS field: depth must be an integer');
  assert(depth >= 0, 'CMS field: depth must be nonnegative');
  assert(depth <= BOUNDARY_LIMITS.depthMax, 'CMS field: nesting limit exceeded');
  // A control keeps its shape while typing so a text-to-paragraph inference
  // cannot replace the focused input and discard the caret.
  const [focused, setFocused] = useState(false);
  const shown = useRef(type);
  if (!focused) {
    shown.current = type;
  }
  return (
    <div className={`cms-field ${shown.current}`} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <LocalField {...props} label={label} type={shown.current} depth={depth} />
    </div>
  );
}

// A project field drawn as a component prop field, like a connected CMS's
// (CmsPropField.tsx): text, numbers and switches are prop fields outright;
// any other kind keeps its control under the same label row.
function LocalField(props: ControlProps) {
  const { type, value, label, onChange } = props;
  // While its code is open a field stays rich text, even once the code holds no tag.
  const [code, setCode] = useState(false);
  const scalar = code ? undefined : localScalar(type, value);
  if (scalar !== undefined) {
    return (
      <CmsPropField
        name={label}
        help=""
        kind={scalar}
        options={[]}
        value={scalarValue(value)}
        onChange={(next) => onChange(next ?? (scalar === 'boolean' ? false : ''))}
      />
    );
  }
  const Icon = FIELD_TYPES.find((entry) => entry.value === type)?.Icon ?? VariableTextSizeIcon;
  if (code || isRichText(type, value)) {
    return (
      <RichFieldFrame
        name={label}
        help=""
        icon={<Icon size={12} />}
        set={hasValue(value)}
        codeOn={code}
        onCode={setCode}
        code={<RawCodeView language="html" value={fieldText(value)} onChange={onChange} />}
      >
        <HtmlField value={fieldText(value)} label={label} onChange={onChange} />
      </RichFieldFrame>
    );
  }
  return (
    <CmsFieldFrame name={label} help="" icon={<Icon size={12} />} set={hasValue(value)}>
      <FieldControl {...props} />
    </CmsFieldFrame>
  );
}

// Plain text, long text, numbers and switches; text holding HTML keeps its editor.
function localScalar(type: FieldType, value: unknown): CmsScalarKind | undefined {
  if (type === 'number' || type === 'boolean') {
    return type;
  }
  if (type === 'text' || type === 'empty' || type === 'longtext') {
    if (containsHTML(fieldText(value))) {
      return undefined;
    }
    return type === 'longtext' ? 'text' : 'string';
  }
  return undefined;
}

function isRichText(type: FieldType, value: unknown): boolean {
  return (type === 'text' || type === 'longtext' || type === 'empty') && containsHTML(fieldText(value));
}

function scalarValue(value: unknown): CmsScalar | undefined {
  if (typeof value === 'string') {
    return value === '' ? undefined : value;
  }
  return typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
}

function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return value !== undefined && value !== '';
}

function FieldControl(props: ControlProps) {
  const { type, value, onChange, depth, ...context } = props;
  if (['text', 'longtext', 'empty'].includes(type)) {
    const text = fieldText(value);
    if (containsHTML(text)) {
      return <HtmlField value={text} label={props.label} onChange={onChange} />;
    }
  }
  switch (type) {
    case 'code':
      return <CodeField value={value} onChange={onChange} />;
    case 'boolean':
      return <ToggleField value={value} onChange={onChange} />;
    case 'number':
      return <NumberField value={value} onChange={onChange} />;
    case 'image':
      return <ImageField {...props} />;
    case 'date':
      return <CalendarField value={fieldText(value)} label={props.label} onChange={onChange} />;
    case 'color':
      return <ColorField value={value} onChange={onChange} />;
    case 'longtext':
      return <AutoTextarea value={fieldText(value)} minRows={3} onChange={(event) => onChange(event.target.value)} />;
    case 'list':
      return <ListField label={props.label} value={toArray(value) ?? []} onChange={onChange} />;
    case 'object':
      return <GroupEditor {...context} value={toRecord(value) ?? {}} onChange={onChange} depth={depth + 1} />;
    case 'objects':
      return <RepeaterEditor {...context} value={toArray(value) ?? []} onChange={onChange} depth={depth + 1} />;
    case 'link':
    case 'email':
    case 'phone':
      return <AddressField {...props} type={type} />;
    case 'empty':
    case 'text':
      return <input value={fieldText(value)} maxLength={BOUNDARY_LIMITS.textLengthMax} onChange={(event) => onChange(event.target.value)} />;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}
function fieldText(value: unknown): string {
  const result = String(value ?? '');
  assert(result.length <= BOUNDARY_LIMITS.textLengthMax, 'CMS field: text limit exceeded');
  return result;
}
type ScalarProps = Pick<ValueProps, 'value' | 'onChange'>;
function CodeField({ value, onChange }: ScalarProps) {
  const translate = useTranslate();
  const text = isExpr(value) ? value[EXPR_KEY] : fieldText(value);
  return (
    <ExprInput
      value={text}
      syncValue={text}
      placeholder={translate('cms.field.expression')}
      onCommit={(next) => {
        if (next.trim() !== text.trim()) {
          onChange({ [EXPR_KEY]: next.trim() });
        }
      }}
    />
  );
}
function ToggleField({ value, onChange }: ScalarProps) {
  const translate = useTranslate();
  return (
    <button type="button" className={`cms-toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
      <span className="cms-toggle-knob" />
      <span className="cms-toggle-label">{value ? translate('cms.toggle.on') : translate('cms.toggle.off')}</span>
    </button>
  );
}
function NumberField({ value, onChange }: ScalarProps) {
  return (
    <input
      type="number"
      value={fieldText(value)}
      onChange={(event) => {
        const text = event.target.value;
        const next = text === '' ? '' : Number(text);
        if (typeof next === 'number') {
          if (!Number.isFinite(next)) {
            return;
          }
        }
        onChange(next);
      }}
    />
  );
}
function ImageField({ value, onChange, pickAsset, projectPath, baseDir: baseDirectory }: ValueProps) {
  const asset = isExpr(value) ? value['__asset'] : undefined;
  const reference = typeof asset === 'string' ? asset : undefined;
  return (
    <AssetField
      value={reference === undefined ? fieldText(value) : ''}
      srcRel={reference}
      onChange={onChange}
      onPickEntry={
        pickAsset &&
        ((picked) => {
          void pickAsset(picked).then((result) => {
            if (result.ok) {
              onChange(result.value);
            }
          });
        })
      }
      mediaKind="image"
      projectPath={projectPath}
      baseDir={baseDirectory}
    />
  );
}

function AddressField({
  type,
  value,
  onChange,
}: ScalarProps & {
  readonly type: 'link' | 'email' | 'phone';
}) {
  return (
    <input
      type={type === 'link' ? 'url' : type === 'email' ? 'email' : 'tel'}
      value={fieldText(value)}
      maxLength={BOUNDARY_LIMITS.textLengthMax}
      // i18n-ignore: example addresses are literal URL and email syntax, not words.
      placeholder={type === 'link' ? 'https://' : type === 'email' ? 'name@site.com' : ''}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
function ColorField({ value, onChange }: ScalarProps) {
  const translate = useTranslate();
  return <CmsColorInput value={fieldText(value)} label={translate('cms.color.name')} onChange={onChange} />;
}
// Plain text and numbers are options to drag, rename and delete; a list holding
// rich text or dates keeps the editors those values need.
function ListField(props: ListProps & { readonly label: string }) {
  const rich = props.value.some((entry) => {
    const text = fieldText(entry);
    return containsHTML(text) || calendarValue(text) !== undefined;
  });
  // Stays so while shown: an entry's open code must not close the moment it holds no tag.
  const kept = useRef(rich);
  kept.current ||= rich;
  return kept.current ? <ListEditor {...props} /> : <CmsListField {...props} />;
}
function ListEditor({ value, onChange, label }: ListProps & { readonly label: string }) {
  const translate = useTranslate();
  assert(value.length <= BOUNDARY_LIMITS.itemsMax, 'CMS list: item limit exceeded');
  return (
    <div className="cms-list">
      {value.map((entry, index) => (
        <div key={index} className="cms-list-row">
          <ListValue
            label={`${label} ${index + 1}`}
            value={fieldText(entry)}
            onChange={(text) => {
              const next = typeof entry === 'number' ? Number(text) : text;
              if (typeof next === 'number') {
                if (!Number.isFinite(next)) {
                  return;
                }
              }
              onChange(value.map((item, position) => (position === index ? next : item)));
            }}
          />
          <button
            className="ghost"
            data-tooltip={translate('ui.remove')}
            aria-label={translate('ui.remove')}
            onClick={() => onChange(value.filter((_, position) => position !== index))}
          >
            <CloseIcon size={10} />
          </button>
        </div>
      ))}
      <button
        className="cms-add"
        onClick={() => {
          assert(value.length < BOUNDARY_LIMITS.itemsMax, 'CMS list: item limit exceeded');
          onChange([...value, '']);
        }}
      >
        <PlusIcon size={11} /> {translate('cms.add')}
      </button>
    </div>
  );
}
function ListValue({ label, value, onChange }: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void }) {
  // While its code is open an entry stays rich text, even once the code holds no tag.
  const [code, setCode] = useState(false);
  if (code || containsHTML(value)) {
    return (
      <RichFieldFrame
        name={label}
        help=""
        icon={<VariableTextSizeIcon size={12} />}
        set={value !== ''}
        codeOn={code}
        onCode={setCode}
        code={<RawCodeView language="html" value={value} onChange={onChange} />}
      >
        <HtmlField value={value} label={label} onChange={onChange} />
      </RichFieldFrame>
    );
  }
  if (calendarValue(value)) {
    return <CalendarField value={value} onChange={onChange} />;
  }
  return <input value={value} maxLength={BOUNDARY_LIMITS.textLengthMax} onChange={(event) => onChange(event.target.value)} />;
}
function GroupEditor({ value, onChange, ...context }: GroupProps) {
  const translate = useTranslate();
  const fields = contentFieldsOf([value]);
  return (
    <div className="cms-group-box">
      {fields.map((field) => (
        <CmsField
          key={field.key}
          {...context}
          label={field.label}
          type={field.type}
          value={value[field.key]}
          onChange={(next) => onChange({ ...value, [field.key]: next })}
        />
      ))}
      {fields.length === 0 && <div className="cms-empty-inline">{translate('cms.field.emptyGroup')}</div>}
    </div>
  );
}
function useRepeater({ value, onChange }: RepeaterProps) {
  assert(value.length <= BOUNDARY_LIMITS.itemsMax, 'CMS repeater: item limit exceeded');
  const [openIndex, setOpenIndex] = useState<number | undefined>();
  const removeAt = (index: number) => {
    onChange(value.filter((_, position) => position !== index));
    if (openIndex === index) {
      setOpenIndex(undefined);
    } else if (openIndex !== undefined) {
      if (openIndex > index) {
        setOpenIndex(openIndex - 1);
      }
    }
  };
  const move = (from: number, to: number) => {
    assert(Number.isSafeInteger(from), 'CMS repeater: source index must be an integer');
    assert(from >= 0, 'CMS repeater: source index must be nonnegative');
    assert(from < value.length, 'CMS repeater: source index out of range');
    assert(Number.isSafeInteger(to), 'CMS repeater: target index must be an integer');
    assert(to >= 0, 'CMS repeater: target index must be nonnegative');
    assert(to <= value.length, 'CMS repeater: target index out of range');
    if (from === to) {
      return;
    }
    const next = [...value];
    const [moved] = next.splice(from, 1);
    const target = to > from ? to - 1 : to;
    next.splice(target, 0, moved);
    onChange(next);
    // Keep the dialog attached to its entry when a preceding row moves.
    if (openIndex !== undefined) {
      if (openIndex === from) {
        setOpenIndex(target);
      } else {
        const afterRemoval = openIndex > from ? openIndex - 1 : openIndex;
        setOpenIndex(afterRemoval >= target ? afterRemoval + 1 : afterRemoval);
      }
    }
  };
  const add = () => {
    assert(value.length < BOUNDARY_LIMITS.itemsMax, 'CMS repeater: item limit exceeded');
    const next = [...value, blankItem(value)];
    onChange(next);
    setOpenIndex(next.length - 1);
  };
  const reorder = useListReorder({ count: value.length, onMove: move });
  return { openIndex, setOpenIndex, removeAt, add, reorder };
}
function RepeaterEditor(props: RepeaterProps) {
  const translate = useTranslate();
  const { value, onChange, ...context } = props;
  const { openIndex, setOpenIndex, removeAt, add, reorder } = useRepeater(props);
  return (
    <div className="cms-repeater">
      {value.map((entry, index) => (
        <div key={index} className={`cms-repeat-row ${reorder.rowClass(index)}`} {...reorder.rowProps(index)} onClick={() => setOpenIndex(index)}>
          <span className="cms-repeat-grip">
            <DragIcon size={11} />
          </span>
          <span className="cms-repeat-title">{titleOf(entry, index, translate)}</span>
          <button
            className="ghost"
            data-tooltip={translate('ui.remove')}
            aria-label={translate('ui.remove')}
            onClick={(event) => {
              event.stopPropagation();
              removeAt(index);
            }}
          >
            <CloseIcon size={10} />
          </button>
          <ChevronRightIcon size={10} />
        </div>
      ))}
      <button className="cms-add" onClick={add}>
        <PlusIcon size={11} /> {translate('cms.addItem')}
      </button>
      {openIndex !== undefined && value[openIndex] !== undefined && (
        <NestedItemDialog
          {...context}
          entry={value[openIndex]}
          title={titleOf(value[openIndex], openIndex, translate)}
          onChange={(next) => onChange(value.map((entry, index) => (index === openIndex ? next : entry)))}
          onDelete={() => removeAt(openIndex)}
          onClose={() => setOpenIndex(undefined)}
        />
      )}
    </div>
  );
}
function NestedItemDialog({ entry, title, onChange, onDelete, onClose, ...context }: DialogProps) {
  const translate = useTranslate();
  const value = toRecord(entry) ?? {};
  const fields = contentFieldsOf([entry]);
  return (
    <Popup className="modal cms-modal" onClose={onClose} dismissible={true}>
      {({ close }) => (
        <>
          <div className="modal-header cms-modal-header">
            <span>{title}</span>
            <button className="ghost" data-tooltip={translate('ui.close')} aria-label={translate('ui.close')} onClick={close}>
              <CloseIcon size={12} />
            </button>
          </div>
          <div className="modal-body cms-modal-body">
            {fields.map((field) => (
              <CmsField
                key={field.key}
                {...context}
                label={field.label}
                type={field.type}
                value={value[field.key]}
                onChange={(next) => onChange({ ...value, [field.key]: next })}
              />
            ))}
            {fields.length === 0 && <div className="cms-empty-inline">{translate('cms.field.noFields')}</div>}
          </div>
          <div className="modal-footer cms-modal-footer">
            <button className="ghost danger cms-delete-action" onClick={onDelete}>
              <TrashIcon size={12} /> {translate('cms.delete')}
            </button>
            <button className="primary" onClick={close}>
              {translate('cms.settings.done')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
