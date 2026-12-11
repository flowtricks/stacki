// A list field of a connected CMS. A list of plain text or numbers is edited as
// options (CmsListField.tsx), like a project's own lists. Any other list is
// rows: drag to reorder, open one to edit it in place, remove it with the
// trash, and add by its member types — a group or text added blank, an image
// or file uploaded, a reference picked. A list of several types has one "Add
// item" button whose menu names them, as Sanity Studio's does, and a row of a
// named type says that name above its content. Each added item gets the `_key`
// the CMS tells array items apart by; an item keeps its key through every edit.
import { useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { isLocked, remoteList, remoteObject, type RemoteOption, type RemoteType, type RemoteValue } from '../../../shared/properties/cmsRemoteSchema';
import type { RemoteReferenceOption } from '../../../shared/properties/cmsRemote';
import { uploadRemoteAsset } from '../../ipc/cmsConnectionsBridge';
import { useFormat, useLocale, useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { Formatters } from '../../../shared/core/i18n/format';
import Dropdown from '../../ui/Dropdown';
import Menu, { useMenuTrigger, type MenuEntry } from '../../ui/Menu';
import { ErrorToast } from '../../ui/ErrorToast';
import { ChevronRightIcon, DragIcon, PlusIcon, TrashIcon } from '../../ui/Icons';
import useListReorder from '../../ui/useListReorder';
import { CmsListField } from './CmsListField';
import { RemoteImageGrid } from './RemoteImageGrid';
import { hasOptionImage, OPTION_IMAGE_MENU, OptionImage } from './projectImages';
import { labelize } from './cmsSchema';
import { fieldTypeOf, nameInSentence } from './remoteFieldTypes';
import type { RemoteText } from './remoteTime';
import { SanityTypeIcon, SchemaTypeIcon, typeIcons } from './SanityTypeIcon';
import { pointingAt } from './RemoteAssetInput';
import { hasReferenceImage, ReferenceIcon, ReferenceImage, referenceTitle, useReferenceOptions } from './RemoteReferenceInput';
import { RemoteValueEditor, type RemoteValueProps } from './RemoteValueEditor';
import { isDeep, RemoteRichField } from './RemoteField';
import { fieldTitle, remoteKey } from './remoteValues';

type ListProps = RemoteValueProps & { readonly of: readonly RemoteType[] };

const PLAIN: ReadonlySet<RemoteType['kind']> = new Set(['string', 'number']);

// A long list folds to its first rows, so the fields after it stay in reach.
const LIST_FOLD = {
  /** A list longer than this starts folded. */
  rowsMax: 8,
  /** The rows a folded list shows. */
  rowsShown: 5,
} as const;

export function RemoteListEditor(props: ListProps) {
  const items = remoteList(props.value) ?? [];
  const plain = props.of.every((member) => PLAIN.has(member.kind) && !hasOptions(member));
  if (plain) {
    return <CmsListField layout="open" value={items} onChange={(next) => props.onChange(next.filter(isPlainValue))} />;
  }
  // Images with no fields of their own are a grid of thumbnails, not rows.
  const tiles = props.of.every((member) => member.kind === 'image' && member.fields.length === 0);
  if (tiles) {
    return <RemoteImageGrid items={items} context={props.context} onChange={(next) => props.onChange(next.length > 0 ? next : undefined)} />;
  }
  return <ItemRows {...props} items={items} />;
}

function ItemRows(props: ListProps & { readonly items: readonly RemoteValue[] }) {
  const { items } = props;
  const translate = useTranslate();
  const format = useFormat();
  const text = { translate, format };
  const [open, setOpen] = useState<number | undefined>(undefined);
  const [unfolded, setUnfolded] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const folded = items.length > LIST_FOLD.rowsMax && !unfolded;
  const shown = folded ? items.slice(0, LIST_FOLD.rowsShown) : items;
  // Documents a row may be titled by: the list's own references, and a group's
  // reference fields (a nav dropdown's category is its name).
  const targets = [...new Set(props.of.flatMap(referenceTargetsOf))];
  const options = useReferenceOptions(props.context, targets);
  const { write, change } = listWrites(items, props.onChange);
  const reorder = useListReorder({
    count: items.length,
    onMove: (from, to) => {
      write(moved(items, from, to));
      setOpen(undefined);
    },
  });
  return (
    <div className="remote-cms-list">
      {shown.map((item, index) => (
        <ItemRow
          key={keyOf(item) ?? index}
          {...props}
          item={item}
          index={index}
          open={open === index}
          rowClass={reorder.rowClass(index)}
          rowProps={reorder.rowProps(index)}
          {...rowWords(item, memberFor(item, props.of), { options, assets: props.context.assets, index, text })}
          onToggle={() => setOpen(open === index ? undefined : index)}
          onRemove={() => {
            write(items.filter((_, position) => position !== index));
            setOpen(undefined);
          }}
          onItemChange={(next) => change(index, next)}
          referenced={options.find((option) => option.id === remoteObject(item)?.['_ref'])}
        />
      ))}
      {items.length > LIST_FOLD.rowsMax && (
        <button type="button" className="remote-cms-list-fold" onClick={() => setUnfolded(!unfolded)}>
          {folded ? translate('cmsRemote.list.showAll', { count: items.length }) : translate('cmsRemote.list.showFewer')}
        </button>
      )}
      {error && <ErrorToast message={error} />}
      <AddControls
        {...props}
        options={options}
        onAdd={(item) => {
          write([...items, item]);
          // The new item opens at the end, so the whole list shows.
          setUnfolded(true);
          setOpen(items.length);
        }}
        onError={setError}
      />
    </div>
  );
}

// One item: a row to drag or remove. What it holds decides the rest: a
// reference is its document's name and nothing more (swap one by removing it
// and adding another); one value — a text, or a group with a single simple
// field — is edited right in the row; anything larger opens below it.
function ItemRow(
  props: ListProps & {
    readonly item: RemoteValue;
    readonly index: number;
    readonly open: boolean;
    readonly title: string;
    readonly subtitle: string | undefined;
    /** The name of the item's type, where the CMS tells items apart by one. */
    readonly typeName: string | undefined;
    readonly rowClass: string;
    readonly rowProps: ReturnType<ReturnType<typeof useListReorder>['rowProps']>;
    readonly onToggle: () => void;
    readonly onRemove: () => void;
    readonly onItemChange: (value: RemoteValue | undefined) => void;
    /** The document a reference item points at, once known. */
    readonly referenced: RemoteReferenceOption | undefined;
  },
) {
  const translate = useTranslate();
  const member = memberFor(props.item, props.of);
  const { icon: Icon } = fieldTypeOf(member);
  const shape = rowShape(member);
  // A reference shows its document's picture, or failing that its type's icon, as the Studio's row does.
  const referenced = member.kind === 'reference' ? props.referenced : undefined;
  const context = { ...props.context, depth: props.context.depth + 1 };
  return (
    <div className={`remote-cms-list-item ${props.rowClass}`}>
      <div className={`remote-cms-list-row is-${shape}`} {...props.rowProps} onClick={shape === 'opens' ? props.onToggle : undefined}>
        <span className="remote-cms-grip" data-tooltip={translate('cmsRemote.list.dragToReorder')} aria-label={translate('cmsRemote.list.dragToReorder')}>
          <DragIcon size={11} />
        </span>
        <span className="remote-cms-list-mark">
          <RowIcon
            icon={Icon}
            drawing={member.kind === 'object' ? member.typeIcon : undefined}
            sanity={referenced && typeIcons(props.context.connectionId).get(referenced.type)}
            picture={choicePicture(member, props.item)}
            imageURL={referenced?.imageURL}
          />
        </span>
        {shape === 'inline' ? (
          // A press inside the editor selects text; it never starts a row drag.
          <div className="remote-cms-list-inline" onPointerDown={(event) => event.stopPropagation()}>
            {props.typeName !== undefined && <span className="remote-cms-list-type">{props.typeName}</span>}
            <InlineItemEditor {...props} member={member} context={context} />
          </div>
        ) : (
          <span className="remote-cms-list-title">
            {props.title}
            {props.subtitle && <span className="remote-cms-subtitle">{props.subtitle}</span>}
          </span>
        )}
        <RemoveButton onRemove={props.onRemove} />
        {/* At the row's end, where it turns to show the row is open. */}
        {shape === 'opens' && (
          <span className={`remote-cms-list-chevron${props.open ? ' is-open' : ''}`}>
            <ChevronRightIcon size={12} />
          </span>
        )}
      </div>
      {shape === 'opens' && props.open && (
        <div className={`remote-cms-list-body${isDeep(context) ? ' is-deep' : ''}`}>
          {member.kind === 'richText' ? (
            // A rich text item has no field of its own to put its `{}` on, so it gets one.
            <RemoteRichField
              name={props.label}
              help=""
              icon={<Icon size={12} />}
              type={member}
              value={props.item}
              context={context}
              onChange={props.onItemChange}
            />
          ) : (
            <RemoteValueEditor type={bodyType(member, props.item)} label={props.label} value={props.item} context={context} onChange={props.onItemChange} />
          )}
        </div>
      )}
    </div>
  );
}

// What an open row shows below it: a group's fields, less a locked one its row
// is already titled by (a nav dropdown's category). The value stays in the item,
// since a group is written back whole with the fields it did not show.
function bodyType(member: RemoteType, item: RemoteValue): RemoteType {
  if (member.kind !== 'object') {
    return member;
  }
  const titledBy = member.preview?.title?.split('.')[0];
  const object = remoteObject(item) ?? {};
  const shown = (field: (typeof member.fields)[number]): boolean => {
    if (field.name === titledBy) {
      return !isLocked(field, object[field.name]);
    }
    return true;
  };
  const fields = member.fields.filter(shown);
  assert(fields.length >= member.fields.length - 1, 'At most the title field is left out');
  return fields.length === member.fields.length ? member : { ...member, fields };
}

// Removing an item, without also opening or closing its row.
function RemoveButton(props: { readonly onRemove: () => void }) {
  const translate = useTranslate();
  return (
    <button
      type="button"
      className="ghost"
      data-tooltip={translate('ui.remove')}
      aria-label={translate('ui.remove')}
      onClick={(event) => {
        event.stopPropagation();
        props.onRemove();
      }}
    >
      <TrashIcon size={11} />
    </button>
  );
}

// A row's type icon: the picture of the record a choice names, a reference's
// document's picture or its type's Sanity icon, else the member's.
function RowIcon(props: {
  readonly icon: ReturnType<typeof fieldTypeOf>['icon'];
  /** The icon the item's own type is given in its schema. */
  readonly drawing: string | undefined;
  readonly sanity: string | undefined;
  readonly picture: string | undefined;
  readonly imageURL: string | undefined;
}) {
  const Icon = props.icon;
  if (props.picture !== undefined) {
    return <OptionImage file={props.picture} placeholder={false} />;
  }
  if (props.imageURL !== undefined) {
    return <ReferenceImage url={props.imageURL} />;
  }
  if (props.drawing !== undefined) {
    return <SchemaTypeIcon svg={props.drawing} size={12} />;
  }
  return props.sanity === undefined ? <Icon size={12} /> : <SanityTypeIcon symbol={props.sanity} size={12} />;
}

// The picture of the record a chosen item names (an Astro entry's first image).
function choicePicture(member: RemoteType, item: RemoteValue): string | undefined {
  return member.kind === 'string' ? member.options.find((option) => option.value === item)?.imageFile : undefined;
}

// An item's one value, edited in its row: the item itself, or a group's only field.
function InlineItemEditor(
  props: ListProps & {
    readonly item: RemoteValue;
    readonly member: RemoteType;
    readonly onItemChange: (value: RemoteValue | undefined) => void;
  },
) {
  const { member, item } = props;
  const only = member.kind === 'object' ? member.fields[0] : undefined;
  if (only === undefined) {
    return <RemoteValueEditor type={member} label={props.label} value={item} context={props.context} onChange={props.onItemChange} />;
  }
  const object = remoteObject(item) ?? {};
  const rest = Object.fromEntries(Object.entries(object).filter(([key]) => key !== only.name));
  return (
    <RemoteValueEditor
      type={only.type}
      label={fieldTitle(only)}
      value={object[only.name]}
      context={props.context}
      onChange={(next) => props.onItemChange(next === undefined ? rest : { ...rest, [only.name]: next })}
    />
  );
}

const INLINE_KINDS: ReadonlySet<RemoteType['kind']> = new Set(['string', 'url', 'email', 'number', 'boolean', 'date', 'datetime', 'slug']);

function rowShape(member: RemoteType): 'fixed' | 'inline' | 'opens' {
  // A reference, or a choice from a fixed list, is the thing it names: its name
  // is shared by every document that chooses it, so a row never renames it.
  if (member.kind === 'reference' || hasOptions(member)) {
    return 'fixed';
  }
  if (INLINE_KINDS.has(member.kind)) {
    return 'inline';
  }
  if (member.kind === 'object') {
    const [only, ...more] = member.fields;
    if (only !== undefined && more.length === 0) {
      return INLINE_KINDS.has(only.type.kind) ? 'inline' : 'opens';
    }
  }
  return 'opens';
}

// Writing the list whole: an emptied list is removed, an edited item keeps its key.
function listWrites(items: readonly RemoteValue[], onChange: (value: RemoteValue | undefined) => void) {
  const write = (next: readonly RemoteValue[]) => onChange(next.length > 0 ? next : undefined);
  const change = (index: number, next: RemoteValue | undefined) =>
    write(items.map((entry, position) => (position === index ? keep(entry, next) : entry)).filter(defined));
  return { write, change };
}

type AddProps = ListProps & {
  /** The documents the list's reference members may point at. */
  readonly options: readonly RemoteReferenceOption[];
  readonly onAdd: (item: RemoteValue) => void;
  readonly onError: (message: string | undefined) => void;
};

// Adding to the list. One member type is added by its own control: blank,
// uploaded, or picked. Several share one button, whose menu names them.
function AddControls({ options, ...props }: AddProps) {
  const { context } = props;
  const translate = useTranslate();
  const { locale } = useLocale();
  const upload = async (kind: 'image' | 'file') => {
    props.onError(undefined);
    const uploaded = await uploadRemoteAsset(context.projectPath, context.connectionId, kind);
    if (!uploaded.ok) {
      props.onError(uploaded.message);
    } else if (uploaded.value !== undefined) {
      context.addAsset(uploaded.value);
      const value = remoteObject(pointingAt(undefined, kind, uploaded.value)) ?? {};
      props.onAdd({ ...value, _key: remoteKey() });
    }
  };
  // An image or file is added by uploading one; anything else starts blank.
  const add = (member: RemoteType) => {
    const kind = assetKind(member);
    if (kind) {
      void upload(kind);
    } else {
      props.onAdd(blank(member));
    }
  };
  const [only, ...more] = props.of;
  assert(only !== undefined, 'A list has at least one member type');
  if (more.length > 0) {
    return (
      <div className="remote-cms-list-add">
        <AddMenu {...props} options={options} onMember={add} />
      </div>
    );
  }
  const name = memberName(only, translate);
  return (
    <div className="remote-cms-list-add">
      {only.kind === 'reference' ? (
        <AddReference {...props} to={only.to} name={name} />
      ) : only.kind === 'string' && only.options.length > 0 ? (
        <AddOption {...props} options={only.options} />
      ) : (
        <button type="button" className="cms-add" onClick={() => add(only)}>
          <PlusIcon size={11} /> {translate('cmsRemote.list.add', { name: nameInSentence(name, locale) })}
        </button>
      )}
    </div>
  );
}

// "Add item", then which: each member type by its name and icon. A reference or
// a fixed choice opens to the side, listing what can be picked.
function AddMenu(props: AddProps & { readonly onMember: (member: RemoteType) => void }) {
  const translate = useTranslate();
  const { locale } = useLocale();
  const { formatList } = useFormat();
  const menu = useMenuTrigger();
  const chosen = new Set((remoteList(props.value) ?? []).map((item) => remoteObject(item)?.['_ref'] ?? item));
  const entries = props.of.map((member, index): MenuEntry => {
    const id = String(index);
    const { icon: Icon } = fieldTypeOf(member);
    const drawing = member.kind === 'object' ? member.typeIcon : undefined;
    const icon = drawing === undefined ? <Icon size={12} /> : <SchemaTypeIcon svg={drawing} size={12} />;
    if (member.kind === 'reference') {
      const documents = props.options.filter((option) => member.to.includes(option.type) && !chosen.has(option.id));
      const picks = documents.map((option): MenuEntry => ({
        kind: 'item',
        id: option.id,
        label: option.title,
        onSelect: () => props.onAdd({ _type: 'reference', _ref: option.id, _key: remoteKey() }),
      }));
      const label = referenceName(member.to, translate, formatList, locale);
      return { kind: 'submenu', id, label: capitalized(label, locale), icon, entries: picks, disabled: picks.length === 0 };
    }
    if (member.kind === 'string' && member.options.length > 0) {
      const picks = member.options
        .filter((option) => !chosen.has(option.value))
        .map((option): MenuEntry => ({ kind: 'item', id: option.value, label: option.title, onSelect: () => props.onAdd(option.value) }));
      return { kind: 'submenu', id, label: memberName(member, translate), icon, entries: picks, disabled: picks.length === 0 };
    }
    return { kind: 'item', id, label: memberName(member, translate), icon, onSelect: () => props.onMember(member) };
  });
  return (
    <>
      <button ref={menu.ref} type="button" className="cms-add" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        <PlusIcon size={11} /> {translate('props.list.addItem')}
      </button>
      <Menu open={menu.open} anchor={menu.anchor} entries={entries} label={translate('props.list.addKind')} onClose={menu.close} />
    </>
  );
}

function capitalized(word: string, locale: string): string {
  return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
}

// A choice from a fixed list, offering only the ones the list does not hold yet.
function AddOption(
  props: ListProps & {
    readonly options: readonly RemoteOption[];
    readonly onAdd: (item: RemoteValue) => void;
  },
) {
  const translate = useTranslate();
  const { locale } = useLocale();
  const chosen = new Set(remoteList(props.value) ?? []);
  const left = props.options.filter((option) => !chosen.has(option.value));
  if (left.length === 0) {
    return undefined;
  }
  const pictures = hasOptionImage(left);
  return (
    <Dropdown
      value=""
      placeholder={translate('cmsRemote.list.addPlaceholder', { name: singular(props.label.toLocaleLowerCase(locale)) })}
      // Adding is a click: hovering a choice must not add it.
      livePreview={false}
      searchable={left.length > 8}
      searchPlaceholder={translate('ui.search')}
      menuClassName={pictures ? OPTION_IMAGE_MENU : ''}
      options={left.map((option) => ({
        value: option.value,
        label: option.title,
        icon: <OptionImage file={option.imageFile} placeholder={pictures} />,
      }))}
      onChange={(value) => props.onAdd(value)}
    />
  );
}

function AddReference(
  props: ListProps & {
    readonly to: readonly string[];
    readonly name: string;
    readonly onAdd: (item: RemoteValue) => void;
  },
) {
  const translate = useTranslate();
  const { locale } = useLocale();
  const { formatList } = useFormat();
  const options = useReferenceOptions(props.context, props.to);
  const icons = typeIcons(props.context.connectionId);
  const chosen = new Set((remoteList(props.value) ?? []).map((item) => remoteObject(item)?.['_ref']));
  const pictures = hasReferenceImage(options);
  return (
    <Dropdown
      value=""
      menuClassName={pictures ? OPTION_IMAGE_MENU : ''}
      placeholder={translate('cmsRemote.list.addPlaceholder', { name: referenceName(props.to, translate, formatList, locale) })}
      livePreview={false}
      searchable={true}
      searchPlaceholder={translate('ui.search')}
      options={options
        .filter((option) => !chosen.has(option.id))
        .map((option) => ({
          value: option.id,
          label: option.title,
          icon: <ReferenceIcon option={option} sanity={icons.get(option.type)} placeholder={pictures} />,
        }))}
      onChange={(id) => props.onAdd({ _type: 'reference', _ref: id, _key: remoteKey() })}
    />
  );
}

// A plural field name as one item: "campuses" → "campus", "categories" → "category".
function singular(plural: string): string {
  if (plural.endsWith('ies')) {
    return `${plural.slice(0, -3)}y`;
  }
  if (/(ses|xes|zes|ches|shes)$/.test(plural)) {
    return plural.slice(0, -2);
  }
  return plural.endsWith('s') && !plural.endsWith('ss') ? plural.slice(0, -1) : plural;
}

// The member type an item is: by its `_type` where it names one, else the first.
function memberFor(item: RemoteValue, of: readonly RemoteType[]): RemoteType {
  const typeName = remoteObject(item)?.['_type'];
  const found = of.find((member) => {
    if (member.kind === 'object') {
      return member.name === typeName;
    }
    return member.kind === typeName;
  });
  const fallback = of[0];
  assert(fallback !== undefined, 'A list has at least one member type');
  return found ?? fallback;
}

// What a member type is called: a group by its schema's title, else its name; plain text just an item; any other member by its kind.
function memberName(member: RemoteType, translate: Translator): string {
  if (member.kind === 'object') {
    return member.typeTitle || labelize(member.name);
  }
  const { labelKey } = fieldTypeOf(member);
  return translate(labelKey === 'cmsRemote.fieldType.plainText' ? 'cmsRemote.common.item' : labelKey);
}

// The documents a reference may point at, named for the "Add …" prompt; "reference" when it names none.
function referenceName(to: readonly string[], translate: Translator, formatList: Formatters['formatList'], locale: string): string {
  const named = formatList(to.map(labelize), 'or');
  return nameInSentence(named === '' ? translate('cmsRemote.fieldType.reference') : named, locale);
}

function blank(member: RemoteType): RemoteValue {
  switch (member.kind) {
    case 'object':
      return { _type: member.name, _key: remoteKey() };
    case 'geopoint':
      return { _type: 'geopoint', _key: remoteKey(), lat: 0, lng: 0 };
    case 'number':
      return 0;
    case 'boolean':
      return false;
    case 'slug':
      return { _type: 'slug', _key: remoteKey(), current: '' };
    case 'array':
    case 'richText':
      return [];
    case 'string':
    case 'text':
    case 'url':
    case 'email':
    case 'date':
    case 'datetime':
      return '';
    case 'image':
    case 'file':
    case 'reference':
      // Added by an upload or a pick, never blank (AddControls).
      throw new Error(`A ${member.kind} is never added blank.`);
    default: {
      const exhaustive: never = member;
      return exhaustive;
    }
  }
}

function assetKind(member: RemoteType): 'image' | 'file' | undefined {
  if (member.kind === 'image') {
    return 'image';
  }
  return member.kind === 'file' ? 'file' : undefined;
}

interface RowKnown {
  readonly options: Parameters<typeof referenceTitle>[1];
  readonly assets: ReadonlyMap<string, { readonly filename: string }>;
  readonly index: number;
  readonly text: RemoteText;
}

// The words on a row. An item of a named type is titled by that name, with what
// it holds beneath; any other is titled by what it holds, or numbered.
function rowWords(item: RemoteValue, member: RemoteType, known: RowKnown) {
  const preview = itemSubtitle(item, member, known.options, known.text);
  if (member.kind !== 'object' || member.typeTitle === undefined) {
    const name = memberName(member, known.text.translate);
    const numbered = () => known.text.translate('cmsRemote.list.namedNumber', { name, number: known.index + 1 });
    return { title: itemContent(item, member, known) ?? numbered(), subtitle: preview, typeName: undefined };
  }
  const typeName = memberName(member, known.text.translate);
  const content = writtenText(item, member) ?? itemContent(item, member, known);
  // A preview often repeats the type or the title ("Heading · h1").
  const lines = [...new Set([content, ...(preview?.split(' · ') ?? [])])].filter(
    (line): line is string => line !== undefined && line !== '' && line.toLowerCase() !== typeName.toLowerCase(),
  );
  return { title: typeName, subtitle: lines.join(' · ') || undefined, typeName };
}

// The first line of a block's rich text: what a heading or paragraph says.
function writtenText(item: RemoteValue, member: Extract<RemoteType, { readonly kind: 'object' }>): string | undefined {
  const object = remoteObject(item) ?? {};
  for (const field of member.fields) {
    if (field.type.kind !== 'richText') {
      continue;
    }
    const spans = remoteList(remoteObject(remoteList(object[field.name])?.[0])?.['children']) ?? [];
    const line = spans.map((span) => remoteObject(span)?.['text']).filter((part): part is string => typeof part === 'string');
    const written = line.join('').trim();
    if (written !== '') {
      return written;
    }
  }
  return undefined;
}

// What an item holds, in a line: a reference's document, an image's file, or a
// group's first text in its schema's order with its first date after it
// ("Sunday · 9:00 AM").
function itemContent(item: RemoteValue, member: RemoteType, known: RowKnown): string | undefined {
  const { translate, format } = known.text;
  if (member.kind === 'reference') {
    return referenceTitle(item, known.options, translate);
  }
  const object = remoteObject(item);
  if (object === undefined) {
    const option = member.kind === 'string' ? member.options.find((entry) => entry.value === item) : undefined;
    return option?.title ?? (String(item) || translate('cmsRemote.list.itemNumber', { number: known.index + 1 }));
  }
  const asset = remoteObject(object['asset'])?.['_ref'];
  if (typeof asset === 'string') {
    return known.assets.get(asset)?.filename ?? asset;
  }
  // A group whose schema says how it previews is titled as the Studio titles it.
  const previewTitle = member.kind === 'object' && member.preview?.title ? pathText(object, member.preview.title, known.options, known.text) : undefined;
  if (previewTitle) {
    return previewTitle;
  }
  const fields = member.kind === 'object' ? member.fields : [];
  const text = fields.find((field) => titled(field.type, object[field.name]));
  const date = fields.find((field) => DATE_KINDS.has(field.type.kind) && filled(object[field.name]));
  const parts = [
    text === undefined ? undefined : titleText(text.type, object[text.name], known.options, translate),
    date === undefined ? undefined : shortDate(String(object[date.name]), date.type.kind, format),
  ].filter((part): part is string => part !== undefined && part !== '');
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

const TITLE_KINDS: ReadonlySet<RemoteType['kind']> = new Set(['string', 'text', 'email', 'slug']);
const DATE_KINDS: ReadonlySet<RemoteType['kind']> = new Set(['date', 'datetime']);

/** The line under a group's title, as its schema's preview builds it ("Donaldsonville · 6 PM"). */
function itemSubtitle(item: RemoteValue, member: RemoteType, options: Parameters<typeof referenceTitle>[1], text: RemoteText): string | undefined {
  const object = remoteObject(item);
  if (object === undefined || member.kind !== 'object' || member.preview === undefined) {
    return undefined;
  }
  const line = member.preview.parts
    .map((path) => pathText(object, path, options, text))
    .filter((part): part is string => part !== undefined && part !== '')
    .join(' · ');
  return line || undefined;
}

// A preview path's value as text: a step through a reference reads the
// referenced document's title; a date reads as a date; a list as its count.
function pathText(
  object: { readonly [key: string]: RemoteValue },
  path: string,
  options: Parameters<typeof referenceTitle>[1],
  text: RemoteText,
): string | undefined {
  const [first = '', ...rest] = path.split('.');
  let value: RemoteValue | undefined = object[first];
  for (const step of rest) {
    const at = remoteObject(value);
    if (typeof at?.['_ref'] === 'string') {
      return referenceTitle(value, options, text.translate);
    }
    value = at?.[step];
  }
  if (typeof value === 'string') {
    return DATE_SHAPE.test(value) ? shortDate(value, 'datetime', text.format) : value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  const list = remoteList(value);
  return list === undefined ? undefined : `${list.length} ${first}`;
}

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

// A field that can title its group: filled text, or a reference that points somewhere.
function titled(type: RemoteType, value: RemoteValue | undefined): boolean {
  if (type.kind === 'reference') {
    return typeof remoteObject(value)?.['_ref'] === 'string';
  }
  return TITLE_KINDS.has(type.kind) && filled(value);
}

function titleText(type: RemoteType, value: RemoteValue | undefined, options: Parameters<typeof referenceTitle>[1], translate: Translator): string {
  return type.kind === 'reference' ? referenceTitle(value, options, translate) : String(value);
}

function referenceTargetsOf(member: RemoteType): readonly string[] {
  if (member.kind === 'reference') {
    return member.to;
  }
  if (member.kind === 'object') {
    return member.fields.flatMap((field) => (field.type.kind === 'reference' ? field.type.to : []));
  }
  return [];
}

function filled(value: RemoteValue | undefined): boolean {
  return typeof value === 'string' ? value.trim() !== '' : false;
}

// A date as people read it, in local time; a value that is not one is shown as it is.
function shortDate(value: string, kind: RemoteType['kind'], format: Formatters): string {
  const date = new Date(kind === 'date' ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  if (kind === 'date') {
    return format.formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return format.formatDate(date, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// An edited item keeps the key it had; an emptied one leaves the list.
function keep(previous: RemoteValue, next: RemoteValue | undefined): RemoteValue | undefined {
  const key = keyOf(previous);
  const object = remoteObject(next);
  if (key === undefined || object === undefined) {
    return next;
  }
  return { ...object, _key: key };
}

function keyOf(item: RemoteValue): string | undefined {
  const key = remoteObject(item)?.['_key'];
  return typeof key === 'string' ? key : undefined;
}

function moved(items: readonly RemoteValue[], from: number, to: number): RemoteValue[] {
  assert(from >= 0, 'A move starts inside the list');
  assert(from < items.length, 'A move starts inside the list');
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) {
    next.splice(to > from ? to - 1 : to, 0, item);
  }
  return next;
}

function hasOptions(member: RemoteType): boolean {
  return member.kind === 'string' && member.options.length > 0;
}

function isPlainValue(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

function defined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
