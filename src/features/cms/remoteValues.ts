// Plain facts about connected-CMS fields and values that every editor shares:
// a field's display name, whether a value holds anything, and new item keys.
import { remoteList, remoteObject, type RemoteSchemaField, type RemoteValue } from '../../../shared/properties/cmsRemoteSchema';
import { labelize } from './cmsSchema';

export function fieldTitle(field: Pick<RemoteSchemaField, 'name' | 'title'>): string {
  return field.title || labelize(field.name);
}

/** Whether a value holds nothing a person entered: absent, blank, an empty list, a bare slug. */
export function isEmptyValue(value: RemoteValue | undefined): boolean {
  const pending: (RemoteValue | undefined)[] = [value];
  // A group is empty when all it holds is, however deep; each node is looked at once.
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined || (typeof next === 'string' && next.trim() === '')) {
      continue;
    }
    if (typeof next !== 'object') {
      return false;
    }
    const list = remoteList(next);
    if (list !== undefined) {
      if (list.length > 0) {
        return false;
      }
      continue;
    }
    // A reference holds its target in `_ref`: pointing somewhere is a value.
    const object = remoteObject(next) ?? {};
    if (typeof object['_ref'] === 'string' && object['_ref'] !== '') {
      return false;
    }
    for (const [key, entry] of Object.entries(object)) {
      if (!key.startsWith('_')) {
        pending.push(entry);
      }
    }
  }
  return true;
}

/** A new array item key, as Sanity Studio makes them: short and random. */
export function remoteKey(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}
