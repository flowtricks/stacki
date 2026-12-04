// The controls for values a prop's type names and code writes (propSchema.ts PropValueType):
//
//   clinic: CollectionEntry<"clinics">   a searchable dropdown of the collection's entries, which
//                                        writes `clinic={clinicsEastAustin}` and the frontmatter's
//                                        `const clinicsEastAustin = await getEntry('clinics', 'east-austin')`
//   startsAt: Date                       a date picker, which writes `startsAt={new Date("2025-01-15")}`
//   doctor: Doctor (a package's type)    the code input, labelled with what it expects
//
// Each offers "Bind to data…", the data picker the label's dot opens, filtered to the field's kind.
// PropControls.tsx draws them, and PropField.tsx chooses them only for a value they can show; anything else is code as before.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import type { WireAssetEntry } from '../../../shared/ipc/ipcResults';
import { cmsTransport } from '../../ipc/editorEnvironment';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useAssetEntries } from '../../ui/AssetField';
import AssetThumb from '../../ui/AssetThumb';
import { CodeInline } from '../../ui/CodeBlock';
import DateField from '../../ui/DateField';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { ElementImageIcon } from '../../ui/Icons';
import { entryOfExpression, validEntryId } from '../../editor/entryQuery';
import { ExprValueField } from './propBindings';
import { dataPickerPosition } from './dataPickerPosition';
import { FIELD_UNFOCUSED } from './fieldFocus';
import { entryChoicesOf, entryPromptKey, entryPromptName, type EntryChoice, type EntryChoices } from './entryChoices';
import { dateOfExpression, dateExpression } from './typedValues';
import type { PropControlState } from './propFieldModel';
import './typedValueControls.css';

type AssetFile = Extract<WireAssetEntry, { readonly isDir: false }>;

// The dropdown's row that opens the data picker instead of choosing an entry: no entry id is empty.
const BIND_ROW = '';
// Collections read in this session, so reopening a field draws its entries at once. Bounded by the
// collections a project has; past this many the oldest is read again when it is next needed.
const ENTRY_CACHE_COLLECTIONS_MAX = 64;
const entryCache = new Map<string, EntryChoices>();

/** A prop typed `CollectionEntry<"…">`: the collection's entries, chosen by title. */
export function EntryField({ state }: { readonly state: PropControlState }) {
  const translate = useTranslate();
  const { field, label, bindContext, onChange, name } = state;
  const valueType = field.valueType;
  assert(valueType?.kind === 'entry', 'EntryField: the field holds a collection entry');
  const projectPath = state.assetContext?.projectPath;
  const choices = useEntryChoices(projectPath, valueType.collection);
  const assets = useAssetEntries(projectPath);
  const files = useMemo(() => new Map(assets.filter(isAssetFile).map((entry) => [entry.rel, entry])), [assets]);
  const frontmatter = state.dataContext?.frontmatter ?? bindContext?.frontmatter;
  const current = state.value?.type === 'expr' ? entryOfExpression(state.value.value, frontmatter) : undefined;
  const entries = choices.kind === 'ready' ? choices.entries : [];
  const pictured = entries.some((entry) => entry.imageFiles.length > 0);
  // The Dropdown holds at most LIMITS.scanEntriesMax options; one is the bind row.
  const shown = entries.slice(0, LIMITS.scanEntriesMax - 1);
  const options: DropdownOption<string>[] = shown.map((entry) => ({
    value: entry.id,
    label: entry.title,
    keywords: entry.id,
    ...(entry.title === entry.id ? {} : { hint: entry.id }),
    ...(pictured ? { icon: <EntryThumb entry={entry} files={files} /> } : {}),
  }));
  options.push({ value: BIND_ROW, label: translate('props.typed.bindToData'), pinned: true, dim: true });
  const ensureEntry = bindContext?.ensureEntry;
  const value = current?.collection === valueType.collection ? current.id : undefined;
  const host = useRef<HTMLDivElement>(null);
  if (choices.kind === 'unavailable') {
    // Why there is nothing to choose is the one row the menu holds, never a line under the field.
    options.unshift({ value: `\u0001${name}`, label: translate('props.typed.noEntries', { collection: valueType.collection }), disabled: true });
  }
  return (
    <div ref={host} className="props-field typed-value-field">
      {label}
      <Dropdown
        value={value ?? `\u0000${name}`}
        options={options}
        searchable={true}
        loading={choices.kind === 'loading'}
        ariaLabel={name}
        className="typed-entry-trigger"
        menuClassName="typed-entry-menu"
        placeholder={translate(entryPromptKey(name), { name: entryPromptName(name) })}
        disabled={ensureEntry === undefined}
        onChange={(id) => {
          if (id === BIND_ROW) {
            openPicker(state, host);
            return;
          }
          if (!validEntryId(id)) {
            return;
          }
          const read = ensureEntry?.({ collection: valueType.collection, id });
          if (read !== undefined) {
            onChange({ type: 'expr', value: read }, true);
          }
        }}
      />
    </div>
  );
}

