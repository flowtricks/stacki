// A list of records in the Variables section (`const features = [{ heading, icon, text }, …]`), edited as rows.
//
// Each item is a flat row (grip, its first words as its name, ×) with its fields indented beneath it, as the
// Navigator indents a child: never a box in a box. Rows move by dragging only, with the Navigator's blue line; + Add
// item writes a row shaped like the others (recordsModel.ts newRowText).
//
// Each field is drawn by what it holds: words in a text box, a number in a number box, a switch, a name the page
// reads (`featureFocus`, `lorem`) in a picker of the names of its kind (images with their thumbnails, variables with
// their values), and code (`lorem.replace(…)`) in a small highlighted code field, that one cell only. The kind
// beside a field switches it between those.
//
// An edit is the new text of the value with only the changed bytes spliced in (recordsModel.ts recordsEdited); the
// planner writes the smallest change of the file from it, so formatting and comments elsewhere stay as written.
import { useEffect, useMemo, useState } from 'react';
import type { Completion } from '@codemirror/autocomplete';
import { assert } from '../../../../shared/core/assert';
import type { StaticField, StaticValue } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import {
  cellKindOf,
  cellOf,
  cellText,
  recordsEdited,
  type CellInput,
  type CellProblem,
  type RecordColumn,
  type RecordEdit,
  type RecordsModel,
  type RecordValue,
  type ValueText,
} from '../../../../shared/engine/frontmatterManager/recordsModel';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import Dropdown, { type DropdownOption } from '../../../ui/Dropdown';
import ExprInput from '../../../ui/ExprInput';
import { DropGap } from '../../../ui/DropLine';
import { Switch } from '../../../ui/Switch';
import useListReorder from '../../../ui/useListReorder';
import { reportActionToast } from '../../../ui/errorNotices';
import { CHIP_KIND_ICONS } from '../../../ui/chipKind/chipIcons';
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, DragIcon, FrontmatterVariableIcon, PlusIcon } from '../../../ui/Icons';
import AssetPreview from './AssetPreview';
import type { FrontmatterManagerHost } from './managerHost';
import { fittingNames, type ScopeFamily, type ScopeName } from './recordScope';
import './recordsField.css';

export interface RecordsFieldProps {
  readonly records: RecordsModel;
  /** The list as the file writes it, and where it starts. */
  readonly place: ValueText;
  /** The names a cell may read (recordScope.ts scopeNamesFor). */
  readonly names: readonly ScopeName[];
  readonly host: FrontmatterManagerHost;
  readonly label: string;
  readonly disabled: boolean;
  /** Writes the whole new value; the planner turns it into the smallest edit. */
  readonly onChange: (text: string) => void;
}

/** The kinds a field can be switched to; `code` is any value the other controls cannot draw. */
type FieldKind = 'text' | 'number' | 'switch' | 'reference' | 'code';
const FIELD_KINDS = ['text', 'number', 'switch', 'reference', 'code'] as const satisfies readonly FieldKind[];

