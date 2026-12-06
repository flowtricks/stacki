// The open file's dynamic tags (src/features/dynamicBlocks/): which component each loop item's `<Block>` renders,
// read from the file's live text over IPC. `refreshDynamicTags` asks again after a write to a data file the page
// reads (a prop edited from the Settings panel), whose new values the page's own text does not show.

import { useCallback, useState } from 'react';
import { useDynamicTags } from '../../features/dynamicBlocks/useDynamicTags';
import type { DynamicTagIndex } from '../../features/dynamicBlocks/dynamicCopies';
import type { useCoreState } from './appLifecycle';

export function useDesktopDynamicTags(coreState: ReturnType<typeof useCoreState>): {
  readonly dynamicTags: DynamicTagIndex;
  readonly refreshDynamicTags: () => void;
} {
  const [refresh, setRefresh] = useState(0);
  const page = coreState.currentPage;
  const dynamicTags = useDynamicTags({
    projectPath: coreState.project?.path,
    pagePath: page === undefined || page.kind === 'route' ? undefined : page.path,
    source: coreState.pageState?.source,
    refresh,
  });
  const refreshDynamicTags = useCallback(() => setRefresh((count) => count + 1), []);
  return { dynamicTags, refreshDynamicTags };
}
