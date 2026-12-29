// The channels of the Settings screens that edit the project's own configuration files on Desktop: Fonts, Redirects,
// Config, Packages, and the trace of a setting written as code. What each carries, what each answers, and the
// preload method that calls it; ipcPayloads.ts, ipcResults.ts and preloadApi.ts each join their part.
//
// Its own file because Studio has none of these screens. These payload parsers reach the font catalog, the whole
// astro.config option catalog and the package rules, and Studio, which shares ipcPayloads.ts, shipped all of them
// without a caller. Studio's inventory puts an empty module in this one's place (scripts/shared-source.json,
// `modules`), so a channel here must be one no shared code calls.

import {
  parseFontInspectRequest,
  parseFontRevertRequest,
  parseFontSetupRequest,
  type FontInspection,
  type FontPlan,
  type FontsChanged,
  type FontsResult,
  type FontsState,
} from '../properties/fonts/fontsContract';
import {
  parseFontChangeRequest,
  parseFontFileSampleRequest,
  parseFontRecoverRequest,
  parseFontSampleRequest,
  type FontSample,
} from '../properties/fonts/fontChanges';
import { parseOnlinePreviewRequest, type FontCatalog } from '../properties/fonts/fontCatalog';
import { parseCatalogRequest, type PackageFonts } from '../properties/fonts/fontProviderRequests';
import { parseFontCapabilitiesRequest, type FontCapabilities } from '../properties/fonts/fontCapabilities';
import {
  parseLiteralEditRequest,
  parseTraceRequest,
  parseTraceRevertRequest,
  type LiteralChanged,
  type LiteralPlan,
  type SettingTrace,
  type TraceResult,
} from '../properties/settingTrace/settingTraceContract';
import {
  parseRedirectsChangeRequest,
  parseRedirectsRevertRequest,
  parseRedirectsSaveRequest,
  type RedirectsChanged,
  type RedirectsPlan,
  type RedirectsResult,
  type RedirectsSource,
  type RedirectsState,
} from '../properties/redirects/redirectsContract';
import {
  parseConfigChangeRequest,
  parseConfigRevertRequest,
  parseConfigSaveRequest,
  type ConfigChanged,
  type ConfigOptionsState,
  type ConfigPlan,
  type ConfigResult,
  type ConfigSource,
} from '../properties/configOptions/configOptionsContract';
import {
  parsePackagesChangeRequest,
  parsePackagesConsentRequest,
  parsePackagesDetailsRequest,
  parsePackagesFlagsRequest,
  parsePackagesSearchRequest,
  parsePackagesStartRequest,
  type JobStatus,
  type PackageDetails,
  type PackageFlag,
  type PackagesPlan,
  type PackagesResult,
  type PackagesState,
  type SearchHit,
} from '../properties/packages/packagesContract';
import { object, pathText } from '../core/boundary';

const project = { projectPath: pathText };

