// The Variables section: every top-level `const`, `let` and `var` of the frontmatter, one row each with its type's
// icon and its name. A simple value is edited on its own row (words, a number, a switch at the row's end; code shows
// its expression); a list or an object is a disclosure, closed at first with what it holds summed up ("5 items"),
// open to edit its items. A list of records (objects) is edited as rows of fields (RecordsField.tsx), where a field
// that reads a name or holds code is one cell of its own, never a reason to show the whole list as code. Whether each is open is kept for the session, per page; a variable added here opens. Rename renames every read; Delete asks
// first; a move is refused when a declaration would come before something it reads (reorderStatement.ts). Add
// variable writes a new `const` of the kind chosen, with a name nothing on the page uses.
import { useEffect, useRef, useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { FrontmatterInventory, ManagedImport, ManagedVariable } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { NEW_VARIABLE_KINDS, type NewVariableKind } from '../../../../shared/engine/frontmatterManager/addVariable';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import { frontmatterLines } from '../../../../shared/engine/frontmatterManager/frontmatterLines';
import Menu from '../../../ui/Menu';
import { CHIP_KIND_ICONS } from '../../../ui/chipKind/chipIcons';
import { CmsIcon, FrontmatterVariableIcon, BracesIcon, ExternalIcon, PencilIcon, ReplaceIcon, TrashIcon } from '../../../ui/Icons';
import { confirmDialog } from '../../../ui/ConfirmDialog';
import { CodeInline } from '../../../ui/CodeBlock';
import TipAnchor from '../../../ui/TipAnchor';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import ManagedRow from './ManagedRow';
import ManagedSection from './ManagedSection';
import VariableField from './VariableField';
import RecordsField from './RecordsField';
import { scopeNamesFor } from './recordScope';
import { readRecords } from '../../../../shared/engine/frontmatterManager/recordsModel';
import { askDelete } from './deleteConsent';
import { applyOperation, type Acting } from './importOperations';
import type { FrontmatterManagerHost } from './managerHost';
import { rowUsage, usageCount, usagesOf } from './rowUsage';
import { settleFrontmatterReveal, useFrontmatterReveal } from '../frontmatterVariable';
import { codeExpressionOf, importedCallOf, type ImportedCall } from './codeVariable';
import { openAtDeclaration, requestFileSwitch } from './OtherFilesSection';
import { rowElement } from './rowElement';
import { refOf } from './importOperations';
import { ContentCollectionIcon } from '../../../ui/ElementIcons';
import { markedQueryLabel, markedQueryOf } from './markedQuery';

// How long a variable a data picker asked for stays marked, in milliseconds.
const REVEAL_MARK_MS = 2400;

const KIND_LABELS: Readonly<Record<NewVariableKind, MessageKey>> = {
  text: 'frontmatter.kind.text',
  number: 'frontmatter.kind.number',
  switch: 'frontmatter.kind.switch',
  list: 'frontmatter.kind.list',
  object: 'frontmatter.kind.object',
};

export default function VariablesSection(props: {
  readonly host: FrontmatterManagerHost;
  readonly inventory: FrontmatterInventory;
  /** The file imports a variable holds alone, shown with it (importFold.ts). */
  readonly folded: ReadonlyMap<string, readonly ManagedImport[]>;
  readonly projectPath: string | undefined;
  readonly filePath: string | undefined;
}) {
  const { host, inventory } = props;
  const translate = useTranslate();
  const acting: Acting = { host, inventory, translate };
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [adding, setAdding] = useState<HTMLElement | undefined>(undefined);
  // A data picker's "Edit species in Frontmatter" (frontmatterVariable.ts) names a variable: open this section, scroll to
  // its row and mark it for a moment, then let the ask go. Several asks in a row each restart the mark.
  const reveal = useFrontmatterReveal();
  const rootRef = useRef<HTMLDivElement>(null);
  const revealSerial = reveal?.serial;
  const revealName = reveal?.name;
  useEffect(() => {
    if (reveal === undefined) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      const row = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-fm-variable]') ?? [])].find(
        (node) => node.getAttribute('data-fm-variable') === reveal.name,
      );
      row?.scrollIntoView({ block: 'nearest' });
    });
    const timer = window.setTimeout(() => settleFrontmatterReveal(reveal), REVEAL_MARK_MS);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      settleFrontmatterReveal(reveal);
    };
    // The serial tells two asks for one name apart; the name and serial are all this effect reads of the ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `reveal` is rebuilt with every ask; its serial and name are the dependencies.
  }, [revealSerial, revealName]);
  const editable = host.apply !== undefined && inventory.valid;
  const rows = inventory.variables;
  const disclosures = useDisclosures(host.pagePath, rows);
  // A data picker's ask for a list or an object opens it, so what it asked to edit is in view.
  const openRevealed = disclosures.set;
  useEffect(() => {
    if (revealName !== undefined) {
      openRevealed(revealName, 'open');
    }
    // Each ask (its serial) opens its variable once; the opener is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the serial and name are what an ask changes.
  }, [revealSerial, revealName]);
  // Imports to remove once the variable that held them alone is gone: the page is read again after the variable's
  // delete, and an import nothing reads any more is then removed as its own step.
  const [dropping, setDropping] = useState<readonly ManagedImport[]>([]);
  useEffect(() => {
    if (dropping.length === 0) {
      return;
    }
    for (const entry of dropping) {
      const now = inventory.imports.find((candidate) => candidate.spec === entry.spec);
      const names = now?.bindings.map((binding) => binding.local) ?? [];
      if (now !== undefined && usageCount(inventory, names) === 0) {
        applyOperation(acting, { kind: 'remove-import', entry: refOf(now), withUses: false });
      }
    }
    setDropping([]);
    // Runs once the page is read again after the delete; `acting` is rebuilt each render from the same inventory.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inventory is what changes when the page is read again.
  }, [inventory]);
  const source = host.file?.source ?? '';
  const move = (source: number, target: number): void => {
    const moving = rows[source];
    const beside = target > source ? rows[target - 1] : rows[target];
    if (moving !== undefined && beside !== undefined && target !== source && target !== source + 1) {
      applyOperation(acting, { kind: 'move-variable', from: moving.name, to: beside.name });
    }
  };
  const remove = async (variable: ManagedVariable): Promise<void> => {
    const choice = await askDelete({
      name: variable.name,
      count: usageCount(inventory, [variable.name]),
      usages: usagesOf(inventory, [variable.name]),
      instances: false,
      translate,
    });
    if (choice === 'cancel') {
      return;
    }
    // An import only this variable read is left unread by the delete: ask whether it goes too.
    const held = props.folded.get(variable.name) ?? [];
    const dropImports =
      held.length > 0 &&
      (await confirmDialog({
        title: translate('frontmatter.fold.removeImport.title', { spec: held.map((entry) => entry.spec).join(', ') }),
        body: translate('frontmatter.fold.removeImport.body'),
        confirmLabel: translate('frontmatter.fold.removeImport.confirm'),
        cancelLabel: translate('frontmatter.fold.removeImport.keep'),
      })) === true;
    if (applyOperation(acting, { kind: 'remove-variable', name: variable.name, withUses: choice === 'with-uses' }) && dropImports) {
      setDropping(held);
    }
  };
  return (
    <div ref={rootRef}>
      <ManagedSection
        id="frontmatter-variables"
        title={translate('frontmatter.section.variables')}
        icon={<FrontmatterVariableIcon size={12} />}
        rows={rows}
        shownMax={FRONTMATTER_MANAGER_LIMITS.variablesMax}
        omitted={inventory.variablesOmitted}
        openAtFirst={true}
        openWhen={revealSerial}
        onMove={editable && rows.length > 1 ? move : undefined}
        add={editable ? { label: translate('frontmatter.add.variable'), onAdd: (anchor) => setAdding(anchor) } : undefined}
        renderRow={(variable, index, reorder) => {
          // A value written as code is still a name: renaming it renames its reads and leaves its code as written.
          const renamable = editable && !(variable.value.kind === 'code' && variable.value.reason === 'destructured');
          const valueSource = variable.valueSpan === undefined ? variable.text : source.slice(variable.valueSpan.from, variable.valueSpan.to);
          // Opens the frontmatter on this variable's lines, centred and banded; at the top when they cannot be told.
          const openCode = host.openCode;
          const editCode =
            openCode === undefined
              ? undefined
              : () => {
                  const lines = frontmatterLines(source, inventory.frontmatter, variable.statement);
                  openCode(lines === undefined ? undefined : { line: lines.line, lineLast: lines.lineLast });
                };
          const rename = renamable && {
            label: translate('frontmatter.rename'),
            icon: <PencilIcon size={13} />,
            onSelect: () => setRenaming(variable.name),
          };
          const removal = editable &&
            !variable.shared && {
              label: translate('frontmatter.remove'),
              icon: <TrashIcon size={13} />,
              danger: true,
              onSelect: () => void remove(variable),
            };
          const rowProps = {
            leading: <VariableIcon variable={variable} />,
            name: variable.name,
            rowKey: `variable:${variable.name}`,
            usage: rowUsage(inventory, [variable.name], { translate, instances: false }),
            reorder: variable.shared ? undefined : reorder,
            onMove: (step: -1 | 1) => move(index, step < 0 ? index - 1 : index + 2),
            onOpen: editCode,
            onDelete: editable && !variable.shared ? () => void remove(variable) : undefined,
            onRename: renamable ? (to: string) => applyOperation(acting, { kind: 'rename', from: variable.name, to }) : undefined,
            renaming: renaming === variable.name,
            onRenameDone: () => setRenaming(undefined),
          };
          const className = revealName === variable.name ? 'fm-variable fm-variable-revealed' : 'fm-variable';
          if (variable.value.kind === 'code') {
            // A value written as code is one item: its name and its expression on one row; Edit code and Go to file,
            // the ways to change it, are in the row's menu.
            const expression = codeExpressionOf(variable, source);
            const query = markedQueryOf(statementLine(source, variable.statement), expression);
            if (query !== undefined) {
              // Stacki's own query line (markedQuery.ts): named for what it reads, read-only, opened in the CMS.
              const { openCollection } = host;
              const openInCms =
                openCollection === undefined ? undefined : () => openCollection(query.collection, query.kind === 'entry' ? query.id : undefined);
              return (
                <div
                  key={`${variable.statement.from}:${variable.name}`}
                  className={`${className} fm-variable-code fm-variable-query`}
                  data-fm-variable={variable.name}
                >
                  <ManagedRow
                    {...rowProps}
                    leading={<ContentCollectionIcon size={14} />}
                    detail={markedQueryLabel(query, translate)}
                    tip={translate('frontmatter.query.tip')}
                    reorder={undefined}
                    onMove={undefined}
                    onDelete={undefined}
                    onRename={undefined}
                    onOpen={openInCms ?? editCode}
                    actions={[
                      openInCms !== undefined && { label: translate('frontmatter.query.openInCms'), icon: <CmsIcon size={13} />, onSelect: openInCms },
                      editCode !== undefined && { label: translate('frontmatter.editCode'), icon: <BracesIcon size={13} />, onSelect: editCode },
                    ]}
                  />
                </div>
              );
            }
            const call = importedCallOf(expression, inventory.imports);
            const held = props.folded.get(variable.name) ?? [];
            const goToFile = call === undefined ? heldFileOpener(host, held[0]) : importedFileOpener(host, inventory.imports, call);
            // What the import's own row offered, for an import this variable holds alone: Switch file… (its picker is
            // the Other files section's).
            const switchHeld = held[0];
            const switchFile = editable &&
              switchHeld !== undefined &&
              host.findFiles !== undefined && {
                label: translate('frontmatter.switch.file'),
                icon: <ReplaceIcon size={13} />,
                onSelect: () => {
                  const anchor = rowElement(`variable:${variable.name}`);
                  if (anchor !== undefined) {
                    requestFileSwitch(switchHeld, anchor);
                  }
                },
              };
            return (
              <div key={`${variable.statement.from}:${variable.name}`} className={`${className} fm-variable-code`} data-fm-variable={variable.name}>
                <ManagedRow
                  {...rowProps}
                  badge={expression === undefined ? undefined : <CodeExpression expression={expression} from={held.map((entry) => entry.spec)} />}
                  actions={[
                    editCode !== undefined && { label: translate('frontmatter.editCode'), icon: <BracesIcon size={13} />, onSelect: editCode },
                    goToFile !== undefined && { label: translate('frontmatter.goToFile'), icon: <ExternalIcon size={13} />, onSelect: goToFile },
                    switchFile,
                    rename,
                    removal,
                  ]}
                />
              </div>
            );
          }
          const actions = [
            editCode !== undefined && { label: translate('frontmatter.editInCode'), icon: <BracesIcon size={13} />, onSelect: editCode },
            rename,
            removal,
          ];
          const records = variable.value.kind === 'data' ? readRecords(variable.value.value) : undefined;
          const field =
            records?.ok === true ? (
              <RecordsField
                records={records.value}
                place={{ text: source.slice(records.value.list.span.from, records.value.list.span.to), from: records.value.list.span.from }}
                names={scopeNamesFor(inventory, variable.name)}
                host={host}
                label={variable.name}
                disabled={!editable}
                onChange={(text) => applyOperation(acting, { kind: 'value', name: variable.name, text })}
              />
            ) : (
              <VariableField
                variable={variable}
                source={valueSource}
                projectPath={props.projectPath}
                filePath={props.filePath}
                disabled={!editable}
                onChange={(text) => applyOperation(acting, { kind: 'value', name: variable.name, text })}
              />
            );
          const summary = summaryOf(variable, translate);
          if (summary === undefined) {
            // A simple value is edited on the row itself, at its end.
            return (
              <div key={`${variable.statement.from}:${variable.name}`} className={className} data-fm-variable={variable.name}>
                <ManagedRow {...rowProps} actions={actions} trailing={<span className="fm-row-value">{field}</span>} />
              </div>
            );
          }
          const open = disclosures.isOpen(variable.name);
          return (
            <div key={`${variable.statement.from}:${variable.name}`} className={className} data-fm-variable={variable.name}>
              <ManagedRow {...rowProps} actions={actions} disclosure={{ open, summary, onToggle: (next) => disclosures.set(variable.name, next) }} />
              {open && <div className="fm-variable-value">{field}</div>}
            </div>
          );
        }}
      >
        <Menu
          open={adding !== undefined}
          anchor={adding}
          label={translate('frontmatter.add.variable')}
          onClose={() => setAdding(undefined)}
          entries={NEW_VARIABLE_KINDS.map((kind) => ({
            kind: 'item' as const,
            id: kind,
            label: translate(KIND_LABELS[kind]),
            icon: <KindIcon kind={kind} />,
            onSelect: () => applyOperation(acting, { kind: 'add-variable', variableKind: kind }),
          }))}
        />
      </ManagedSection>
    </div>
  );
}

