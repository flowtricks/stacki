// The Variables section: every top-level `const`, `let` and `var` of the frontmatter, each a row with its type's
// icon, its name and how often the page reads it, and its control below. Rename renames every read; Delete asks
// first; a move is refused when a declaration would come before something it reads (reorderStatement.ts). Add
// variable writes a new `const` of the kind chosen, with a name nothing on the page uses.
import { useEffect, useRef, useState } from 'react';
import type { FrontmatterInventory, ManagedImport, ManagedVariable } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { NEW_VARIABLE_KINDS, type NewVariableKind } from '../../../../shared/engine/frontmatterManager/addVariable';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import { frontmatterLines } from '../../../../shared/engine/frontmatterManager/frontmatterLines';
import Menu from '../../../ui/Menu';
import { CHIP_KIND_ICONS } from '../../../ui/chipKind/chipIcons';
import { VariableIcon as VariablesRailIcon, BracesIcon, ExternalIcon, PencilIcon, TrashIcon } from '../../../ui/Icons';
import { CodeInline } from '../../../ui/CodeBlock';
import TipAnchor from '../../../ui/TipAnchor';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import ManagedRow from './ManagedRow';
import ManagedSection from './ManagedSection';
import VariableField from './VariableField';
import { askDelete } from './deleteConsent';
import { applyOperation, type Acting } from './importOperations';
import type { FrontmatterManagerHost } from './managerHost';
import { rowUsage, usageCount, usagesOf } from './rowUsage';
import { settleFrontmatterReveal, useFrontmatterReveal } from '../frontmatterVariable';
import { codeExpressionOf, importedCallOf, type ImportedCall } from './codeVariable';
import { openAtDeclaration } from './OtherFilesSection';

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
    if (choice !== 'cancel') {
      applyOperation(acting, { kind: 'remove-variable', name: variable.name, withUses: choice === 'with-uses' });
    }
  };
  return (
    <div ref={rootRef}>
      <ManagedSection
        id="frontmatter-variables"
        title={translate('frontmatter.section.variables')}
        icon={<VariablesRailIcon size={12} />}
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
            const call = importedCallOf(expression, inventory.imports);
            const goToFile = call === undefined ? undefined : importedFileOpener(host, inventory.imports, call);
            return (
              <div key={`${variable.statement.from}:${variable.name}`} className={`${className} fm-variable-code`} data-fm-variable={variable.name}>
                <ManagedRow
                  {...rowProps}
                  badge={expression === undefined ? undefined : <CodeExpression expression={expression} />}
                  actions={[
                    editCode !== undefined && { label: translate('frontmatter.editCode'), icon: <BracesIcon size={13} />, onSelect: editCode },
                    goToFile !== undefined && { label: translate('frontmatter.goToFile'), icon: <ExternalIcon size={13} />, onSelect: goToFile },
                    rename,
                    removal,
                  ]}
                />
              </div>
            );
          }
          return (
            <div key={`${variable.statement.from}:${variable.name}`} className={className} data-fm-variable={variable.name}>
              <ManagedRow
                {...rowProps}
                actions={[
                  editCode !== undefined && { label: translate('frontmatter.editInCode'), icon: <BracesIcon size={13} />, onSelect: editCode },
                  rename,
                  removal,
                ]}
              />
              <div className="fm-variable-value">
                <VariableField
                  variable={variable}
                  source={valueSource}
                  projectPath={props.projectPath}
                  filePath={props.filePath}
                  disabled={!editable}
                  onChange={(text) => applyOperation(acting, { kind: 'value', name: variable.name, text })}
                />
              </div>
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

// The expression a code variable holds, highlighted, on the variable's own row: its first line, cut short with an
// ellipsis, and the whole of it (to a bound) in a tooltip.
function CodeExpression({ expression }: { readonly expression: string }) {
  const translate = useTranslate();
  const max = FRONTMATTER_MANAGER_LIMITS.sourceExcerptCharsMax;
  const shown = expression.length > max ? `${expression.slice(0, max)}…` : expression;
  return (
    <TipAnchor text={translate('frontmatter.setInCodeTip', { source: shown })} className="fm-code-expression">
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
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}
