// Whether a group's type leads back to itself through nothing but groups (a menu
// item with a "sub item" field that is a menu item). Such a group is drawn only
// once something is in it or asked for (RemoteField.tsx), since drawing its
// empty copy would draw that copy's copy, without end. A list needs no such
// care: it draws only the items it holds.
import { assert } from '../../../shared/core/assert';
import type { RemoteType } from '../../../shared/properties/cmsRemoteSchema';

type Group = Extract<RemoteType, { readonly kind: 'object' }>;

const known = new WeakMap<Group, boolean>();

export function holdsItself(type: RemoteType): boolean {
  if (type.kind !== 'object') {
    return false;
  }
  const answer = known.get(type) ?? reaches(type, type);
  known.set(type, answer);
  return answer;
}

// Each group below `from` is looked into once, so the schema's own size bounds the walk.
function reaches(from: Group, target: Group): boolean {
  const seen = new Set<Group>();
  const pending: Group[] = [from];
  while (pending.length > 0) {
    const group = pending.pop();
    assert(group !== undefined, 'A pending group is there to take');
    for (const field of group.fields) {
      const inner = field.type;
      if (inner.kind !== 'object') {
        continue;
      }
      if (inner.fields === target.fields) {
        return true;
      }
      if (!seen.has(inner)) {
        seen.add(inner);
        pending.push(inner);
      }
    }
  }
  return false;
}