export const SETTINGS_SCREEN_PAYLOADS = {
  // The Fonts screen (Settings > Fonts): describe, check dropped or chosen files, preview and make a setup, undo it.
  'fonts:read': object({ ...project }),
  'fonts:inspect': object({ ...project, request: parseFontInspectRequest }),
  'fonts:choose': object({ ...project }),
  'fonts:preview': object({ ...project, request: parseFontSetupRequest }),
  'fonts:setUp': object({ ...project, request: parseFontSetupRequest }),
  'fonts:revert': object({ ...project, request: parseFontRevertRequest }),
  // Changes to a font already set up (rename, weights, files, replace, remove, tag, role, move), previewed then
  // made; recovery of a change a crash left half written; the online catalog, a preview face, a font's own files.
  'fonts:previewChange': object({ ...project, request: parseFontChangeRequest }),
  'fonts:change': object({ ...project, request: parseFontChangeRequest }),
  'fonts:recover': object({ ...project, request: parseFontRecoverRequest }),
  // Which provider's list (Fontsource's when none is named, as older callers send), and the project's font packages.
  'fonts:catalog': object({ ...project, request: parseCatalogRequest }),
  'fonts:packageFonts': object({ ...project }),
  'fonts:onlinePreview': object({ ...project, request: parseOnlinePreviewRequest }),
  'fonts:sample': object({ ...project, request: parseFontSampleRequest }),
  // What one configured font supports, for the card's Advanced fields.
  'fonts:capabilities': object({ ...project, request: parseFontCapabilitiesRequest }),
  // A font file in the project that is not set up yet, drawn in itself on its row.
  'fonts:fileSample': object({ ...project, request: parseFontFileSampleRequest }),
  // The Redirects screen (Settings > Redirects): describe the list in _redirects or astro.config, preview and make a
  // change, undo it, and the {} view's source.
  'redirects:read': object({ ...project }),
  'redirects:preview': object({ ...project, request: parseRedirectsChangeRequest }),
  'redirects:change': object({ ...project, request: parseRedirectsChangeRequest }),
  'redirects:revert': object({ ...project, request: parseRedirectsRevertRequest }),
  'redirects:readSource': object({ ...project }),
  'redirects:saveSource': object({ ...project, request: parseRedirectsSaveRequest }),
  // The Config screen (Settings > Config): every astro.config option the installed Astro supports, by id; the same
  // six as Site settings, with its undo and `{}` requests.
  'config:read': object({ ...project }),
  'config:preview': object({ ...project, request: parseConfigChangeRequest }),
  'config:change': object({ ...project, request: parseConfigChangeRequest }),
  'config:revert': object({ ...project, request: parseConfigRevertRequest }),
  'config:readSource': object({ ...project }),
  'config:saveSource': object({ ...project, request: parseConfigSaveRequest }),
  // Where a setting written as code comes from (the "Set in code" rows of Settings > Site, Config and Redirects):
  // the trace, then a change of the one literal it found, previewed, made and undone.
  'trace:read': object({ ...project, request: parseTraceRequest }),
  'trace:preview': object({ ...project, request: parseLiteralEditRequest }),
  'trace:change': object({ ...project, request: parseLiteralEditRequest }),
  'trace:revert': object({ ...project, request: parseTraceRevertRequest }),
  // The Packages screen (Settings > Packages): describe the project's packages and health, the online checks the
  // person allows, search and describe a package to add, plan one change, run it in the background, follow it and
  // stop it.
  'packages:read': object({ ...project }),
  'packages:consent': object({ ...project, request: parsePackagesConsentRequest }),
  'packages:check': object({ ...project }),
  'packages:search': object({ ...project, request: parsePackagesSearchRequest }),
  'packages:details': object({ ...project, request: parsePackagesDetailsRequest }),
  'packages:flags': object({ ...project, request: parsePackagesFlagsRequest }),
  'packages:plan': object({ ...project, request: parsePackagesChangeRequest }),
  'packages:start': object({ ...project, request: parsePackagesStartRequest }),
  'packages:job': object({ ...project }),
  'packages:cancel': object({ ...project }),
} as const;