export default function RecordsField(props: RecordsFieldProps) {
  const translate = useTranslate();
  const { records } = props;
  const rows = records.rows;
  assert(rows.length > 0, 'RecordsField: a list of records has a row');
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  // Fields shown as code although their value reads as a literal, after Code was picked from their kind.
  const [asCode, setAsCode] = useState<ReadonlySet<string>>(new Set());
  const edit = (change: RecordEdit): void => {
    const result = recordsEdited(records, props.place, change);
    if (result.ok) {
      props.onChange(result.value);
      return;
    }
    switch (result.error.code) {
      case 'no-change':
        return;
      case 'no-row':
      case 'stale':
        reportActionToast(translate('frontmatter.records.stale'), 'error', []);
        return;
      default: {
        const exhaustive: never = result.error;
        return exhaustive;
      }
    }
  };
  const reorder = useListReorder({
    count: rows.length,
    disabled: props.disabled,
    onMove: (source, gap) => {
      setClosed(new Set());
      setAsCode(new Set());
      edit({ kind: 'move', source, gap });
    },
  });
  const toggle = (index: number): void => {
    const next = new Set(closed);
    if (next.has(index)) {
      next.delete(index);
    } else {
      next.add(index);
    }
    setClosed(next);
  };
  return (
    <div className="fm-records" aria-label={props.label}>
      {rows.map((row, index) => {
        const named = rowName(row, records.columns) ?? translate('props.shape.item', { index: index + 1 });
        const open = !closed.has(index);
        const edge = reorder.dropEdge(index);
        return (
          <div
            key={`${index}:${row.span.from}`}
            {...reorder.rowProps(index)}
            className={`fm-record ${reorder.dragIndex === index ? 'is-dragging' : ''}`}
            data-fm-record={index}
          >
            {edge !== undefined && <DropGap edge={edge} />}
            <div className="fm-record-line">
              {!props.disabled && (
                <span className="fm-record-grip" data-drag-through aria-label={translate('props.shape.drag', { name: named })}>
                  <DragIcon size={12} />
                </span>
              )}
              <button
                type="button"
                className="fm-record-toggle"
                aria-expanded={open}
                aria-label={translate(open ? 'props.shape.collapse' : 'props.shape.expand', { name: named })}
                onClick={() => toggle(index)}
              >
                {open ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
                <span className="fm-record-name">{named}</span>
              </button>
              {!props.disabled && rows.length > 1 && (
                <button
                  type="button"
                  className="fm-record-remove"
                  aria-label={translate('props.shape.remove', { name: named })}
                  data-tooltip={translate('props.shape.remove', { name: named })}
                  onClick={() => edit({ kind: 'remove', row: index })}
                >
                  <CloseIcon size={10} />
                </button>
              )}
            </div>
            {open && (
              <div className="fm-record-fields">
                {records.columns.map((column) => {
                  const codeKey = `${index}:${column.key}`;
                  return (
                    <FieldRow
                      key={column.key}
                      column={column}
                      cell={cellOf(row, column.key)}
                      quote={records.quote}
                      names={props.names}
                      host={props.host}
                      place={props.place}
                      disabled={props.disabled}
                      shownAsCode={asCode.has(codeKey)}
                      onShowCode={() => setAsCode(new Set([...asCode, codeKey]))}
                      onWrite={(text) => edit({ kind: 'cell', row: index, key: column.key, text })}
                    />
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!props.disabled && rows.length < FRONTMATTER_MANAGER_LIMITS.valueEntriesMax && (
        <button type="button" className="fm-record-add" onClick={() => edit({ kind: 'add' })}>
          <PlusIcon size={11} />
          <span>{translate('props.shape.addItem')}</span>
        </button>
      )}
    </div>
  );
}

interface FieldRowProps {
  readonly column: RecordColumn;
  /** The row's field, or undefined when the row does not write this key yet. */
  readonly cell: StaticField | undefined;
  readonly quote: '"' | "'" | '`';
  readonly names: readonly ScopeName[];
  readonly host: FrontmatterManagerHost;
  readonly place: ValueText;
  readonly disabled: boolean;
  readonly shownAsCode: boolean;
  readonly onShowCode: () => void;
  readonly onWrite: (text: string) => void;
}

// One field: its key, its value's control, and its kind.
function FieldRow(props: FieldRowProps) {
  const translate = useTranslate();
  const { column, cell } = props;
  const value = cell?.value;
  const kind: FieldKind = props.shownAsCode ? 'code' : fieldKindOf(value === undefined ? column.kind : cellKindOf(value));
  const written = value === undefined ? '' : props.place.text.slice(value.span.from - props.place.from, value.span.to - props.place.from);
  const write = (input: CellInput): void => {
    const text = cellText(input, value?.kind === 'string' ? value.quote : props.quote);
    if (text.ok) {
      props.onWrite(text.value);
    } else {
      reportActionToast(translate(cellProblemKey(text.error), { name: column.key }), 'error', []);
    }
  };
  const switchKind = (next: FieldKind): void => {
    if (next === kind) {
      return;
    }
    if (next === 'code') {
      props.onShowCode();
      return;
    }
    const input = convertedInput(next, value, { column, names: props.names });
    if (input === undefined) {
      reportActionToast(translate('frontmatter.records.noNames'), 'error', []);
      return;
    }
    write(input);
  };
  return (
    <div className="fm-record-field" data-fm-field={column.key}>
      <span className="fm-record-key" data-tooltip={column.key}>
        {column.key}
      </span>
      <span className="fm-record-value">
        <FieldControl {...props} kind={kind} value={value} written={written} label={column.key} onInput={write} />
      </span>
      {!props.disabled && <KindPicker kind={kind} label={column.key} onChange={switchKind} />}
    </div>
  );
}

function FieldControl(
  props: FieldRowProps & {
    readonly kind: FieldKind;
    readonly value: StaticValue | undefined;
    readonly written: string;
    readonly label: string;
    readonly onInput: (input: CellInput) => void;
  },
) {
  const { value, kind } = props;
  switch (kind) {
    case 'text':
      return (
        <CommitInput
          value={value?.kind === 'string' ? value.value : ''}
          label={props.label}
          disabled={props.disabled}
          onCommit={(next) => props.onInput({ kind: 'text', value: next })}
        />
      );
    case 'number':
      return (
        <CommitInput
          value={value?.kind === 'number' ? String(value.value) : ''}
          label={props.label}
          disabled={props.disabled}
          numeric={true}
          onCommit={(next) => props.onInput({ kind: 'number', value: next.trim() === '' ? Number.NaN : Number(next) })}
        />
      );
    case 'switch':
      return (
        <span className="fm-record-switch">
          <Switch
            label={props.label}
            checked={value?.kind === 'boolean' && value.value}
            disabled={props.disabled}
            onToggle={() => props.onInput({ kind: 'switch', value: !(value?.kind === 'boolean' && value.value) })}
          />
        </span>
      );
    case 'reference':
      return (
        <ReferencePicker
          current={value?.kind === 'reference' ? value.name : undefined}
          names={props.names}
          host={props.host}
          label={props.label}
          disabled={props.disabled}
          onPick={(name) => props.onInput({ kind: 'reference', name })}
        />
      );
    case 'code':
      return (
        <CodeCell
          written={props.written}
          names={props.names}
          label={props.label}
          disabled={props.disabled}
          onCommit={(text) => props.onInput({ kind: 'code', text })}
        />
      );
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

// A box that commits on Enter and when it loses focus, so a typed word is one undo step, not one per letter.
function CommitInput(props: {
  readonly value: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly numeric?: boolean;
  readonly onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  const commit = (): void => {
    if (draft !== props.value) {
      props.onCommit(draft);
    }
  };
  return (
    <input
      className="fm-record-input"
      aria-label={props.label}
      value={draft}
      disabled={props.disabled}
      inputMode={props.numeric === true ? 'decimal' : undefined}
      maxLength={FRONTMATTER_MANAGER_LIMITS.valueCharsMax}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'Escape') {
          setDraft(props.value);
        }
      }}
    />
  );
}

// The names of the cell's kind, chosen from the app's dropdown: an image wears its thumbnail, a variable its value.
function ReferencePicker(props: {
  readonly current: string | undefined;
  readonly names: readonly ScopeName[];
  readonly host: FrontmatterManagerHost;
  readonly label: string;
  readonly disabled: boolean;
  readonly onPick: (name: string) => void;
}) {
  const translate = useTranslate();
  const offered = fittingNames(props.names, props.current);
  const options = offered.map((entry): DropdownOption<string> => ({
    value: entry.name,
    label: entry.name,
    group: translate(FAMILY_LABELS[entry.family]),
    icon: <NameIcon entry={entry} host={props.host} />,
    ...(entry.preview === undefined ? {} : { description: entry.preview, keywords: entry.preview }),
    ...(entry.spec === undefined ? {} : { hint: fileName(entry.spec) }),
  }));
  // A name the page reads that is not in the list (a global, or one declared later) is still shown as written.
  const known = props.current === undefined || offered.some((entry) => entry.name === props.current);
  const shown =
    known || props.current === undefined ? options : [{ value: props.current, label: props.current, icon: <FrontmatterVariableIcon size={12} /> }, ...options];
  return (
    <Dropdown
      className="fm-record-reference"
      value={props.current ?? ''}
      options={shown}
      ariaLabel={props.label}
      placeholder={translate('frontmatter.records.choose')}
      disabled={props.disabled}
      searchable={shown.length > 8}
      optionLayout={offered.some((entry) => entry.preview !== undefined) ? 'stacked' : 'line'}
      menuWidthMin={240}
      onChange={(name) => {
        if (name !== props.current) {
          props.onPick(name);
        }
      }}
    />
  );
}

function NameIcon({ entry, host }: { readonly entry: ScopeName; readonly host: FrontmatterManagerHost }) {
  switch (entry.family) {
    case 'image':
      return entry.spec === undefined ? <ImageKindIcon /> : <AssetPreview spec={entry.spec} host={host} />;
    case 'variable':
      return <FrontmatterVariableIcon size={12} />;
    case 'component': {
      const Icon = CHIP_KIND_ICONS.component;
      return <Icon size={12} />;
    }
    case 'file': {
      const Icon = CHIP_KIND_ICONS.function;
      return <Icon size={12} />;
    }
    default: {
      const exhaustive: never = entry.family;
      return exhaustive;
    }
  }
}

function ImageKindIcon() {
  const Icon = CHIP_KIND_ICONS.image;
  return <Icon size={12} />;
}

// One cell written as code, in a small highlighted code field; the rest of the row stays controls. It commits on
// Enter and on leaving it, and code that is not one expression is refused with a toast, never written.
function CodeCell(props: {
  readonly written: string;
  readonly names: readonly ScopeName[];
  readonly label: string;
  readonly disabled: boolean;
  readonly onCommit: (text: string) => void;
}) {
  const completions = useMemo(
    (): readonly Completion[] => props.names.map((entry) => ({ label: entry.name, type: entry.family === 'variable' ? 'variable' : 'class' })),
    [props.names],
  );
  if (props.disabled) {
    return <ExprInput value={props.written} syncValue={props.written} language="typescript" ariaLabel={props.label} className="fm-record-code" />;
  }
  return (
    <ExprInput
      value={props.written}
      syncValue={props.written}
      language="typescript"
      ariaLabel={props.label}
      className="fm-record-code"
      multiline={props.written.includes('\n')}
      completions={completions}
      onCommit={(text) => {
        if (text.trim() !== props.written.trim()) {
          props.onCommit(text);
        }
      }}
    />
  );
}

// The kind as a small icon dropdown: the icon says the kind, the tooltip and the menu say it in words.
function KindPicker(props: { readonly kind: FieldKind; readonly label: string; readonly onChange: (kind: FieldKind) => void }) {
  const translate = useTranslate();
  const options = FIELD_KINDS.map((kind): DropdownOption<FieldKind> => {
    const label = translate(KIND_LABELS[kind]);
    return { value: kind, label, title: label, icon: <KindIcon kind={kind} /> };
  });
  return (
    <span className="fm-record-kind">
      <Dropdown
        value={props.kind}
        options={options}
        menuWidthMin={140}
        ariaLabel={translate('props.shape.kindOf', { name: props.label })}
        onChange={props.onChange}
      />
    </span>
  );
}

function KindIcon({ kind }: { readonly kind: FieldKind }) {
  switch (kind) {
    case 'text': {
      const Icon = CHIP_KIND_ICONS.text;
      return <Icon size={12} />;
    }
    case 'number': {
      const Icon = CHIP_KIND_ICONS.number;
      return <Icon size={12} />;
    }
    case 'switch': {
      const Icon = CHIP_KIND_ICONS.boolean;
      return <Icon size={12} />;
    }
    case 'reference':
      return <FrontmatterVariableIcon size={12} />;
    case 'code': {
      const Icon = CHIP_KIND_ICONS.expression;
      return <Icon size={12} />;
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

const KIND_LABELS: Readonly<Record<FieldKind, MessageKey>> = {
  text: 'props.shape.text',
  number: 'props.shape.number',
  switch: 'props.shape.switch',
  reference: 'frontmatter.records.kind.reference',
  code: 'frontmatter.records.kind.code',
};

const FAMILY_LABELS: Readonly<Record<ScopeFamily, MessageKey>> = {
  image: 'frontmatter.records.family.image',
  variable: 'frontmatter.records.family.variable',
  component: 'frontmatter.records.family.component',
  file: 'frontmatter.records.family.file',
};

function fieldKindOf(kind: ReturnType<typeof cellKindOf>): FieldKind {
  switch (kind) {
    case 'text':
      return 'text';
    case 'number':
      return 'number';
    case 'switch':
      return 'switch';
    case 'reference':
      return 'reference';
    case 'null':
    case 'expression':
    case 'list':
    case 'object':
      return 'code';
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

// What a field switched to `kind` starts as: its words or number carried over where they read as the new kind, the
// name most of its column reads for a reference (else the first name of the page), else the new kind's blank.
// Undefined when a reference is asked for and the page has no name to read.
function convertedInput(
  kind: Exclude<FieldKind, 'code'>,
  value: StaticValue | undefined,
  scope: { readonly column: RecordColumn; readonly names: readonly ScopeName[] },
): CellInput | undefined {
  switch (kind) {
    case 'text':
      return { kind: 'text', value: value?.kind === 'number' ? String(value.value) : '' };
    case 'number': {
      const parsed = value?.kind === 'string' ? Number(value.value) : Number.NaN;
      return { kind: 'number', value: value?.kind === 'string' && value.value.trim() !== '' && Number.isFinite(parsed) ? parsed : 0 };
    }
    case 'switch':
      return { kind: 'switch', value: false };
    case 'reference': {
      const name = scope.column.reference ?? scope.names[0]?.name;
      return name === undefined ? undefined : { kind: 'reference', name };
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function cellProblemKey(problem: CellProblem): MessageKey {
  switch (problem.code) {
    case 'empty-code':
      return 'frontmatter.records.emptyCode';
    case 'invalid-code':
      return 'frontmatter.records.invalidCode';
    case 'invalid-name':
      return 'frontmatter.records.invalidCode';
    case 'not-a-number':
      return 'frontmatter.records.notANumber';
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

// A row's name: the first words it holds, as the Navigator names an element by its text.
function rowName(row: RecordValue, columns: readonly RecordColumn[]): string | undefined {
  for (const column of columns) {
    const cell = cellOf(row, column.key)?.value;
    if (cell?.kind === 'string' && cell.value.trim() !== '') {
      return cell.value;
    }
  }
  return undefined;
}

function fileName(spec: string): string {
  return spec.split('/').pop() ?? spec;
}
