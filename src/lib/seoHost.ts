// The narrow door between the robots.txt and sitemap editors and whoever holds the project: Electron on
// Desktop (src/ipc/seoBridge.ts), the Studio server when hosted. The editors know nothing else about their
// host. What a person may do arrives here too, from their role; the host's own checks are what hold.
import type {
  SeoChanged,
  SeoChangeRequest,
  SeoReadRequest,
  SeoResult,
  SeoRevertRequest,
  SeoSaveRequest,
  SeoSetupRequest,
  SeoSourceText,
  SeoState,
  SeoTarget,
} from '../../shared/properties/seo/seoContract';
import type { GeneratedReply, GeneratedRequest } from '../../shared/properties/seo/seoGenerated';

/** A host's own plain reason for not describing a project, fit to show (the demo, a role refusal). */
export class SeoRefusal extends Error {
  override readonly name = 'SeoRefusal';
}

export interface SeoUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

export interface SeoHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  /** The person may make visual changes. */
  readonly write: boolean;
  /** The person may read and edit source, and set up what needs code. */
  readonly code: boolean;
  readonly read: (request: SeoReadRequest) => Promise<SeoState>;
  readonly change: (request: SeoChangeRequest) => Promise<SeoResult<SeoChanged>>;
  readonly setUp: (request: SeoSetupRequest) => Promise<SeoResult<SeoChanged>>;
  readonly revert: (request: SeoRevertRequest) => Promise<SeoResult<SeoChanged>>;
  readonly readSource: (request: { readonly target: SeoTarget; readonly file: string }) => Promise<SeoResult<SeoSourceText>>;
  readonly saveSource: (request: SeoSaveRequest) => Promise<SeoResult<SeoChanged>>;
  /** What code makes of the file now: from the running preview, worked out from settings, or a last build. */
  readonly generated: (request: GeneratedRequest) => Promise<GeneratedReply>;
  /** Builds into a temporary folder to show the real file; undefined where the host cannot build. */
  readonly build: ((request: GeneratedRequest) => Promise<GeneratedReply>) | undefined;
  readonly cancelBuild: (() => Promise<void>) | undefined;
  /** The project's preview, where the host has one: a key that changes when it starts, stops or restarts, and how to start it. */
  readonly preview: { readonly key: string; readonly start: (() => void) | undefined } | undefined;
  /** Opens a project file in the Files panel; undefined where there is none. */
  readonly openFile: ((file: string) => void) | undefined;
  /** Opens a project file in the code window, scrolled to a line when one is given; undefined where there is none. */
  readonly openCode: ((file: string, line: number | undefined) => void) | undefined;
  /** Opens Settings at the Sitemap screen (robots.txt's "Create a sitemap"); undefined where there is none. */
  readonly openSitemapSettings: (() => void) | undefined;
  /** Opens Settings > Config at "Site and URLs", the one place the web address is set; undefined where there is none. */
  readonly openWebAddress: (() => void) | undefined;
  /** Opens Settings at the robots.txt screen (the sitemap's "robots.txt" link); undefined where there is none. */
  readonly openRobotsSettings: (() => void) | undefined;
  /** Hands the app an undo step for a change that was written. */
  readonly record: (step: SeoUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
}