export interface SettingsScreenResults {
  readonly 'fonts:read': FontsResult<FontsState>;
  readonly 'fonts:inspect': FontsResult<FontInspection>;
  readonly 'fonts:choose': FontsResult<FontInspection>;
  readonly 'fonts:preview': FontsResult<FontPlan>;
  readonly 'fonts:setUp': FontsResult<FontsChanged>;
  readonly 'fonts:revert': FontsResult<FontsChanged>;
  readonly 'fonts:previewChange': FontsResult<FontPlan>;
  readonly 'fonts:change': FontsResult<FontsChanged>;
  readonly 'fonts:recover': FontsResult<FontsChanged>;
  readonly 'fonts:catalog': FontsResult<FontCatalog>;
  readonly 'fonts:packageFonts': FontsResult<PackageFonts>;
  readonly 'fonts:onlinePreview': FontsResult<{ readonly bytes: Uint8Array }>;
  readonly 'fonts:sample': FontsResult<FontSample>;
  readonly 'fonts:capabilities': FontsResult<FontCapabilities>;
  readonly 'fonts:fileSample': FontsResult<FontSample>;
  readonly 'redirects:read': RedirectsResult<RedirectsState>;
  readonly 'redirects:preview': RedirectsResult<RedirectsPlan>;
  readonly 'redirects:change': RedirectsResult<RedirectsChanged>;
  readonly 'redirects:revert': RedirectsResult<RedirectsChanged>;
  readonly 'redirects:readSource': RedirectsResult<RedirectsSource>;
  readonly 'redirects:saveSource': RedirectsResult<RedirectsChanged>;
  readonly 'trace:read': TraceResult<SettingTrace>;
  readonly 'trace:preview': TraceResult<LiteralPlan>;
  readonly 'trace:change': TraceResult<LiteralChanged>;
  readonly 'trace:revert': TraceResult<LiteralChanged>;
  readonly 'config:read': ConfigResult<ConfigOptionsState>;
  readonly 'config:preview': ConfigResult<ConfigPlan>;
  readonly 'config:change': ConfigResult<ConfigChanged>;
  readonly 'config:revert': ConfigResult<ConfigChanged>;
  readonly 'config:readSource': ConfigResult<ConfigSource>;
  readonly 'config:saveSource': ConfigResult<ConfigChanged>;
  readonly 'packages:read': PackagesResult<PackagesState>;
  readonly 'packages:consent': PackagesResult<PackagesState>;
  readonly 'packages:check': PackagesResult<PackagesState>;
  readonly 'packages:search': PackagesResult<readonly SearchHit[]>;
  readonly 'packages:details': PackagesResult<PackageDetails>;
  readonly 'packages:flags': PackagesResult<readonly PackageFlag[]>;
  readonly 'packages:plan': PackagesResult<PackagesPlan>;
  readonly 'packages:start': PackagesResult<{ readonly id: string }>;
  readonly 'packages:job': PackagesResult<JobStatus>;
  readonly 'packages:cancel': PackagesResult<{ readonly cancelled: true }>;
}

/** The preload method each channel is called by. */
export interface SettingsScreenMethods {
  readonly readFonts: 'fonts:read';
  readonly inspectFonts: 'fonts:inspect';
  readonly chooseFonts: 'fonts:choose';
  readonly previewFontSetup: 'fonts:preview';
  readonly setUpFont: 'fonts:setUp';
  readonly revertFonts: 'fonts:revert';
  readonly previewFontChange: 'fonts:previewChange';
  readonly changeFont: 'fonts:change';
  readonly recoverFonts: 'fonts:recover';
  readonly fontCatalog: 'fonts:catalog';
  readonly fontPackages: 'fonts:packageFonts';
  readonly previewOnlineFont: 'fonts:onlinePreview';
  readonly fontSample: 'fonts:sample';
  readonly fontCapabilities: 'fonts:capabilities';
  readonly fontFileSample: 'fonts:fileSample';
  readonly readRedirects: 'redirects:read';
  readonly previewRedirects: 'redirects:preview';
  readonly changeRedirects: 'redirects:change';
  readonly revertRedirects: 'redirects:revert';
  readonly readRedirectsSource: 'redirects:readSource';
  readonly saveRedirectsSource: 'redirects:saveSource';
  readonly traceSetting: 'trace:read';
  readonly previewTracedLiteral: 'trace:preview';
  readonly changeTracedLiteral: 'trace:change';
  readonly revertTracedLiteral: 'trace:revert';
  readonly readConfigOptions: 'config:read';
  readonly previewConfigOptions: 'config:preview';
  readonly changeConfigOptions: 'config:change';
  readonly revertConfigOptions: 'config:revert';
  readonly readConfigSource: 'config:readSource';
  readonly saveConfigSource: 'config:saveSource';
  readonly readPackages: 'packages:read';
  readonly consentPackages: 'packages:consent';
  readonly checkPackages: 'packages:check';
  readonly searchPackages: 'packages:search';
  readonly packageDetails: 'packages:details';
  readonly packageFlags: 'packages:flags';
  readonly planPackageChange: 'packages:plan';
  readonly startPackageChange: 'packages:start';
  readonly packageJob: 'packages:job';
  readonly cancelPackageChange: 'packages:cancel';
}
