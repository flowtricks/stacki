// The draft of a list of OpenType tag settings: the written rows until the person changes one, then their draft,
// which is dropped when the written rows change underneath it (another change landed), so a stale draft never
// overwrites newer settings.
import { useState } from 'react';
import type { TagSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import { sameList } from './advancedModel';

/** The settings as rows: the written ones, or the draft made from them. */
export function useTagDraft(written: readonly TagSetting[]): readonly [readonly TagSetting[], (next: readonly TagSetting[]) => void] {
  const [draft, setDraft] = useState<{ readonly from: readonly TagSetting[]; readonly rows: readonly TagSetting[] } | undefined>(undefined);
  const rows = draft !== undefined && sameList(draft.from, written) ? draft.rows : written;
  return [rows, (next) => setDraft({ from: written, rows: next })];
}
