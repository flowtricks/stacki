// One connected-CMS field of one item, opened from the table: the item
// editor's own field (RemoteFieldInput.tsx), which saves once typing pauses,
// when focus leaves, and when the sheet closes. It reads the item afresh, so
// it edits what is stored now, and it says what its rules say as the item
// editor does.
import { remoteDocument } from '../../../../ipc/remoteSource';
import type { RemoteDocument, RemoteDocumentField } from '../../../../../shared/properties/cmsRemote';
import type { RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { DOCUMENTS, documentKey } from '../../remoteCmsCache';
import { FieldChecksContext, Loading, useRemote } from '../../remoteCmsShared';
import { RemoteFieldInput } from '../../RemoteFieldInput';
import { useEditContext } from '../../RemoteItemFields';

export function RemoteCellEditor(props: {
  readonly projectPath: string;
  readonly connectionId: string;
  readonly id: string;
  readonly field: string;
  /** An Astro entry: an empty required field says so, and is not written. */
  readonly enforced: boolean;
  readonly onSave: (document: RemoteDocument, field: RemoteDocumentField, value: RemoteValue | undefined) => void;
}) {
  const { projectPath, connectionId, id } = props;
  const { result, retry } = useRemote(DOCUMENTS, documentKey(connectionId, id), () => remoteDocument(projectPath, connectionId, id));
  const context = useEditContext(projectPath, connectionId, result?.ok === true ? result.value : undefined);
  return (
    <Loading result={result} retry={retry}>
      {(document) => {
        const field = document.fields.find((candidate) => candidate.name === props.field);
        if (field === undefined) {
          return undefined;
        }
        return (
          <FieldChecksContext.Provider value="shown">
            <RemoteFieldInput
              key={`${document.id}:${field.name}`}
              field={field}
              context={context}
              requiredShown={props.enforced}
              onSave={(value) => props.onSave(document, field, value)}
            />
          </FieldChecksContext.Provider>
        );
      }}
    </Loading>
  );
}
