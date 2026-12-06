// The open file's dynamic tags (src/features/dynamicBlocks/): which component each loop item's `<Block>` renders,
// read from the file's live text over IPC. `refreshDynamicTags` asks again after a write to a data file the page
// reads (a prop edited from the Settings panel), whose new values the page's own text does not show.

import { useCallback, useState } from 'react';
import { data, type Data } from '../../../shared/core/boundary';
import { useDynamicTags } from '../../features/dynamicBlocks/useDynamicTags';
import type { DynamicTagIndex } from '../../features/dynamicBlocks/dynamicCopies';
import type { useCoreState } from './appLifecycle';

export function useDesktopDynamicTags(coreState: ReturnType<typeof useCoreState>): {
  readonly dynamicTags: DynamicTagIndex;
  readonly refreshDynamicTags: () => void;
  readonly setDynamicAstroProps: (props: Readonly<Record<string, unknown>> | undefined) => void;
} {
  const [refresh, setRefresh] = useState(0);
  const [astroProps, setAstroProps] = useState<Data | undefined>(undefined);
  const page = coreState.currentPage;
  const dynamicTags = useDynamicTags({
    projectPath: coreState.project?.path,
    pagePath: page === undefined || page.kind === 'route' ? undefined : page.path,
    source: coreState.pageState?.source,
    refresh,
    astroProps,
  });
  const refreshDynamicTags = useCallback(() => setRefresh((count) => count + 1), []);
  // What an open component's instance passes, as data: a value data cannot hold (a function, a component) leaves it unknown.
  const setDynamicAstroProps = useCallback((props: Readonly<Record<string, unknown>> | undefined) => {
    let next: Data | undefined;
    try {
      next = props === undefined ? undefined : data(props);
    } catch {
      next = undefined;
    }
    setAstroProps((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);
  return { dynamicTags, refreshDynamicTags, setDynamicAstroProps };
}
