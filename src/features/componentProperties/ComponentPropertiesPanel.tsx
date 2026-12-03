import { useTranslate } from '../../lib/i18n/useTranslate';
import { ErrorToast } from '../../ui/ErrorToast';
import { useMemo, useState } from 'react';
import { useComponentProperties } from './useComponentProperties';
import type { ComponentPropertiesPanelProps } from './useComponentProperties';
import type { ComponentProperties, ComponentProperty, PropertyChange } from '../../../shared/properties/propertyEditing';
import type { PropertySaveHost } from './propertyAutosave';
import useListReorder from '../../ui/useListReorder';
import ListFieldRow, { listDropLine } from '../../ui/ListFieldRow';
import { WarningTriangleIcon } from '../../ui/Icons';
import { unusedProps } from '../../editor/propUsage';
import { listPropsOf } from '../../editor/listProps';
import type { EditorNode } from '../../editor/pageView';
import { AttributesPropertyEditor, AttributesPropertyRow, type AttributesHost } from './PropertyAttributes';
import { readAttributesProperty } from './attributesProperty';
import { kindIcon } from './PropertyType';
import { PropertyGrip, movePropertyItem } from './PropertyReorder';
import { PropertiesIcon } from './PropertiesIcon';
import { PropertyEditor, withListSettingType } from './PropertyEditor';
import { SlotEditingEditor, SlotEditingRows } from './PropertyEditingSettings';
import { VariantConditionMark, conditionLines } from './PropertyVariants';
import './componentProperties.css';

type Selection =
  | { readonly kind: 'none' }
  | { readonly kind: 'property'; readonly originalName: string; readonly value: ComponentProperty }
  | { readonly kind: 'attributes' }
  | { readonly kind: 'slot'; readonly slot: string };

/** The panel's props: the component file, and the open page's elements for its attributes prop. */
export type PropertiesPanelProps = ComponentPropertiesPanelProps &
  AttributesHost & {
    /** The open component's page model: the elements an attributes prop is connected to. */
    readonly nodes?: readonly EditorNode[] | undefined;
    /** Opens a project file, named project-relative: a shared type's file. */
    readonly onOpenFile?: ((path: string) => void) | undefined;
  };
const EMPTY_PROPERTY: ComponentProperty = {
  name: '',
  type: 'string',
  required: false,
  readonly: false,
  defaultValue: '',
  description: '',
};

export default function ComponentPropertiesPanel(props: PropertiesPanelProps) {
  const translate = useTranslate();
  const controller = useComponentProperties(props);
  const data = controller.state.kind === 'ready' ? controller.state.data : undefined;
  return (
    <section className="component-properties" aria-label={translate('componentProps.panel.label')}>
      <header className="panel-heading">
        <strong>{translate('componentProps.panel.title')}</strong>
      </header>
      <div className="property-component">
        <PropertiesIcon size={16} />
        {props.name}
      </div>
      {controller.state.kind === 'loading' && <p className="property-help">{translate('componentProps.panel.loading')}</p>}
      {controller.state.kind === 'error' && <ErrorToast message={controller.state.message} />}
      {data && (
        <PropertyPanelContent
          key={controller.revision}
          data={data}
          busy={controller.busy}
          save={controller.save}
          saveHost={controller.saveHost}
          host={{ nodes: props.nodes, onSelectNode: props.onSelectNode, onReplaceProps: props.onReplaceProps, onOpenFile: props.onOpenFile }}
        />
      )}
      {controller.error && <ErrorToast message={controller.error} />}
    </section>
  );
}

interface PropertyContentProps {
  readonly data: ComponentProperties;
  readonly busy: boolean;
  readonly save: (change: PropertyChange) => Promise<boolean>;
  readonly saveHost: PropertySaveHost;
}
type ContentHost = AttributesHost & {
  readonly nodes: readonly EditorNode[] | undefined;
  readonly onOpenFile: ((path: string) => void) | undefined;
};
// Whether `name` controls a group one of whose options applies when it is not passed.
function hasFallback(groups: ComponentProperties['variantGroups'], name: string): boolean {
  const group = groups?.find((candidate) => candidate.controller === name && candidate.editing.kind !== 'candidate');
  return group?.options.some((option) => option.fallback) ?? false;
}

