import { parsePageOrder } from './pageOrder';
import { COMPONENT_SOURCE_FILE, parseComponentSources } from './componentSources';
import { validateGuidePreferences } from './guidePreferences';
import { parsePublishSource } from '../properties/publishConfig';
import { parseDestinationsSource } from './publishDestinations';
// Only these reviewed project files are exposed through the metadata transport.
import { object, optional, record, text, boolean } from '../core/boundary';
import { parseComponentDefaults } from './componentDefaults';
import type { Result } from '../core/result';
import { parseStyleKeepList } from './styleKeepList';
import { PROJECT_FOLDERS_FILE, parseProjectFolders } from './projectFolders';
import { ROLES_FILE, parseProjectRolesSource } from './projectRoles';
import { INSTRUCTIONS_FILE, parseInstructionSettings } from './instructions';
import { AUDIT_IGNORES_FILE, parseAuditIgnores } from './auditIgnores';
import { BREAKPOINTS_FILE, parseBreakpointsSource } from './projectBreakpoints';
import { BREAKPOINT_SYNC_FILE, parseBreakpointSyncSource } from './breakpointSyncRecord';
import { VARIABLE_VISIBILITY_FILE, parseVariableVisibilitySource } from './variableVisibility';
import { COMPONENT_CANVAS_FILE, parseComponentCanvasSource } from './componentCanvas';
import { CMS_VIEWS_FILE } from './cmsViews';
import { parseCmsViewsSource } from './cmsViewsParse';
import { FORMATTING_FILE, parseFormattingSource } from './formatting/formattingSetting';

export const METADATA_FILES = {
  audits: AUDIT_IGNORES_FILE,
  breakpoints: BREAKPOINTS_FILE,
  breakpointSync: BREAKPOINT_SYNC_FILE,
  cmsViews: CMS_VIEWS_FILE,
  componentCanvas: COMPONENT_CANVAS_FILE,
  componentSources: COMPONENT_SOURCE_FILE,
  components: '.stacki/components.json',
  folders: PROJECT_FOLDERS_FILE,
  formatting: FORMATTING_FILE,
  guide: '.stacki/guide.json',
  instructions: INSTRUCTIONS_FILE,
  pages: '.stacki/pages.json',
  publish: '.stacki/publish.json',
  publishDestinations: '.stacki/publish-destinations.json',
  roles: ROLES_FILE,
  styles: '.stacki/styles.json',
  variables: VARIABLE_VISIBILITY_FILE,
} as const;
export type MetadataKind = keyof typeof METADATA_FILES;
export interface MetadataFile {
  readonly source?: string;
}
export function metadataKind(input: unknown): MetadataKind {
  if (input === 'componentSources' || input === 'componentCanvas') {
    return input;
  }
  if (
    input === 'components' ||
    input === 'guide' ||
    input === 'publish' ||
    input === 'publishDestinations' ||
    input === 'pages' ||
    input === 'styles' ||
    input === 'folders' ||
    input === 'formatting' ||
    input === 'roles' ||
    input === 'instructions' ||
    input === 'audits' ||
    input === 'breakpoints' ||
    input === 'breakpointSync' ||
    input === 'cmsViews' ||
    input === 'variables'
  ) {
    return input;
  }
  throw new Error('Unknown project metadata file');
}
export function metadataSource(input: unknown): string {
  // A metadata file is the user's own project data: any length one string holds is read (AGENTS.md rule 11), and
  // text() already stops at that platform ceiling.
  return text(input);
}
export const parseMetadataFile = object({ source: optional(metadataSource) });
export const parseMetadataWrite = object({
  kind: metadataKind,
  source: metadataSource,
  base: optional(metadataSource),
});
export function parseMetadataResult(input: unknown): Result<MetadataFile> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parseMetadataFile(value['value']) };
  }
  const error = object({ code: text, message: text })(value['error']);
  return { ok: false, error };
}
export function validateMetadata(kind: MetadataKind, source: string): void {
  metadataSource(source);
  if (kind === 'publish') {
    parsePublishSource(source);
    return;
  }
  if (kind === 'publishDestinations') {
    parseDestinationsSource(source);
    return;
  }
  if (kind === 'roles') {
    parseProjectRolesSource(source);
    return;
  }
  if (kind === 'breakpoints') {
    // A write of a file the parser refuses never reaches disk: the failure is thrown to the transport like the others.
    const parsed = parseBreakpointsSource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  if (kind === 'breakpointSync') {
    const parsed = parseBreakpointSyncSource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  if (kind === 'componentCanvas') {
    const parsed = parseComponentCanvasSource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  if (kind === 'cmsViews') {
    // Saved table views: a file the parser refuses never reaches disk, as with every other kind.
    const parsed = parseCmsViewsSource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  if (kind === 'formatting') {
    // The formatter choice and Format on save (docs/formatting.md): a refused file never reaches disk.
    const parsed = parseFormattingSource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  if (kind === 'variables') {
    // Writes of a file the parser refuses never reach disk: a failure is thrown to the transport like the others.
    const parsed = parseVariableVisibilitySource(source);
    if (!parsed.ok) {
      throw new Error(parsed.error.message);
    }
    return;
  }
  const input: unknown = JSON.parse(source);
  if (kind === 'componentSources') {
    parseComponentSources(input);
    return;
  }
  if (kind === 'pages') {
    parsePageOrder(input);
    return;
  }
  if (kind === 'styles') {
    parseStyleKeepList(input);
    return;
  }
  if (kind === 'folders') {
    parseProjectFolders(input);
    return;
  }
  if (kind === 'instructions') {
    parseInstructionSettings(input);
    return;
  }
  if (kind === 'audits') {
    parseAuditIgnores(input);
    return;
  }
  if (kind === 'components') {
    parseComponentDefaults(input);
  } else {
    const value = record(input);
    if (value['version'] !== 1) {
      throw new Error('Unsupported guide settings version');
    }
    validateGuidePreferences(value['settings']);
  }
}