// The statement's last line, through its end, so a trailing `// stacki:query` mark is read with it. Only that line: the
// statement's span starts with the comment above it, which can be the line before's own trailing mark.
function statementLine(source: string, statement: { readonly from: number; readonly to: number }): string {
  assert(statement.from < statement.to, 'A statement has text');
  const last = statement.to - 1;
  const start = source.lastIndexOf('\n', last) + 1;
  const end = source.indexOf('\n', last);
  assert(start <= last + 1, 'The last line starts before the statement ends');
  return source.slice(Math.max(start, statement.from), end === -1 ? source.length : end);
}

// What a list or an object holds, said on its closed row; undefined for a simple value, which is edited on its row.
function summaryOf(variable: ManagedVariable, translate: ReturnType<typeof useTranslate>): string | undefined {
  if (variable.value.kind !== 'data') {
    return undefined;
  }
  const value = variable.value.value;
  if (value.kind === 'array') {
    return translate('frontmatter.summary.items', { count: value.items.length });
  }
  if (value.kind === 'object') {
    return translate('frontmatter.summary.fields', { count: value.fields.length });
  }
  return undefined;
}

// Which lists and objects are open, kept for the session by page and name, so a redraw, another tab of the panel or a
// return to the page finds them as they were left. Closed at first; one that appears while the page is shown (added
// here, or typed in the code) opens, since it was just made to be filled in.
const OPEN_VARIABLES = new Map<string, boolean>();
type Disclosure = 'open' | 'closed';
const OPEN_VARIABLES_MAX = 2_000;

