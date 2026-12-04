// What the Frontmatter manager needs from the app it runs in. Desktop and Studio each build one: the page as the
// writer last read it, the one function that writes an edit through that app's page writer (one undo step), and the
// pickers and openers it has. An absent opener hides the action that needs it; an absent writer leaves the
// sections read-only.
import type { FileCode } from '../../../../shared/engine/variableRename';
import type { ManagerOperation } from '../../../../shared/engine/frontmatterManager/managerEdit';
import type { ManagerProblem } from '../../../../shared/engine/frontmatterManager/managerTypes';
import type { CodeReveal } from '../../../lib/codeReveal';
import type { ScanComponent } from '../../../../shared/properties/projectScan';

export interface FrontmatterManagerHost {
  /** The page as the writer last read it: its text and its parse with source ranges. */
  readonly file: FileCode | undefined;
  /** The open page, project-relative (`src/pages/index.astro`). */
  readonly pagePath: string | undefined;
  readonly components: readonly ScanComponent[];
  /** Writes the edit as one undo step through the page writer; the reason when it is refused, undefined when sent. */
  readonly apply: ((operation: ManagerOperation) => ManagerProblem | undefined) | undefined;
  /** The project file an import names, project-relative, or undefined when it cannot be told. */
  readonly resolve: ((spec: string) => Promise<string | undefined>) | undefined;
  /** A project file's text, for checking what a module exports; undefined when it cannot be read. */
  readonly readText: ((path: string) => Promise<string | undefined>) | undefined;
  /** Project files whose path matches a query, project-relative. */
  readonly findFiles: ((query: string) => Promise<readonly string[]>) | undefined;
  /** The absolute path the thumbnail loader reads for a project file; undefined draws the file's icon. */
  readonly thumbnailPath: ((path: string) => string | undefined) | undefined;
  /** Opens a project file; with `at`, centred on those lines and banded briefly (src/ui/codeRevealFlash.ts). */
  readonly openFile: ((path: string, at?: CodeReveal) => void) | undefined;
  readonly openPackages: ((name: string) => void) | undefined;
  readonly selectNode: ((nodeId: string) => void) | undefined;
  /** Opens the frontmatter in the floating code editor; with `at`, on those lines of the page's source, banded. */
  readonly openCode: ((at?: CodeReveal) => void) | undefined;
  /** Opens the CMS panel on a content collection, at one entry when `entry` names it. Absent where the app has none. */
  readonly openCollection?: ((collection: string, entry: string | undefined) => void) | undefined;
}
