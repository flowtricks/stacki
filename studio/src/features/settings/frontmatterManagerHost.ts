// Studio's host for Desktop's Frontmatter manager (vendor/stacki/src/features/props/frontmatter): the page parsed
// as Desktop parses it, and every edit written through the same gesture Desktop sends (frontmatterManagerGesture)
// onto the shared document's text, so it is one change and one undo step there too. Studio has no thumbnail
// loader or file search of its own here, so asset rows wear their file icon and the file pickers are not offered.
import { useMemo } from 'react';
import type { FrontmatterManagerHost } from '../../../vendor/stacki/src/features/props/frontmatter/managerHost';
import type { ManagerProblem } from '../../../vendor/stacki/shared/engine/frontmatterManager/managerTypes';
import { frontmatterManagerGesture } from '../../../vendor/stacki/src/editor/frontmatterManagerGesture';
import type { ScanComponent } from '../../../vendor/stacki/shared/properties/projectScan';
import { pageOrigin, writeGesture } from '../source/gestureWrite';
import type { Component } from '../project/projectClient';

export function useStudioFrontmatterHost(input: {
  readonly source: string;
  readonly file: string;
  readonly components: readonly Component[];
  readonly enabled: boolean;
  readonly change: (edit: (source: string) => string) => void;
  readonly openCode: (() => void) | undefined;
  readonly openCollection: ((collection: string, entry: string | undefined) => void) | undefined;
}): FrontmatterManagerHost | undefined {
  const { source, enabled } = input;
  const origin = useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    try {
      return pageOrigin(source);
    } catch {
      return undefined; // A page that does not parse has no frontmatter to manage until it does.
    }
  }, [source, enabled]);
  const components = useMemo(() => input.components.map(scanComponentOf), [input.components]);
  if (origin === undefined) {
    return undefined;
  }
  return {
    file: origin,
    pagePath: input.file.replace(/^\/+/, ''),
    components,
    apply: (operation) => {
      let refused: ManagerProblem | undefined;
      input.change((text) => {
        const built = frontmatterManagerGesture(pageOrigin(text), operation);
        if (!built.ok) {
          refused = built.result.problem;
          return text;
        }
        return writeGesture(text, built.gesture);
      });
      return refused;
    },
    resolve: undefined,
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: undefined,
    openPackages: undefined,
    selectNode: undefined,
    openCode: input.openCode,
    openCollection: input.openCollection,
  };
}

// The scan's shape, from Studio's own component list: what the Components section's picker and prop check read.
function scanComponentOf(component: Component): ScanComponent {
  return {
    path: component.file,
    file: component.file,
    name: component.name,
    folder: component.folder ?? '',
    schema: component.fields,
    ...(component.isLayout === true ? { isLayout: true } : {}),
    ...(component.hasRest === true ? { hasRest: true } : {}),
  };
}
