// Desktop's side of a "Switch component…" (src/ui/componentPick.ts): the request opens the left panel on Components,
// where the person chooses the replacement, and a pick or a Cancel goes back to the panel that was open before. The
// panel closing because the person went to another one ends the request where they went: nothing is moved under them.
import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { followComponentPicks } from '../../ui/componentPick';
import type { LeftTab } from '../appTypes';

export function useComponentPickPanel(setLeftTab: Dispatch<SetStateAction<LeftTab>>): void {
  useEffect(() => followComponentPicks<LeftTab>('components', setLeftTab), [setLeftTab]);
}