/** A prop typed `Date`: the date picker, writing `new Date("2025-01-15")`. */
export function DateValueField({ state }: { readonly state: PropControlState }) {
  const { label, name, onChange } = state;
  const text = state.value?.type === 'expr' ? (dateOfExpression(state.value.value) ?? '') : '';
  return (
    <div className="props-field typed-value-field">
      {label}
      <DateField value={text} label={name} onChange={(next) => onChange(next.trim() === '' ? undefined : { type: 'expr', value: dateExpression(next) })} />
    </div>
  );
}

/**
 * A prop whose type no control fills (a package's `Doctor`, a generic): the code input as before,
 * and beneath it what the type expects, so the value is not a guess.
 */
export function ExpectedTypeField({ state }: { readonly state: PropControlState }) {
  const translate = useTranslate();
  const { field, dataContext, onChange, valueText, placeholderFor, label } = state;
  assert(field.typeText !== undefined, 'ExpectedTypeField: the type is known');
  const host = useRef<HTMLDivElement>(null);
  return (
    <div ref={host} className="props-field typed-value-field">
      {label}
      <ExprValueField value={valueText} placeholder={placeholderFor(field)} dataContext={dataContext} onChange={onChange} />
      <span className="typed-value-note">
        <span>{translate('props.typed.expects')}</span>
        <CodeInline className="typed-value-type" language="typescript" text={field.typeText} />
        {state.bindable && (
          <button type="button" className="typed-value-bind" onClick={() => openPicker(state, host)}>
            {translate('props.typed.bindToData')}
          </button>
        )}
      </span>
    </div>
  );
}

// Opens the data picker under the field, as the label's dot does with nothing focused: a pick binds the whole value.
function openPicker(state: PropControlState, host: RefObject<HTMLDivElement>): void {
  const bounds = host.current?.getBoundingClientRect();
  if (bounds === undefined) {
    return;
  }
  state.setInsertAt({ ...dataPickerPosition(bounds), focus: FIELD_UNFOCUSED });
}

function EntryThumb({ entry, files }: { readonly entry: EntryChoice; readonly files: ReadonlyMap<string, AssetFile> }) {
  const file = entry.imageFiles.map((candidate) => files.get(candidate)).find((found) => found !== undefined);
  if (file === undefined) {
    return (
      <span className="typed-entry-thumb is-placeholder">
        <ElementImageIcon size={12} />
      </span>
    );
  }
  return <AssetThumb file={file} className="typed-entry-thumb" downscale={{ key: `${file.abs}:${file.modifiedMs ?? file.size}` }} />;
}

function useEntryChoices(projectPath: string | undefined, collection: string): EntryChoices {
  const key = `${projectPath ?? ''}\u0000${collection}`;
  const [choices, setChoices] = useState<EntryChoices>(() => entryCache.get(key) ?? { kind: 'loading' });
  useEffect(() => {
    if (projectPath === undefined) {
      setChoices({ kind: 'unavailable' });
      return undefined;
    }
    const cached = entryCache.get(key);
    setChoices(cached ?? { kind: 'loading' });
    let active = true;
    // Read again even when cached: an entry added in the Content panel shows the next time the field is drawn.
    void readEntryChoices(projectPath, collection).then((next) => {
      remember(key, next);
      if (active) {
        setChoices(next);
      }
    });
    return () => {
      active = false;
    };
  }, [key, projectPath, collection]);
  return choices;
}

async function readEntryChoices(projectPath: string, collection: string): Promise<EntryChoices> {
  try {
    const payload = parseIpcPayload('content:entries', { projectPath, name: collection });
    return entryChoicesOf(await cmsTransport.contentEntries(payload));
  } catch {
    // No such collection, or one the editor cannot list: the field says so and stays code-bindable.
    return { kind: 'unavailable' };
  }
}

function remember(key: string, choices: EntryChoices): void {
  if (!entryCache.has(key) && entryCache.size >= ENTRY_CACHE_COLLECTIONS_MAX) {
    const oldest = entryCache.keys().next().value;
    if (oldest !== undefined) {
      entryCache.delete(oldest);
    }
  }
  entryCache.set(key, choices);
  assert(entryCache.size <= ENTRY_CACHE_COLLECTIONS_MAX, 'remember: the cache is bounded');
}

function isAssetFile(entry: WireAssetEntry): entry is AssetFile {
  return !entry.isDir;
}
