// Main's answer about the open file's dynamic tags (shared/page/dynamicComponents.ts), kept current with the file's
// text. Asked again a moment after the text changes (an edit, a reload) and whenever `refresh` changes (a write to a
// data file the page reads), never on every keystroke. The previous answer is kept while the next is read, so the
// Navigator and the canvas never fall back to the generic tag between two answers.

import { useEffect, useState } from 'react';
import type { Data } from '../../../shared/core/boundary';
import { indexDynamicTags, NO_DYNAMIC_TAGS, type DynamicTagIndex } from './dynamicCopies';
import { mainDynamicBlocksBridge, type DynamicBlocksBridge } from './dynamicBlocksBridge';

// Long enough to let a run of keystrokes in the code editor settle; short enough to feel immediate after an edit.
const READ_DELAY_MS = 120;

export interface DynamicTagsInput {
  readonly projectPath: string | undefined;
  readonly pagePath: string | undefined;
  readonly source: string | undefined;
  /** Changes when a data file the page reads was written: the copies' props are read again. */
  readonly refresh: number;
  /** `Astro.props` of the open component: what the instance it was opened from passes. */
  readonly astroProps?: Data | undefined;
  readonly bridge?: DynamicBlocksBridge;
}

export function useDynamicTags(input: DynamicTagsInput): DynamicTagIndex {
  const { projectPath, pagePath, source, refresh, astroProps } = input;
  const bridge = input.bridge ?? mainDynamicBlocksBridge;
  const [answer, setAnswer] = useState<{ readonly key: string; readonly tags: DynamicTagIndex } | undefined>(undefined);
  const key = `${projectPath ?? ''}|${pagePath ?? ''}`;
  useEffect(() => {
    if (projectPath === undefined || pagePath === undefined || source === undefined) {
      return undefined;
    }
    // A page with no dynamic tag has nothing to read: no `<Upper>` that is not imported, no `<a.b>`.
    if (!/<[A-Za-z_$][\w$]*[.\s/>]/.test(source)) {
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      const reading = bridge.read({ projectPath, pagePath, source, astroProps });
      if (reading === undefined) {
        return;
      }
      reading
        .then((reply) => {
          if (live) {
            setAnswer({ key, tags: indexDynamicTags(reply) });
          }
        })
        // A page the reader cannot read keeps the tags as the editor already shows them: generic, as before.
        .catch(() => undefined);
    }, READ_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, key, projectPath, pagePath, source, refresh, astroProps]);
  return answer !== undefined && answer.key === key ? answer.tags : NO_DYNAMIC_TAGS;
}
