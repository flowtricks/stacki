// A new item, or a copy of one, before it exists: its collection's fields (a
// template, or the source's values) edited in memory, written only when Create
// is pressed. Cancel, or opening another item, leaves nothing behind — as a
// CMS's own "New item" page does. Creating makes the item, then writes each
// field it holds, through the calls the editor already uses, so it works the
// same for a connected CMS and for the project's content collections.
//
// An Astro entry is a file its site builds from, and Astro's own schema check
// fails the build on an empty required field, so Create refuses while one is
// empty (requiredFieldsMissing). A fresh form is calm: an empty required field
// shows its mark (fieldIssue.ts) once it has been left, or once Create was
// pressed. Pressing Create with fields empty says how many in one toast and
// puts the caret in the first one, rather than a toast for each. A Sanity item
// is a draft, which the Studio lets be saved incomplete; only Publish waits.
import { useEffect, useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import {
  CMS_REMOTE_LIMITS,
  type RemoteDocument,
  type RemoteDocumentField,
  type RemoteDocumentSummary,
  type RemoteResult,
} from '../../../shared/properties/cmsRemote';
import type { RemoteValue } from '../../../shared/properties/cmsRemoteSchema';
import { useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import type { DescribedTranslator, Translator } from '../../lib/i18n/localeContext';
import { ChevronLeftIcon } from '../../ui/Icons';
import { ErrorToast } from '../../ui/ErrorToast';
import { reportErrorToast } from '../../ui/errorNotices';
import { focusFirstFieldIssue, RequiredRevealContext } from '../../ui/fieldIssue';
import { RemoteFieldList } from './RemoteFieldList';
import { useEditContext } from './RemoteItemFields';
import type { RemoteCmsSelection } from './remoteCmsShared';
import { createRemoteDocument, renameContentEntry, writeRemoteDocument } from '../../ipc/remoteSource';
import { isAstroContent } from '../../../shared/properties/astroContent';
import { requiredFieldsMissing, valuesOf } from './remoteValidation';
import { EntrySlugField } from './EntrySlugField';
import { copiedSlug, draftName, draftSlugBlock, draftSlugText, draftSlugToSave, FOLLOWS_NAME, type SlugDraft } from './entrySlugDraft';

// Each press past the first only needs to differ from the last to bring the first empty field back; the count wraps
// well before it could grow without bound.
const ATTEMPTS_COUNTED_MAX = 1_000_000;

/** An item being made: what it is called until it exists, and its fields. */
export interface PendingItem {
  readonly title: string;
  readonly document: RemoteDocument;
}

export function RemotePendingItem(props: {
  readonly projectPath: string;
  readonly selection: RemoteCmsSelection;
  readonly pending: PendingItem;
  readonly onChange: (pending: PendingItem) => void;
  readonly onBack: (() => void) | undefined;
  readonly onCancel: () => void;
  readonly onCreated: (item: RemoteDocumentSummary) => void;
}) {
  const { pending } = props;
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  // How many times Create was pressed while blocked: from the first, every empty required field says so, and each
  // press brings the first one back into view.
  const [attempts, setAttempts] = useState(0);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const context = useEditContext(props.projectPath, props.selection.connection.id, pending.document);
  const enforced = isAstroContent(props.selection.connection);
  const missing = enforced ? requiredFieldsMissing(pending.document.fields, valuesOf(pending.document)) : [];
  // An Astro entry's slug follows its name until one is typed (entrySlugDraft.ts).
  const [slugDraft, setSlugDraft] = useState<SlugDraft>(FOLLOWS_NAME);
  const slugText = draftSlugText(pending.document, slugDraft);
  const slugBlocked = draftSlugBlock(pending.document.slug, slugText) !== undefined;
  const blocked = missing.length > 0 || slugBlocked;
  useEffect(() => {
    const fields = fieldsRef.current;
    if (attempts > 0 && fields !== null) {
      focusFirstFieldIssue(fields);
    }
  }, [attempts]);
  const create = async () => {
    if (blocked) {
      assert(missing.length <= pending.document.fields.length, 'Only the form’s fields can be missing');
      if (missing.length > 0) {
        reportErrorToast(translate('cmsRemote.pending.requiredEmpty', { count: missing.length }));
      }
      setAttempts((count) => (count < ATTEMPTS_COUNTED_MAX ? count + 1 : 1));
      return;
    }
    setBusy(true);
    setError(undefined);
    const slug = draftSlugToSave(pending.document.slug, slugText);
    const made = await createFromDocument(props.projectPath, props.selection, { document: pending.document, slug }, translate, translateDescribed);
    setBusy(false);
    if (made.ok) {
      props.onCreated(made.value);
    } else {
      setError(translateDescribed(made));
    }
  };
  return (
    <div className="cms-detail remote-cms-item is-pending">
      <div className="cms-detail-head remote-cms-item-head">
        {props.onBack && (
          <button
            className="ghost cms-back"
            data-tooltip={translate('cmsRemote.item.backToList')}
            aria-label={translate('cmsRemote.item.backToList')}
            onClick={props.onBack}
          >
            <ChevronLeftIcon size={13} />
          </button>
        )}
        <span className="cms-detail-title">{pending.title}</span>
        <div className="remote-cms-item-meta">
          <button type="button" disabled={busy} onClick={props.onCancel}>
            {translate('ui.cancel')}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            data-tooltip={blocked ? translate('cmsRemote.pending.blocked') : undefined}
            onClick={() => void create()}
          >
            {busy ? translate('cmsRemote.pending.creating') : translate('cmsRemote.pending.create')}
          </button>
        </div>
      </div>
      <div className="cms-detail-body">
        <div className="remote-cms-fields" ref={fieldsRef}>
          {error && <ErrorToast message={error} />}
          {pending.document.slug && (
            <EntrySlugField
              slug={pending.document.slug}
              text={slugText}
              placeholder={translate('cmsRemote.pending.slugPlaceholder')}
              onType={(text) => setSlugDraft({ kind: 'typed', text })}
              onCommit={() => undefined}
            />
          )}
          <RequiredRevealContext.Provider value={attempts > 0 ? 'now' : 'touched'}>
            <RemoteFieldList document={pending.document} context={context} onSave={(field, value) => props.onChange(withValue(pending, field, value))} />
          </RequiredRevealContext.Provider>
        </div>
      </div>
    </div>
  );
}

/** A copy of an item, ready to edit: its values, its name marked, its slug left to be made. */
export function duplicateOf(document: RemoteDocument, title: string, translate: Translator): PendingItem {
  const named = document.fields.find((field) => NAME_FIELDS.includes(field.name));
  const fields = document.fields.map((field): RemoteDocumentField => {
    if (field.type.kind === 'slug') {
      return { ...field, value: undefined };
    }
    if (field === named && typeof field.value === 'string') {
      return { ...field, value: translate('cmsRemote.pending.copy', { title: field.value }) };
    }
    return field;
  });
  assert(fields.length === document.fields.length, 'A copy has every field of its source');
  const copy = document.slug === undefined ? { ...document, fields } : { ...document, fields, slug: copiedSlug(document.slug) };
  return { title: translate('cmsRemote.pending.copy', { title }), document: copy };
}

// The pending item with one field's new value; the title follows its name field.
function withValue(pending: PendingItem, changed: RemoteDocumentField, value: RemoteValue | undefined): PendingItem {
  const fields = pending.document.fields.map((field) => (field.name === changed.name ? { ...field, value } : field));
  const named = NAME_FIELDS.includes(changed.name) && typeof value === 'string' && value !== '';
  return {
    title: named ? value : pending.title,
    document: { ...pending.document, fields },
  };
}

/** Makes the item, then writes each field it holds: one whole value per field, in order. */
async function createFromDocument(
  projectPath: string,
  selection: RemoteCmsSelection,
  request: { readonly document: RemoteDocument; readonly slug: string | undefined },
  translate: Translator,
  translateDescribed: DescribedTranslator,
): Promise<RemoteResult<RemoteDocumentSummary>> {
  const { document } = request;
  const connectionId = selection.connection.id;
  assert(document.fields.length <= CMS_REMOTE_LIMITS.fieldsMax, 'A document has bounded fields');
  const made = await createRemoteDocument(projectPath, connectionId, selection.collection);
  if (!made.ok) {
    return made;
  }
  let title = made.value.title;
  for (const field of document.fields) {
    if (field.value === undefined) {
      continue;
    }
    const write = { id: made.value.id, field: field.name, value: field.value };
    const written = await writeRemoteDocument(projectPath, connectionId, write);
    if (!written.ok) {
      return { ok: false, message: translate('cmsRemote.pending.fieldFailed', { field: field.title, message: translateDescribed(written) }) };
    }
    if (NAME_FIELDS.includes(field.name) && typeof field.value === 'string') {
      title = field.value;
    }
  }
  assert(made.value.id !== document.id, 'A created item is a new one');
  // An Astro entry is listed by the title rule (entryTitle.ts); it is shown by it at once too.
  if (document.slug !== undefined) {
    title = draftName(document) ?? (request.slug === undefined ? title : `${document.slug.folder}${request.slug}`);
  }
  if (request.slug === undefined) {
    return { ok: true, value: { ...made.value, title } };
  }
  // Renamed last, once every field is written under the id it was made with.
  const renamed = await renameContentEntry(projectPath, made.value.id, request.slug);
  if (!renamed.ok) {
    return { ok: false, message: translate('cmsRemote.pending.slugFailed', { message: translateDescribed(renamed) }) };
  }
  return { ok: true, value: { ...made.value, id: renamed.value.id, title } };
}

const NAME_FIELDS: readonly string[] = ['title', 'name', 'heading', 'label'];
