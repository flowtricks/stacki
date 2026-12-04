// The field of a prop whose type is structured data a designer fills in by hand
// (shared/properties/valueShape.ts): `schema: Record<string, unknown> | Record<string, unknown>[] | false`.
//
//   - A choice of shapes is picked first, in words (Off, One item, List, Text, Number…), then filled.
//   - Named fields (`Record<string, T>`, `object`) are rows of a name and a value, added with
//     "+ Add field", reordered by dragging (the Navigator's blue line), removed with ×. A value of any
//     type has its own small kind picker (Text, Number, On/Off, List, Group), so nested data is built
//     visually.
//   - A list is items, each collapsible and called by its first words.
//
// Every edit writes the whole value back as a clean literal (literalValue.ts printLiteral). A value
// that is not a literal (a variable, a call) is shown as code, read-only, with "Edit code" and
// "Replace with manual value". "Bind to data…" stays as a secondary action; the type is the '?'
// tooltip's, never a line under the field.

import { useRef, useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { MessageKey } from '../../../shared/properties/i18n/messageRef';
import type { ShapeField, ValueShape } from '../../../shared/properties/valueShape';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { DropGap } from '../../ui/DropLine';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, DragIcon, PlusIcon } from '../../ui/Icons';
import useListReorder from '../../ui/useListReorder';
import { CHIP_KIND_ICONS } from '../../ui/chipKind/chipIcons';
import { dataPickerPosition } from './dataPickerPosition';
import { FIELD_UNFOCUSED } from './fieldFocus';
import {
  ANY_KINDS,
  anyKindOf,
  blankOf,
  blankOfKind,
  branchOf,
  itemLabel,
  movedItem,
  offLiteral,
  parseLiteral,
  printLiteral,
  type AnyKind,
  type LiteralField,
  type LiteralValue,
} from './literalValue';
import type { PropControlState } from './propFieldModel';
import SegSwitch from '../../ui/SegSwitch';
import { templatesFor, templateValue, type ShapeTemplateId } from './shapeTemplates';
import './shapeValueField.css';

type Write = (next: LiteralValue | undefined) => void;

/** The prop's field: the value read as a literal and edited as its shape, or its code shown as code. */
export function ShapeValueField({ state }: { readonly state: PropControlState }) {
  const translate = useTranslate();
  const { field, label, onChange } = state;
  const valueType = field.valueType;
  assert(valueType?.kind === 'shape', 'ShapeValueField: the field holds structured data');
  const host = useRef<HTMLDivElement>(null);
  const written = state.value;
  const literal =
    written === undefined ? undefined : written.type === 'expr' ? parseLiteral(written.value) : written.type === 'string' ? text(written.value) : undefined;
  const write: Write = (next) => {
    if (next === undefined) {
      onChange(undefined, true);
      return;
    }
    // Words at the top are written as words (`label="Hi"`), anything else as the literal it is.
    onChange(next.kind === 'text' ? { type: 'string', value: next.value } : { type: 'expr', value: printLiteral(next) });
  };
  const openPicker = (): void => {
    const bounds = host.current?.getBoundingClientRect();
    if (bounds !== undefined) {
      state.setInsertAt({ ...dataPickerPosition(bounds), focus: FIELD_UNFOCUSED });
    }
  };
  return (
    <div ref={host} className="props-field shape-field">
      {label}
      {written !== undefined && literal === undefined ? (
        <div className="shape-code">
          <CodeInline className="shape-code-text" language="typescript" text={written.type === 'bare' ? 'true' : written.value} />
          <span className="shape-actions">
            <button type="button" className="shape-action" onClick={() => state.setCustom(true)}>
              {translate('props.shape.editCode')}
            </button>
            <button type="button" className="shape-action" onClick={() => write(blankOf(valueType.shape))}>
              {translate('props.shape.replace')}
            </button>
          </span>
        </div>
      ) : (
        <ShapeEditor shape={valueType.shape} value={literal} name={field.name} templates={templatesFor(field.doc)} depth={0} onChange={write} />
      )}
      {state.bindable && (
        <span className="shape-actions">
          <button type="button" className="shape-action is-quiet" onClick={openPicker}>
            {translate('props.typed.bindToData')}
          </button>
        </span>
      )}
    </div>
  );
}