function useDisclosures(pagePath: string | undefined, rows: readonly ManagedVariable[]) {
  const [, setVersion] = useState(0);
  const page = pagePath ?? '';
  const known = useRef<{ page: string; names: Set<string> } | undefined>(undefined);
  if (known.current === undefined || known.current.page !== page) {
    known.current = { page, names: new Set(rows.map((row) => row.name)) };
  }
  const seen = known.current;
  const keyOf = (name: string): string => `${page}\n${name}`;
  for (const row of rows) {
    if (!seen.names.has(row.name)) {
      seen.names.add(row.name);
      remember(keyOf(row.name), 'open');
    }
  }
  return {
    isOpen: (name: string): boolean => OPEN_VARIABLES.get(keyOf(name)) === true,
    set: (name: string, state: Disclosure): void => {
      remember(keyOf(name), state);
      setVersion((version) => version + 1);
    },
  };
}

// Kept within its bound: past it, the oldest entries go first (a Map keeps its insertion order).
function remember(key: string, state: Disclosure): void {
  OPEN_VARIABLES.delete(key);
  OPEN_VARIABLES.set(key, state === 'open');
  while (OPEN_VARIABLES.size > OPEN_VARIABLES_MAX) {
    const oldest = OPEN_VARIABLES.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    OPEN_VARIABLES.delete(oldest);
  }
  assert(OPEN_VARIABLES.size <= OPEN_VARIABLES_MAX, 'The open variables stay inside their bound');
}

