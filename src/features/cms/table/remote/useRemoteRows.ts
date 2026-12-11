// Whole items read for the rows on screen. A CMS lists its items as summaries;
// the table needs every field's value, which is one read per item, so only the
// rows in view are read, a few at a time (TABLE_LIMITS.readsInFlightMax), into
// the same cache the item editor reads (remoteCmsCache.ts DOCUMENTS). A row
// read before shows at once and is read again once while this table is open,
// so a value changed elsewhere since does not linger.
import { useCallback, useEffect, useRef, useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { RemoteDocument, RemoteResult } from '../../../../../shared/properties/cmsRemote';
import { remoteDocument } from '../../../../ipc/remoteSource';
import { DOCUMENTS, documentKey } from '../../remoteCmsCache';
import { TABLE_LIMITS } from '../tableLimits';

export interface RemoteRows {
  /** Changes whenever a read lands, so the table draws again. */
  readonly version: number;
  readonly documentOf: (id: string) => RemoteResult<RemoteDocument> | undefined;
  readonly request: (ids: readonly string[]) => void;
  /**
   * Reads these items too, after the ones on screen, for a view that sorts or filters by their values; an empty
   * list stops it. Every item is read, a few at a time.
   */
  readonly requestAll: (ids: readonly string[]) => void;
  /** Shows a value the table already knows (a write's answer) without reading. */
  readonly remember: (document: RemoteDocument) => void;
  /** Reads the rows on screen again: a write changed values no answer carried (a CSV gesture, its undo). */
  readonly reread: () => void;
}

export function useRemoteRows(projectPath: string, connectionId: string): RemoteRows {
  const [version, setVersion] = useState(0);
  const queue = useRef<string[]>([]);
  const background = useRef<string[]>([]);
  const inFlight = useRef(0);
  const fresh = useRef(new Set<string>());
  const live = useRef(true);
  // Everything this table has read. The shared cache keeps only the most recent items, and a view that sorts or
  // filters a large collection needs every one of them at once; this is let go when the table closes.
  const read = useRef(new Map<string, RemoteResult<RemoteDocument>>());
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const pump = useCallback(() => {
    // Each pass takes one id off a queue or stops, so it ends.
    // The rows on screen go first; a view's background reads fill the gaps.
    while (inFlight.current < TABLE_LIMITS.readsInFlightMax && queue.current.length + background.current.length > 0 && live.current) {
      const visible = queue.current.length > 0;
      // Taken off the front in place: copying the rest would cost the square of a large collection.
      const id = (visible ? queue.current : background.current).shift();
      if (id === undefined || fresh.current.has(id)) {
        continue;
      }
      fresh.current.add(id);
      inFlight.current += 1;
      void DOCUMENTS.load(documentKey(connectionId, id), () => remoteDocument(projectPath, connectionId, id)).then((result) => {
        inFlight.current -= 1;
        assert(inFlight.current >= 0, 'useRemoteRows: reads finish once');
        read.current.set(documentKey(connectionId, id), result);
        if (!result.ok) {
          // A failed read is tried again the next time its row comes into view.
          fresh.current.delete(id);
        }
        if (live.current) {
          setVersion((value) => value + 1);
          pump();
        }
      });
    }
  }, [projectPath, connectionId]);
  const shown = useRef<readonly string[]>([]);
  const request = useCallback(
    (ids: readonly string[]) => {
      shown.current = ids.slice(0, TABLE_LIMITS.readsQueuedMax);
      queue.current = ids.filter((id) => !fresh.current.has(id)).slice(0, TABLE_LIMITS.readsQueuedMax);
      pump();
    },
    [pump],
  );
  const reread = useCallback(() => {
    // Every row is read again when it next shows; the ones on screen now, at once.
    fresh.current.clear();
    queue.current = [...shown.current];
    pump();
  }, [pump]);
  const requestAll = useCallback(
    (ids: readonly string[]) => {
      background.current = ids.filter((id) => !fresh.current.has(id));
      pump();
    },
    [pump],
  );
  const documentOf = useCallback(
    (id: string) => {
      const key = documentKey(connectionId, id);
      return DOCUMENTS.get(key) ?? read.current.get(key);
    },
    [connectionId],
  );
  const remember = useCallback(
    (document: RemoteDocument) => {
      DOCUMENTS.set(documentKey(connectionId, document.id), document);
      read.current.set(documentKey(connectionId, document.id), { ok: true, value: document });
      fresh.current.add(document.id);
      if (live.current) {
        setVersion((value) => value + 1);
      }
    },
    [connectionId],
  );
  return { version, documentOf, request, requestAll, remember, reread };
}
