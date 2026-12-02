// The documents each reference column may point at, read once for the whole
// table (not once per cell), so a chip shows its document's title. They come
// from the same cache the reference picker reads (REFERENCE_OPTIONS), keyed the
// same way, so opening a picker afterwards shows them at once.
import { useCallback, useEffect, useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { RemoteReferenceOption } from '../../../../../shared/properties/cmsRemote';
import type { RemoteType } from '../../../../../shared/properties/cmsRemoteSchema';
import { remoteReferenceOptions } from '../../../../ipc/cmsConnectionsBridge';
import { REFERENCE_OPTIONS } from '../../remoteCmsCache';

/** The type sets reference columns name: a reference, or a list of them. */
export function referenceTargets(types: readonly RemoteType[]): readonly (readonly string[])[] {
  const sets = new Map<string, readonly string[]>();
  for (const type of types) {
    const to = type.kind === 'reference' ? type.to : type.kind === 'array' ? type.of.flatMap((member) => (member.kind === 'reference' ? member.to : [])) : [];
    if (to.length > 0) {
      sets.set(to.join(','), to);
    }
  }
  assert(sets.size <= types.length, 'referenceTargets: one set per column at most');
  return [...sets.values()];
}

export function useReferenceTitles(projectPath: string, connectionId: string, targets: readonly (readonly string[])[]) {
  const [, setVersion] = useState(0);
  const key = targets.map((to) => to.join(',')).join('|');
  useEffect(() => {
    let live = true;
    for (const to of targets) {
      const cacheKey = `${connectionId}:${to.join(',')}`;
      if (REFERENCE_OPTIONS.get(cacheKey) === undefined) {
        void REFERENCE_OPTIONS.load(cacheKey, () => remoteReferenceOptions(projectPath, connectionId, to)).then(() => {
          if (live) {
            setVersion((value) => value + 1);
          }
        });
      }
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the targets
  }, [projectPath, connectionId, key]);
  return useCallback(
    (to: readonly string[]): readonly RemoteReferenceOption[] => {
      const kept = REFERENCE_OPTIONS.get(`${connectionId}:${to.join(',')}`);
      return kept?.ok === true ? kept.value : [];
    },
    [connectionId],
  );
}