// Go to file for an imported call: the module the import names, opened on the called name's declaration, centred and
// banded, as an Other files row opens it (OtherFilesSection.tsx openAtDeclaration). Undefined where the host cannot
// resolve or open a file (Studio), so the menu leaves the action out.
function importedFileOpener(host: FrontmatterManagerHost, imports: readonly ManagedImport[], call: ImportedCall): (() => void) | undefined {
  const { resolve, openFile } = host;
  if (resolve === undefined || openFile === undefined) {
    return undefined;
  }
  const entry = imports.find((candidate) => candidate.spec === call.spec);
  const binding = entry?.bindings.find((candidate) => candidate.local === call.local);
  if (entry === undefined || binding === undefined) {
    return undefined;
  }
  // Only the called name, so the module opens on its declaration rather than the import's first name.
  return () => void openAtDeclaration(host, { entry: { ...entry, bindings: [binding] }, resolve, openFile });
}

// Go to file for an import a variable holds alone, where the expression is not a plain call of it (`items.map(…)`).
function heldFileOpener(host: FrontmatterManagerHost, entry: ManagedImport | undefined): (() => void) | undefined {
  const { resolve, openFile } = host;
  if (entry === undefined || resolve === undefined || openFile === undefined) {
    return undefined;
  }
  return () => void openAtDeclaration(host, { entry, resolve, openFile });
}