function PropertyPanelContent({ data, busy, save, saveHost, host }: PropertyContentProps & { readonly host: ContentHost }) {
  const translate = useTranslate();
  const [selection, setSelection] = useState<Selection>({ kind: 'none' });
  const attributes = useMemo(() => readAttributesProperty(data.frontmatter, host.nodes), [data.frontmatter, host.nodes]);
  return (
    <>
      {selection.kind === 'none' && (
        <button
          className="property-add"
          aria-label={translate('componentProps.panel.add')}
          title={translate('componentProps.panel.add')}
          disabled={busy}
          onClick={() =>
            setSelection({
              kind: 'property',
              originalName: '',
              value: EMPTY_PROPERTY,
            })
          }
        >
          +
        </button>
      )}
      <>
        {selection.kind === 'none' && (
          <>
            <PropertyList
              data={data}
              busy={busy}
              onSelect={(value) => setSelection({ kind: 'property', originalName: value.name, value })}
              onOpenSlot={(slot) => setSelection({ kind: 'slot', slot })}
              onChange={save}
            />
            <SharedPropertyGroups
              data={data}
              busy={busy}
              onOpenFile={host.onOpenFile}
              onSelect={(value) => setSelection({ kind: 'property', originalName: value.name, value })}
            />
            {attributes !== undefined && <AttributesPropertyRow attributes={attributes} busy={busy} onOpen={() => setSelection({ kind: 'attributes' })} />}
          </>
        )}
        {selection.kind === 'slot' && <SlotEditingEditor slot={selection.slot} onClose={() => setSelection({ kind: 'none' })} />}
        {selection.kind === 'attributes' && attributes !== undefined && (
          <AttributesPropertyEditor
            attributes={attributes}
            data={data}
            busy={busy}
            save={save}
            onSelectNode={host.onSelectNode}
            onReplaceProps={host.onReplaceProps}
            onClose={() => setSelection({ kind: 'none' })}
          />
        )}
        <PropertySelectionEditor
          selection={selection}
          data={data}
          busy={busy}
          save={save}
          saveHost={saveHost}
          onOpenFile={host.onOpenFile}
          onClose={() => setSelection({ kind: 'none' })}
        />
      </>
    </>
  );
}

function PropertySelectionEditor({
  selection,
  data,
  busy,
  save,
  saveHost,
  onOpenFile,
  onClose,
}: PropertyContentProps & {
  readonly selection: Selection;
  readonly onOpenFile: ((path: string) => void) | undefined;
  readonly onClose: () => void;
}) {
  return (
    <>
      {selection.kind === 'property' && (
        <PropertyEditor
          key={selection.originalName}
          property={selection.value}
          originalName={selection.originalName}
          frontmatter={data.frontmatter}
          // An existing prop saves as it is typed in, so a save must not disable the field being typed in.
          access={busy && selection.originalName === '' ? 'saving' : 'editable'}
          onClose={onClose}
          onSave={async (change, after) => {
            if (!(await save(change))) {
              return false;
            }
            // A new prop stays open on its own settings, which save themselves; anything else closes.
            if (after !== 'edit') {
              onClose();
            }
            return true;
          }}
          saveHost={saveHost}
          onOpenFile={onOpenFile}
          variantGroups={data.variantGroups}
          variantDefaults={data.variantDefaults}
          properties={data.properties}
        />
      )}
    </>
  );
}

