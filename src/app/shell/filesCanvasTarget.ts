// Which place on the canvas an `.astro` file from the Files panel opens in, decided from the project scan alone:
//
//   - a page (listed in `scan.pages`) opens as the open page, as the Pages panel opens it;
//   - a layout (listed in `scan.layouts`, or a component the scan marks as one) opens as the edited document, the
//     Components panel's own open (`openComponent` with a jump): the component canvas does not take layouts;
//   - any other component of the project opens in the component canvas, the Components panel's "Open in canvas";
//   - a package's component, an `.astro` file the scan does not list, any other kind of file and a folder have none.
//
// Pure, so the rule is tested without the app around it (test/renderer/app/filesCanvasTarget.test.js).
import { assert } from '../../../shared/core/assert';
import type { ExplorerPath } from '../../../shared/ipc/fileExplorer';
import type { ScanComponent, ScanPage, ScanResult } from '../../../shared/properties/projectScan';

export type FilesCanvasTarget =
  | { readonly kind: 'page'; readonly page: ScanPage }
  | { readonly kind: 'layout'; readonly component: ScanComponent }
  | { readonly kind: 'component'; readonly component: ScanComponent };

export interface FilesCanvasPlace {
  readonly scan: Pick<ScanResult, 'pages' | 'layouts' | 'components'>;
  /** The open project's folder; empty while no project is open. */
  readonly projectPath: string;
  /** `darwin`, `win32` or `linux`: separators and whether case tells paths apart follow it. */
  readonly platform: string;
}

const ASTRO_FILE = /\.astro$/i;

/** Where `path` (project-relative, `/`-separated) opens on the canvas, or undefined when the canvas has no place for it. */
export function filesCanvasTargetOf(place: FilesCanvasPlace, path: ExplorerPath): FilesCanvasTarget | undefined {
  assert(path !== '', 'filesCanvasTargetOf: the project root is a folder, not a file');
  if (place.projectPath === '') {
    return undefined;
  }
  if (!ASTRO_FILE.test(path)) {
    return undefined;
  }
  const absolute = absoluteOf(place, path);
  const same = (candidate: string): boolean => samePath(candidate, absolute, place.platform);
  const page = place.scan.pages.find((each) => same(each.path));
  if (page !== undefined) {
    return { kind: 'page', page };
  }
  const isFile = (component: ScanComponent): boolean => component.file === path || same(component.path);
  const layout = place.scan.layouts.find(isFile);
  const component = layout ?? place.scan.components.find(isFile);
  if (component === undefined) {
    return undefined;
  }
  // A package's component lives outside the project's own code: neither canvas edits it.
  if (component.origin?.kind === 'package') {
    return undefined;
  }
  if (layout !== undefined) {
    return { kind: 'layout', component };
  }
  if (component.isLayout === true) {
    return { kind: 'layout', component };
  }
  return { kind: 'component', component };
}

function absoluteOf(place: FilesCanvasPlace, path: ExplorerPath): string {
  const separator = place.platform === 'win32' ? '\\' : '/';
  return `${place.projectPath.replace(/[\\/]+$/, '')}${separator}${path.split('/').join(separator)}`;
}

// macOS and Windows folders usually ignore case, so the scan's path and the panel's may differ only in it.
function samePath(left: string, right: string, platform: string): boolean {
  const normal = (value: string): string => {
    const slashes = value.replace(/\\/g, '/');
    return platform === 'linux' ? slashes : slashes.toLowerCase();
  };
  return normal(left) === normal(right);
}
