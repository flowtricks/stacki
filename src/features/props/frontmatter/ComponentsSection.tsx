// The Components section: every component the frontmatter imports, with the cube the Navigator gives components,
// its file and how many instances the page draws. Rename renames the import and every open and close tag; Switch
// component opens the Components panel to choose the replacement (src/ui/componentPick.ts) and rewrites only the
// path, after saying which props the new component would not take or misses; Delete asks first and lists the
// instances that would go with it.
import { useState, type ReactNode } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { FrontmatterInventory, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { takenNames, uniqueName } from '../../../../shared/engine/frontmatterManager/bindingNames';
import { propMismatch, propsPassed } from '../../../../shared/engine/frontmatterManager/switchChecks';
import type { ScanComponent } from '../../../../shared/properties/projectScan';
import { confirmDialog } from '../../../ui/ConfirmDialog';
import { ComponentFillIcon, ComponentIcon, ExternalIcon, PencilIcon, ReplaceIcon, TargetIcon, TrashIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import ChoicePicker, { type Choice } from './ChoicePicker';
import ManagedRow from './ManagedRow';
import ManagedSection from './ManagedSection';
import { applyOperation, deleteImport, importable, moveImportRow, refOf, specInStyle, type Acting } from './importOperations';
import type { FrontmatterManagerHost } from './managerHost';
import { rowUsage } from './rowUsage';
import { requestComponent, usePickedComponentName } from '../../../ui/componentPick';

/** Component rows drawn before "Show N more". */
const COMPONENT_ROWS_SHOWN_MAX = 50;

/** Adding a component picks it from the popup beside the section's Add; a switch picks it in the Components panel. */
interface Adding {
  readonly anchor: HTMLElement;
}

export default function ComponentsSection(props: {
  readonly host: FrontmatterManagerHost;
  readonly inventory: FrontmatterInventory;
  readonly rows: readonly ManagedImport[];
}) {
  const { host, inventory, rows } = props;
  const translate = useTranslate();
  const acting: Acting = { host, inventory, translate };
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [adding, setAdding] = useState<Adding | undefined>(undefined);
  // The row the Components panel is choosing a replacement for, marked until the pick ends.
  const replacing = usePickedComponentName();
  const editable = host.apply !== undefined && inventory.valid;
  const firstInstance = (name: string): string | undefined => inventory.usages.get(name)?.find((usage) => usage.form === 'tag')?.nodeId;
  return (
    <ManagedSection
      id="frontmatter-components"
      title={translate('frontmatter.section.components')}
      icon={<ComponentFillIcon size={12} />}
      rows={rows}
      shownMax={COMPONENT_ROWS_SHOWN_MAX}
      omitted={0}
      openAtFirst={true}
      onMove={editable && rows.length > 1 ? (source, target) => moveImportRow(acting, rows, { source, target }) : undefined}
      add={editable && host.components.length > 0 ? { label: translate('frontmatter.add.component'), onAdd: (anchor) => setAdding({ anchor }) } : undefined}
      renderRow={(entry, index, reorder) => {
        const binding = entry.bindings[0];
        const name = binding?.local ?? entry.spec;
        const instance = firstInstance(name);
        const select = instance === undefined || host.selectNode === undefined ? undefined : () => host.selectNode?.(instance);
        const startSwitch = (): void => void switchInPanel(acting, entry, name);
        return (
          <ManagedRow
            key={`${entry.order}:${entry.spec}`}
            rowKey={`${entry.order}:${entry.spec}`}
            leading={<ComponentIcon size={14} />}
            name={name}
            selected={replacing === name}
            detail={entry.spec}
            usage={rowUsage(inventory, binding === undefined ? [] : [binding.local], { translate, instances: true })}
            reorder={reorder}
            onMove={(step) => moveImportRow(acting, rows, { source: index, target: step < 0 ? index - 1 : index + 2 })}
            onOpen={select}
            onDelete={editable ? () => void deleteImport(acting, entry) : undefined}
            onRename={editable && binding !== undefined ? (to) => applyOperation(acting, { kind: 'rename', from: binding.local, to }) : undefined}
            renaming={renaming === name}
            onRenameDone={() => setRenaming(undefined)}
            actions={[
              select !== undefined && { label: translate('frontmatter.open.instance'), icon: <TargetIcon size={13} />, onSelect: select },
              editable &&
                binding !== undefined && { label: translate('frontmatter.rename'), icon: <PencilIcon size={13} />, onSelect: () => setRenaming(name) },
              editable &&
                host.components.length > 0 && { label: translate('frontmatter.switch.component'), icon: <ReplaceIcon size={13} />, onSelect: startSwitch },
              host.openFile !== undefined &&
                host.resolve !== undefined && {
                  label: translate('frontmatter.open.file'),
                  icon: <ExternalIcon size={13} />,
                  onSelect: () => openResolved(host, entry.spec),
                },
              editable && {
                label: translate('frontmatter.remove'),
                icon: <TrashIcon size={13} />,
                danger: true,
                onSelect: () => void deleteImport(acting, entry),
              },
            ]}
          />
        );
      }}
    >
      {adding !== undefined && (
        <ChoicePicker
          anchor={adding.anchor}
          label={translate('frontmatter.picker.searchComponents')}
          choices={(query) => componentChoices(host.components, query)}
          onClose={() => setAdding(undefined)}
          onPick={(choice) => void picked(acting, undefined, choice.key)}
        />
      )}
    </ManagedSection>
  );
}

function openResolved(host: FrontmatterManagerHost, spec: string): void {
  const { resolve, openFile } = host;
  if (resolve !== undefined && openFile !== undefined) {
    void resolve(spec).then((path) => path !== undefined && openFile(path));
  }
}

function componentChoices(components: readonly ScanComponent[], query: string): readonly Choice[] {
  const wanted = query.trim().toLowerCase();
  const choices: Choice[] = [];
  for (const component of components) {
    const file = component.file;
    if (file === undefined || component.isLayout === true) {
      continue;
    }
    if (wanted === '' || component.name.toLowerCase().includes(wanted) || file.toLowerCase().includes(wanted)) {
      choices.push({ key: file, label: component.name, detail: file, icon: <ComponentIcon size={14} /> });
    }
  }
  return choices;
}

// Switch component…: the Components panel opens on the request, the component in use marked, and the pick comes back
// to `picked` exactly as the popup's did. The file in use is the resolved one when the host can tell, else the spec.
async function switchInPanel(acting: Acting, entry: ManagedImport, name: string): Promise<void> {
  const resolved = acting.host.resolve === undefined ? undefined : await acting.host.resolve(entry.spec);
  const current = resolved ?? entry.spec;
  assert(current.length > 0, 'A switched import names its file');
  requestComponent({ name, current, onPick: (file) => void picked(acting, entry, file) });
}

/** A component chosen for `entry` (a switch) or for a new import (`entry` undefined). */
async function picked(acting: Acting, entry: ManagedImport | undefined, file: string): Promise<void> {
  if (!importable(acting, file)) {
    return;
  }
  const spec = await specInStyle(acting, file, entry ?? acting.inventory.imports.find((existing) => existing.group === 'component'));
  if (spec === undefined) {
    return;
  }
  if (entry === undefined) {
    const component = acting.host.components.find((candidate) => candidate.file === file);
    const binding = uniqueName(
      pascal(
        component?.name ??
          file
            .split('/')
            .pop()
            ?.replace(/\.[^.]*$/, '') ??
          'Component',
      ),
      takenNames(acting.inventory),
    );
    applyOperation(acting, { kind: 'add-import', entry: { spec, binding, group: 'component' } });
    return;
  }
  const consent = await switchConsent(acting, { entry, file });
  if (consent) {
    applyOperation(acting, { kind: 'switch-source', entry: refOf(entry), spec });
  }
}

// What the new component would not take of what the page passes, and what it needs that the page does not pass:
// said, and agreed to, before the path changes. A component the scan did not read has nothing to compare.
async function switchConsent(acting: Acting, what: { readonly entry: ManagedImport; readonly file: string }): Promise<boolean> {
  const binding = what.entry.bindings[0];
  const target = acting.host.components.find((component) => component.file === what.file);
  if (binding === undefined || target?.schema === undefined || acting.host.file === undefined) {
    return true;
  }
  const mismatch = propMismatch(propsPassed(acting.host.file.model.nodes, binding.local), { fields: target.schema, takesRest: target.hasRest === true });
  if (mismatch.unknown.length === 0 && mismatch.missing.length === 0) {
    return true;
  }
  const answer = await confirmDialog({
    title: acting.translate('frontmatter.switch.title', { name: binding.local, file: what.file.split('/').pop() ?? what.file }),
    body: mismatchBody(mismatch, acting.translate),
    confirmLabel: acting.translate('frontmatter.switch.confirm'),
  });
  return answer === true;
}

function mismatchBody(mismatch: { readonly unknown: readonly string[]; readonly missing: readonly string[] }, translate: Translator): ReactNode {
  return (
    <div className="fm-consent">
      {mismatch.unknown.length > 0 && <p>{translate('frontmatter.switch.unknown', { props: mismatch.unknown.join(', ') })}</p>}
      {mismatch.missing.length > 0 && <p>{translate('frontmatter.switch.missing', { props: mismatch.missing.join(', ') })}</p>}
    </div>
  );
}

function pascal(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  const joined = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  return /^[A-Z]/.test(joined) ? joined : `C${joined}`;
}