interface PropertyListProps {
  readonly data: ComponentProperties;
  readonly busy: boolean;
  readonly onSelect: (property: ComponentProperty) => void;
  /** Opens a slot's settings; the slots' rows come first and are not reordered with the props. */
  readonly onOpenSlot: (slot: string) => void;
  readonly onChange: (change: PropertyChange) => Promise<boolean>;
}
// The component's own props, in their order. A shared type's are listed under it (SharedPropertyGroups).
function PropertyList({ data, busy, onSelect, onOpenSlot, onChange }: PropertyListProps) {
  const translate = useTranslate();
  const disabled = busy;
  const properties = useMemo(() => data.properties.filter((property) => property.shared === undefined), [data.properties]);
  const move = (source: number, gap: number): void => {
    const next = movePropertyItem(properties, source, gap);
    if (next !== properties) {
      void onChange({ kind: 'order', names: next.map((property) => property.name) });
    }
  };
  const reorder = useListReorder({ count: properties.length, onMove: move, disabled });
  // A prop the component's loop reads a list setting from shows that setting's
  // icon even while its declared type is still loose (`unknown`).
  const listProps = useMemo(() => listPropsOf(data.frontmatter), [data.frontmatter]);
  // A prop nothing in the component reads is flagged at the row's end.
  const unused = useMemo(
    () =>
      unusedProps(
        data.source,
        data.properties.map((property) => property.name),
      ),
    [data.source, data.properties],
  );
  return (
    <div className="property-list list-field">
      <SlotEditingRows disabled={busy} onOpen={onOpenSlot} />
      {data.properties.length === 0 && <p className="property-help">{translate('componentProps.panel.empty')}</p>}
      {properties.map((property, index) => (
        <ListFieldRow
          key={property.name}
          className={`property-row ${reorder.rowClass(index)}`}
          rowProps={reorder.rowProps(index)}
          drop={listDropLine(index, reorder.dragIndex === undefined ? undefined : reorder.dropIndex, properties.length)}
          triggerClassName="property-row-main"
          icon={kindIcon(withListSettingType(property, listProps))}
          grip={<PropertyGrip label={property.name} index={index} count={properties.length} disabled={disabled} onMove={move} />}
          disabled={busy}
          // An inherited attribute (an override) has no local declaration to delete, as its settings form says.
          removeDisabled={busy || property.editing?.kind === 'override'}
          removeLabel={translate('componentProps.editor.deleteNamed', { name: property.name })}
          onOpen={() => onSelect(property)}
          onRemove={() => void onChange({ kind: 'remove', name: property.name })}
          trailing={
            <>
              {/* A prop only some options allow is marked; its tip names them. */}
              {conditionLines(data.variantGroups, property.name, translate).length > 0 && (
                <VariantConditionMark lines={conditionLines(data.variantGroups, property.name, translate)} />
              )}
              {unused.has(property.name) && (
                <span
                  className="property-unused"
                  title={translate('componentProps.panel.unused')}
                  role="img"
                  aria-label={translate('componentProps.panel.unused')}
                >
                  <WarningTriangleIcon size={14} />
                </span>
              )}
            </>
          }
        >
          {property.name}
          {/* A controller with a fallback option may be left out: it reads as that option, so it is not required. */}
          {property.required && !hasFallback(data.variantGroups, property.name) && (
            <span title={translate('componentProps.panel.required')} className="property-required">
              {' '}
              *
            </span>
          )}
        </ListFieldRow>
      ))}
    </div>
  );
}

// Each shared type's props under a heading naming the type and its file. Their
// order is the type's, and they are deleted there, so the rows have neither.
function SharedPropertyGroups({
  data,
  busy,
  onOpenFile,
  onSelect,
}: {
  readonly data: ComponentProperties;
  readonly busy: boolean;
  readonly onOpenFile: ((path: string) => void) | undefined;
  readonly onSelect: (property: ComponentProperty) => void;
}) {
  const translate = useTranslate();
  const groups = useMemo(() => sharedGroups(data.properties), [data.properties]);
  return groups.map((group) => (
    <section
      key={`${group.typeName} ${group.path}`}
      className="property-shared-group"
      aria-label={translate('componentProps.panel.from', { typeName: group.typeName })}
    >
      <div className="property-shared-heading">
        <span>{translate('componentProps.panel.from', { typeName: group.typeName })}</span>
        <span aria-hidden="true">·</span>
        {onOpenFile === undefined ? (
          <span>{group.path}</span>
        ) : (
          <button
            type="button"
            className="property-shared-file"
            title={translate('componentProps.panel.openFile', { path: group.path })}
            onClick={() => onOpenFile(group.path)}
          >
            {group.path}
          </button>
        )}
      </div>
      <div className="property-list list-field">
        {group.properties.map((property) => (
          <ListFieldRow
            key={property.name}
            className="property-row"
            triggerClassName="property-row-main"
            // The type's file holds their order, so the rows have no grip.
            grip={<span className="list-field-grip" aria-hidden="true" />}
            icon={kindIcon(property)}
            disabled={busy}
            removeDisabled
            removeLabel={translate('componentProps.panel.deletedIn', { name: property.name, path: group.path })}
            onOpen={() => onSelect(property)}
            onRemove={() => undefined}
          >
            {property.name}
            {property.required && (
              <span title={translate('componentProps.panel.required')} className="property-required">
                {' '}
                *
              </span>
            )}
          </ListFieldRow>
        ))}
      </div>
    </section>
  ));
}

interface SharedGroup {
  readonly typeName: string;
  readonly path: string;
  readonly properties: readonly ComponentProperty[];
}

function sharedGroups(properties: readonly ComponentProperty[]): readonly SharedGroup[] {
  const groups = new Map<string, { readonly typeName: string; readonly path: string; readonly properties: ComponentProperty[] }>();
  for (const property of properties) {
    const share = property.shared;
    if (share === undefined) {
      continue;
    }
    const key = `${share.path}#${share.typeName}`;
    const group = groups.get(key) ?? { typeName: share.typeName, path: share.path, properties: [] };
    group.properties.push(property);
    groups.set(key, group);
  }
  return [...groups.values()];
}