const text = (value: string): LiteralValue => ({ kind: 'text', value });

interface EditorProps {
  readonly shape: ValueShape | undefined;
  readonly value: LiteralValue | undefined;
  readonly name: string;
  readonly templates: readonly ShapeTemplateId[];
  readonly depth: number;
  readonly onChange: Write;
}

// One value of `shape` (undefined: any kind), drawn by its kind. The parent owns the value; this draws and reports.
function ShapeEditor(props: EditorProps): ReactNode {
  const { shape, value, depth } = props;
  assert(depth <= LIMITS.treeDepthMax, 'ShapeEditor: nesting follows the bounded value');
  if (shape === undefined) {
    return <AnyEditor {...props} />;
  }
  switch (shape.kind) {
    case 'union':
      return <UnionEditor {...props} shape={shape} />;
    case 'record':
      return <RecordEditor {...props} valueShape={shape.value} />;
    case 'group':
      return <GroupEditor {...props} fields={shape.fields} />;
    case 'list':
      return <ListEditor {...props} itemShape={shape.item} />;
    case 'text':
    case 'code':
      return <TextInput value={value?.kind === 'text' ? value.value : ''} name={props.name} onChange={(next) => props.onChange(text(next))} />;
    case 'number':
      return <NumberInput value={value?.kind === 'number' ? value.text : ''} name={props.name} onChange={props.onChange} />;
    case 'switch':
      return <SwitchInput value={value?.kind === 'switch' ? value.value : undefined} onChange={(next) => props.onChange({ kind: 'switch', value: next })} />;
    case 'choice': {
      const options = shape.options.map((option): DropdownOption<string> => ({ value: option, label: option }));
      return (
        <Dropdown value={value?.kind === 'text' ? value.value : ''} options={options} ariaLabel={props.name} onChange={(next) => props.onChange(text(next))} />
      );
    }
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

// The shape picker, worded for people, then the chosen shape's editor.
function UnionEditor(props: EditorProps & { readonly shape: Extract<ValueShape, { kind: 'union' }> }) {
  const translate = useTranslate();
  const { shape, value } = props;
  const current = value === undefined ? undefined : branchOf(shape, value);
  const offered = shape.branches.some((branch) => branch.kind === 'record' || branch.kind === 'group') ? props.templates : [];
  const choices: { readonly value: string; readonly label: string }[] = [
    ...(shape.off === undefined ? [] : [{ value: 'off', label: translate('props.shape.off') }]),
    ...shape.branches.map((branch, index) => ({ value: String(index), label: translate(shapeWord(branch)) })),
  ];
  const pick = (choice: string): void => {
    if (choice === 'off') {
      assert(shape.off !== undefined, 'UnionEditor: off is offered only when the type has it');
      props.onChange(offLiteral(shape.off));
      return;
    }
    const template = offered.find((id) => `template:${id}` === choice);
    if (template !== undefined) {
      props.onChange(templateValue(template));
      return;
    }
    const branch = shape.branches[Number(choice)];
    assert(branch !== undefined, 'UnionEditor: a picked branch exists');
    props.onChange(blankOf(branch));
  };
  const chosen = current === undefined ? undefined : String(current);
  const picker =
    offered.length === 0 && choices.length <= 4 ? (
      <SegSwitch options={choices} current={chosen} onPick={pick} />
    ) : (
      <Dropdown
        value={chosen ?? ''}
        ariaLabel={translate('props.shape.choose')}
        placeholder={translate('props.shape.choose')}
        options={[
          ...choices,
          ...offered.map((id) => ({ value: `template:${id}`, label: translate(templateWord(id)), group: translate('props.shape.templates') })),
        ]}
        onChange={pick}
      />
    );
  const branch = typeof current === 'number' ? shape.branches[current] : undefined;
  return (
    <div className="shape-union">
      {picker}
      {branch !== undefined && <ShapeEditor {...props} shape={branch} templates={[]} depth={props.depth + 1} />}
    </div>
  );
}

// Fields the designer names: one flat row each (grip, name, the value inline when it is one line, its
// kind, ×), reordered by dragging with the Navigator's line. A value that is a group or a list opens
// beneath its row, indented as the Navigator indents a child: never a box in a box.
function RecordEditor(props: EditorProps & { readonly valueShape: ValueShape | undefined }) {
  const translate = useTranslate();
  const fields = props.value?.kind === 'record' ? props.value.fields : [];
  const set = (next: readonly LiteralField[]): void => props.onChange({ kind: 'record', fields: next });
  const reorder = useListReorder({ count: fields.length, onMove: (source, gap) => set(movedItem(fields, source, gap)) });
  return (
    <div className="shape-rows">
      {fields.map((field, index) => {
        const named = field.key === '' ? translate('props.shape.fieldName') : field.key;
        const edge = reorder.dropEdge(index);
        const change = (value: LiteralValue | undefined): void =>
          set(fields.map((entry, at) => (at === index ? { ...entry, value: value ?? blankOf(props.valueShape) } : entry)));
        const editor = <ShapeEditor shape={props.valueShape} value={field.value} name={named} templates={[]} depth={props.depth + 1} onChange={change} />;
        const inline = isInline(props.valueShape, field.value);
        return (
          <div key={index} {...reorder.rowProps(index)} className={`shape-row ${reorder.dragIndex === index ? 'is-dragging' : ''}`}>
            {edge !== undefined && <DropGap edge={edge} />}
            <div className="shape-line">
              <Grip name={named} />
              <input
                className="shape-key"
                value={field.key}
                placeholder={translate('props.shape.fieldName')}
                aria-label={translate('props.shape.fieldName')}
                spellCheck={false}
                onChange={(event) => set(fields.map((entry, at) => (at === index ? { ...entry, key: event.target.value } : entry)))}
              />
              {inline && <span className="shape-inline">{editor}</span>}
              {props.valueShape === undefined && <KindPicker value={field.value} name={named} onChange={change} />}
              <RemoveButton name={named} onRemove={() => set(fields.filter((_, at) => at !== index))} />
            </div>
            {!inline && <div className="shape-children">{editor}</div>}
          </div>
        );
      })}
      <AddButton label={translate('props.shape.addField')} onAdd={() => set([...fields, { key: '', value: blankOf(props.valueShape) }])} />
    </div>
  );
}

// Fields the type names: each a flat row of its name and, when it is one line, its value; an optional one is
// written once it is given.
function GroupEditor(props: EditorProps & { readonly fields: readonly ShapeField[] }) {
  const given = props.value?.kind === 'record' ? props.value.fields : [];
  const set = (name: string, value: LiteralValue | undefined): void => {
    const rest = given.filter((entry) => entry.key !== name);
    const known = props.fields.map((field) => field.name);
    const next = value === undefined ? rest : [...rest, { key: name, value }];
    // The type's order first, then any other field the literal had.
    const sorted = [...next].sort((first, second) => rank(known, first.key) - rank(known, second.key));
    props.onChange({ kind: 'record', fields: sorted });
  };
  return (
    <div className="shape-rows">
      {props.fields.map((field) => {
        const value = given.find((entry) => entry.key === field.name)?.value;
        const editor = (
          <ShapeEditor shape={field.shape} value={value} name={field.name} templates={[]} depth={props.depth + 1} onChange={(next) => set(field.name, next)} />
        );
        const inline = isInline(field.shape, value);
        return (
          <div key={field.name} className="shape-row">
            <div className="shape-line">
              <span className="shape-field-name">
                {field.name}
                {field.optional ? '' : ' *'}
              </span>
              {inline && <span className="shape-inline">{editor}</span>}
            </div>
            {!inline && <div className="shape-children">{editor}</div>}
          </div>
        );
      })}
    </div>
  );
}

function rank(known: readonly string[], key: string): number {
  const at = known.indexOf(key);
  return at < 0 ? known.length : at;
}

// Items, each a flat row: a word or a number inline, a group or a list called by its first words and
// opened beneath its row, indented. Reordered by dragging.
function ListEditor(props: EditorProps & { readonly itemShape: ValueShape | undefined }) {
  const translate = useTranslate();
  const items = props.value?.kind === 'list' ? props.value.items : [];
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  const set = (next: readonly LiteralValue[]): void => props.onChange({ kind: 'list', items: next });
  const reorder = useListReorder({
    count: items.length,
    onMove: (source, gap) => {
      setCollapsed(new Set());
      set(movedItem(items, source, gap));
    },
  });
  const toggle = (index: number): void => {
    const next = new Set(collapsed);
    if (next.has(index)) {
      next.delete(index);
    } else {
      next.add(index);
    }
    setCollapsed(next);
  };
  return (
    <div className="shape-rows">
      {items.map((item, index) => {
        const named = itemLabel(item) ?? translate('props.shape.item', { index: index + 1 });
        const open = !collapsed.has(index);
        const edge = reorder.dropEdge(index);
        const change = (value: LiteralValue | undefined): void => set(items.map((entry, at) => (at === index ? (value ?? blankOf(props.itemShape)) : entry)));
        const editor = <ShapeEditor shape={props.itemShape} value={item} name={named} templates={[]} depth={props.depth + 1} onChange={change} />;
        const inline = isInline(props.itemShape, item);
        return (
          <div key={index} {...reorder.rowProps(index)} className={`shape-row shape-item ${reorder.dragIndex === index ? 'is-dragging' : ''}`}>
            {edge !== undefined && <DropGap edge={edge} />}
            <div className="shape-line">
              <Grip name={named} />
              {inline ? (
                <span className="shape-inline">{editor}</span>
              ) : (
                <button
                  type="button"
                  className="shape-toggle"
                  aria-expanded={open}
                  aria-label={translate(open ? 'props.shape.collapse' : 'props.shape.expand', { name: named })}
                  onClick={() => toggle(index)}
                >
                  {open ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
                  <span className="shape-item-label">{named}</span>
                </button>
              )}
              {props.itemShape === undefined && <KindPicker value={item} name={named} onChange={change} />}
              <RemoveButton name={named} onRemove={() => set(items.filter((_, at) => at !== index))} />
            </div>
            {!inline && open && <div className="shape-children">{editor}</div>}
          </div>
        );
      })}
      <AddButton label={translate('props.shape.addItem')} onAdd={() => set([...items, blankOf(props.itemShape)])} />
    </div>
  );
}

// Whether a value sits on its row's line: one line of words, a number, on/off or an option does; a group,
// a list or a choice of shapes opens beneath the row.
function isInline(shape: ValueShape | undefined, value: LiteralValue | undefined): boolean {
  const resolved = shape ?? anyShape(anyKindOf(value ?? text('')));
  switch (resolved.kind) {
    case 'text':
    case 'number':
    case 'switch':
    case 'choice':
    case 'code':
      return true;
    case 'record':
    case 'group':
    case 'list':
    case 'union':
      return false;
    default: {
      const exhaustive: never = resolved;
      return exhaustive;
    }
  }
}

function Grip(props: { readonly name: string }) {
  const translate = useTranslate();
  return (
    <span className="shape-grip" data-drag-through aria-label={translate('props.shape.drag', { name: props.name })}>
      <DragIcon size={12} />
    </span>
  );
}

// A value of any type: drawn as the kind it holds; the row's kind picker changes the kind.
function AnyEditor(props: EditorProps) {
  const value = props.value ?? text('');
  const shape = anyShape(anyKindOf(value));
  return <ShapeEditor {...props} shape={shape} value={value} />;
}

// The shape a kind is edited as, its items and fields again of any kind.
function anyShape(kind: AnyKind): ValueShape {
  switch (kind) {
    case 'text':
      return { kind: 'text' };
    case 'number':
      return { kind: 'number' };
    case 'switch':
      return { kind: 'switch' };
    case 'list':
      return { kind: 'list', item: undefined };
    case 'record':
      return { kind: 'record', value: undefined };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

// A value's kind as a small icon dropdown (Text, Number, On/Off, List, Group): the icon says the kind, the
// tooltip and the menu say it in words.
function KindPicker(props: { readonly value: LiteralValue; readonly name: string; readonly onChange: (value: LiteralValue) => void }) {
  const translate = useTranslate();
  const current = anyKindOf(props.value);
  const options = ANY_KINDS.map((kind): DropdownOption<AnyKind> => {
    const Icon = CHIP_KIND_ICONS[anyIcon(kind)];
    const label = translate(anyWord(kind));
    return { value: kind, label, title: label, icon: <Icon size={12} /> };
  });
  return (
    <span className="shape-kind">
      <Dropdown
        value={current}
        options={options}
        menuWidthMin={140}
        ariaLabel={translate('props.shape.kindOf', { name: props.name })}
        onChange={(kind) => {
          if (kind !== current) {
            props.onChange(blankOfKind(kind));
          }
        }}
      />
    </span>
  );
}

function anyIcon(kind: AnyKind): 'text' | 'number' | 'boolean' | 'list' | 'object' {
  switch (kind) {
    case 'text':
      return 'text';
    case 'number':
      return 'number';
    case 'switch':
      return 'boolean';
    case 'list':
      return 'list';
    case 'record':
      return 'object';
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function TextInput(props: { readonly value: string; readonly name: string; readonly onChange: (value: string) => void }) {
  return <input className="shape-input" value={props.value} aria-label={props.name} onChange={(event) => props.onChange(event.target.value)} />;
}

// A number is written as typed once it reads as one; a half-typed `-` or `1.` waits.
function NumberInput(props: { readonly value: string; readonly name: string; readonly onChange: Write }) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  return (
    <input
      className="shape-input"
      inputMode="decimal"
      value={draft ?? props.value}
      aria-label={props.name}
      onChange={(event) => {
        const typed = event.target.value.trim();
        setDraft(event.target.value);
        if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(typed)) {
          props.onChange({ kind: 'number', text: typed });
        }
      }}
      onBlur={() => setDraft(undefined)}
    />
  );
}

function SwitchInput(props: { readonly value: boolean | undefined; readonly onChange: (value: boolean) => void }) {
  const translate = useTranslate();
  return (
    <SegSwitch
      options={[
        { value: true, label: translate('props.shape.on') },
        { value: false, label: translate('props.shape.off') },
      ]}
      current={props.value}
      onPick={props.onChange}
    />
  );
}

function AddButton(props: { readonly label: string; readonly onAdd: () => void }) {
  return (
    <button type="button" className="shape-add" onClick={props.onAdd}>
      <PlusIcon size={11} />
      <span>{props.label}</span>
    </button>
  );
}

function RemoveButton(props: { readonly name: string; readonly onRemove: () => void }) {
  const translate = useTranslate();
  return (
    <button
      type="button"
      className="shape-remove"
      aria-label={translate('props.shape.remove', { name: props.name })}
      data-tooltip={translate('props.shape.remove', { name: props.name })}
      onClick={props.onRemove}
    >
      <CloseIcon size={10} />
    </button>
  );
}

/** A shape in people's words, for the shape picker. */
export function shapeWord(shape: ValueShape): MessageKey {
  switch (shape.kind) {
    case 'record':
    case 'group':
      return 'props.shape.oneItem';
    case 'list':
      return 'props.shape.list';
    case 'text':
    case 'code':
      return 'props.shape.text';
    case 'number':
      return 'props.shape.number';
    case 'switch':
      return 'props.shape.switch';
    case 'choice':
      return 'props.shape.choice';
    case 'union':
      return 'props.shape.choose';
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

function anyWord(kind: AnyKind): MessageKey {
  switch (kind) {
    case 'text':
      return 'props.shape.text';
    case 'number':
      return 'props.shape.number';
    case 'switch':
      return 'props.shape.switch';
    case 'list':
      return 'props.shape.list';
    case 'record':
      return 'props.shape.group';
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function templateWord(id: ShapeTemplateId): MessageKey {
  switch (id) {
    case 'organization':
      return 'props.shape.template.organization';
    case 'localBusiness':
      return 'props.shape.template.localBusiness';
    case 'faqPage':
      return 'props.shape.template.faqPage';
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}