// The expression a code variable holds, highlighted, on the variable's own row: its first line, cut short with an
// ellipsis, and the whole of it (to a bound) in a tooltip, with the files it alone imports.
function CodeExpression({ expression, from }: { readonly expression: string; readonly from: readonly string[] }) {
  const translate = useTranslate();
  const max = FRONTMATTER_MANAGER_LIMITS.sourceExcerptCharsMax;
  const shown = expression.length > max ? `${expression.slice(0, max)}…` : expression;
  const tip = translate('frontmatter.setInCodeTip', { source: shown });
  return (
    <TipAnchor text={from.length === 0 ? tip : `${tip} ${translate('frontmatter.fold.from', { spec: from.join(', ') })}`} className="fm-code-expression">
      <CodeInline text={shown.split('\n')[0] ?? ''} language="typescript" className="fm-code-expression-source" />
    </TipAnchor>
  );
}

function KindIcon({ kind }: { readonly kind: NewVariableKind }) {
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
    case 'list': {
      const Icon = CHIP_KIND_ICONS.list;
      return <Icon size={12} />;
    }
    case 'object': {
      const Icon = CHIP_KIND_ICONS.object;
      return <Icon size={12} />;
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** The icon of what a variable holds: words, a number, a switch, a list, an object, or code. */
function VariableIcon({ variable }: { readonly variable: ManagedVariable }) {
  if (variable.value.kind === 'code') {
    const Icon = CHIP_KIND_ICONS.expression;
    return <Icon size={12} />;
  }
  const value = variable.value.value;
  switch (value.kind) {
    case 'string':
      return <KindIcon kind="text" />;
    case 'number':
      return <KindIcon kind="number" />;
    case 'boolean':
      return <KindIcon kind="switch" />;
    case 'array':
      return <KindIcon kind="list" />;
    case 'object':
      return <KindIcon kind="object" />;
    case 'null': {
      const Icon = CHIP_KIND_ICONS.empty;
      return <Icon size={12} />;
    }
    case 'reference':
    case 'expression': {
      // Only a record's field is a cell (staticValue.ts); a variable's own value never is.
      const Icon = CHIP_KIND_ICONS.expression;
      return <Icon size={12} />;
    }
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}
