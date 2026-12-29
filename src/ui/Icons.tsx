import { centralIcon, centralIconSize } from './central/CentralIcon';
import {
  add as centralAdd,
  arrowDown as centralArrowDown,
  arrowLeftRight as centralArrowLeftRight,
  arrowRight as centralArrowRight,
  arrowRotateClockwise as centralArrowRotateClockwise,
  asterisk as centralAsterisk,
  audio as centralAudio,
  braces as centralBraces,
  branch as centralBranch,
  bucket as centralBucket,
  bulletList as centralBulletList,
  calendar as centralCalendar,
  canvas as centralCanvas,
  devices as centralDevices,
  check as centralCheck,
  chevronDown as centralChevronDown,
  chevronLeft as centralChevronLeft,
  chevronRight as centralChevronRight,
  chevronUp as centralChevronUp,
  clock as centralClock,
  close as centralClose,
  code as centralCode,
  collapse as centralCollapse,
  collapseVertical as centralCollapseVertical,
  collection as centralCollection,
  comment as centralComment,
  cube as centralCube,
  marketplace as centralMarketplace,
  componentAdd as centralComponentAdd,
  componentEdit as centralComponentEdit,
  copy as centralCopy,
  corner as centralCorner,
  database as centralDatabase,
  macbookAir as centralMacbookAir,
  smartwatch1 as centralSmartwatch,
  studioDisplayXdr as centralStudioDisplayXdr,
  television as centralTelevision,
  studioDisplay as centralStudioDisplay,
  drag as centralDrag,
  droplet as centralDroplet,
  ease as centralEase,
  edit as centralEdit,
  expand as centralExpand,
  expandVertical as centralExpandVertical,
  external as centralExternal,
  eye as centralEye,
  eyeOff as centralEyeOff,
  file as centralFile,
  filter as centralFilter,
  folder as centralFolder,
  folderAdd as centralFolderAdd,
  folderOpen as centralFolderOpen,
  microphone as centralMicrophone,
  guide as centralGuide,
  globe as centralGlobe,
  liveFull as centralLiveFull,
  help as centralHelp,
  history as centralHistory,
  image as centralImage,
  vector as centralVector,
  layers as centralLayers,
  layout as centralLayout,
  link as centralLink,
  lock as centralLock,
  plug as centralPlug,
  barsThree as centralBarsThree,
  mail as centralMail,
  mapPin as centralMapPin,
  merge as centralMerge,
  more as centralMore,
  moreVertical as centralMoreVertical,
  number as centralNumber,
  mathScientific as centralMathScientific,
  mathNotes as centralMathNotes,
  brackets1 as centralBrackets1,
  openQuote2 as centralOpenQuote2,
  placeholder as centralPlaceholder,
  panelRight as centralPanelRight,
  paperclip as centralPaperclip,
  paragraph as centralParagraph,
  fileText as centralFileText,
  robot as centralRobot,
  phone as centralPhone,
  phoneCall as centralPhoneCall,
  pin as centralPin,
  play as centralPlay,
  properties as centralProperties,
  repeat as centralRepeat,
  search as centralSearch,
  shieldSearch as centralShieldSearch,
  flowDiagram as centralFlowDiagram,
  server as centralServer,
  zap as centralZap,
  moveFolder as centralMoveFolder,
  roles as centralRoles,
  settings as centralSettings,
  target as centralTarget,
  sort as centralSort,
  layoutGridTwo as centralLayoutGridTwo,
  listMenu as centralListMenu,
  textBlock as centralTextBlock,
  sparkle as centralSparkle,
  star as centralStar,
  sync as centralSync,
  table as centralTable,
  tablet as centralTablet,
  terminal as centralTerminal,
  text as centralText,
  textSize as centralTextSize,
  toggle as centralToggle,
  trashCanSimple as centralTrashCanSimple,
  redo as centralRedo,
  undo as centralUndo,
  unlink as centralUnlink,
  upload as centralUpload,
  styles as centralStyles,
  variables as centralVariables,
  warning as centralWarning,
  exclamationCircle as centralExclamationCircle,
  documentSparkle as centralDocumentSparkle,
} from './central/centralGeometry';
import { type IconProps, ASTRO_ASSET_ACCENT, I, I24 } from './IconBase';
import * as paths from './iconPaths';
export {
  ElementComponentIcon,
  ElementSlotIcon,
  CustomElementIcon,
  ElementDivIcon,
  ElementImageIcon,
  ElementSectionIcon,
  ElementListDefaultIcon,
  ElementListItemIcon,
  ElementLinkIcon,
  ElementHeading1Icon,
  ElementHeading2Icon,
  ElementHeading3Icon,
  ElementHeading4Icon,
  ElementHeading5Icon,
  ElementHeading6Icon,
  ElementVideoIcon,
  ElementFormBlockIcon,
  ElementInputIcon,
  ElementSelectIcon,
  ElementButtonIcon,
  HomeIcon,
  elementIcon,
} from './ElementIcons';

export { type IconProps, ASTRO_ASSET_ACCENT } from './IconBase';

export const ComponentEditIcon = /* @__PURE__ */ centralIcon(centralComponentEdit);

export const GitHubIcon = (props: IconProps) => (
  <I24 {...props}>
    <path fill="currentColor" d={paths.githubIconPath} />
  </I24>
);

export const GoogleIcon = (props: IconProps) => (
  <I24 {...props}>
    <path fill="currentColor" d={paths.googleIconPath} />
  </I24>
);

export const SanityIcon = (props: IconProps) => (
  <I24 {...props}>
    <path fill="currentColor" d={paths.sanityIconPath} />
  </I24>
);

export const PayloadIcon = (props: IconProps) => (
  <I24 {...props}>
    <path fill="currentColor" d={paths.payloadIconPath} />
  </I24>
);

// The EmDash mark, drawn on its own 118-unit grid and scaled into the 24-unit frame the other CMS marks share, so it
// takes the same size and color as Payload's and Sanity's.
export const EmDashIcon = (props: IconProps) => (
  <I24 {...props}>
    <g fill="currentColor" transform={`scale(${24 / paths.EMDASH_GRID_UNITS})`}>
      <path d={paths.emDashFramePath} />
      <path d={paths.emDashDashPath} />
    </g>
  </I24>
);

// Media hosts in the Assets panel's sources. Simplified marks drawn here, never
// loaded from the hosts: the cloud for Cloudflare R2, the rabbit for Bunny, and a
// plain bucket for any other S3-compatible host.
export const CloudflareIcon = (props: IconProps) => (
  <I24 {...props}>
    <path fill="currentColor" d="M16.9 18.5H6.6a4.1 4.1 0 0 1-.7-8.15 5.9 5.9 0 0 1 11.2-1.6 4.9 4.9 0 0 1-.2 9.75Z" />
  </I24>
);

export const BunnyIcon = (props: IconProps) => (
  <I24 {...props}>
    <g fill="currentColor">
      <ellipse cx="8.8" cy="6.6" rx="2" ry="4.9" transform="rotate(-12 8.8 6.6)" />
      <ellipse cx="15.2" cy="6.6" rx="2" ry="4.9" transform="rotate(12 15.2 6.6)" />
      <circle cx="12" cy="15.4" r="6.1" />
    </g>
  </I24>
);

export const BucketIcon = /* @__PURE__ */ centralIcon(centralBucket);

export const AudioFileIcon = /* @__PURE__ */ centralIcon(centralAudio);

// Brand marks inherit the label color to stay legible on both white and dark buttons.
export const LumosIcon = ({ size = 16, className, style }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 123 120"
    fill="currentColor"
    className={className}
    style={{ display: 'block', flexShrink: 0, ...style, pointerEvents: 'none' }}
    aria-hidden="true"
  >
    <path d={paths.lumosIconPath} />
  </svg>
);

export const AstroIcon = ({ size = 16, className, style }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 370 467"
    fill="currentColor"
    className={className}
    style={{ display: 'block', flexShrink: 0, ...style, pointerEvents: 'none' }}
    aria-hidden="true"
  >
    <path d={paths.astroIconFlamePath} />
    <path d={paths.astroIconLetterPath} />
  </svg>
);

export const FileIcon = /* @__PURE__ */ centralIcon(centralFile);
/** A server or a host machine (Central's "server" outline). A page built on each visit draws `BuildOnVisitIcon`. */
export const ServerIcon = /* @__PURE__ */ centralIcon(centralServer);
/**
 * A page built on each visit (SSR): Central's "zap" bolt, made the moment a visitor asks. Drawn only through
 * `renderingModeIcon` (src/ui/renderingModeIcon.tsx), so every place that shows a rendering mode shows the same mark.
 */
export const BuildOnVisitIcon = /* @__PURE__ */ centralIcon(centralZap);

// A document with text lines: the Instructions panel holds the project's Markdown files.
export const InstructionsIcon = /* @__PURE__ */ centralIcon(centralFileText);

// A robot: an agent definition, the persona a coding agent runs as (Settings > Agents).
export const AgentIcon = /* @__PURE__ */ centralIcon(centralRobot);

// A search inside a shield: robots.txt says which search crawlers may read which pages (Settings > Robots.txt).
// Central's `shield-search` (set 15110:27742). Not a robot: Agents already draws one.
export const RobotsIcon = /* @__PURE__ */ centralIcon(centralShieldSearch);

// One node branching to two: the sitemap lists the site's page tree (Settings > Sitemap).
// Central's `agent, flow, diagram, org` (set 13850:26468).
export const SitemapIcon = /* @__PURE__ */ centralIcon(centralFlowDiagram);

// A document with a sparkle: a skill is a written playbook an agent picks up when a task calls for it.
export const SkillIcon = /* @__PURE__ */ centralIcon(centralDocumentSparkle);

// An easing curve: what the editor behind it edits.
export const EaseIcon = /* @__PURE__ */ centralIcon(centralEase);

export const ComponentIcon = /* @__PURE__ */ centralIcon(centralCube);

// Three tall columns represent the preview's column guide.
export const GuideIcon = /* @__PURE__ */ centralIcon(centralGuide);

export const LayoutIcon = /* @__PURE__ */ centralIcon(centralLayout);

// The class `:root[dir='rtl'] .icon-mirror-rtl` (controls.css) flips: a chevron that means back, next or "opens to this side"
// points the other way in a right-to-left language, where reading runs from right to left. The drawing itself never changes.
function mirroredInRightToLeft(Icon: ReturnType<typeof centralIcon>): ReturnType<typeof centralIcon> {
  return function MirroredIcon(props: IconProps & { readonly title?: string }) {
    const className = props.className === undefined ? 'icon-mirror-rtl' : `icon-mirror-rtl ${props.className}`;
    return <Icon {...props} className={className} />;
  };
}

// A window with its right-hand column marked: the Style and Settings panel. It toggles the inspector, which sits at the inline end: on the left in a right-to-left language.
export const PanelRightIcon = /* @__PURE__ */ mirroredInRightToLeft(/* @__PURE__ */ centralIcon(centralPanelRight));

export const TextIcon = /* @__PURE__ */ centralIcon(centralText);

export const CommentIcon = /* @__PURE__ */ centralIcon(centralComment);

export const CodeIcon = /* @__PURE__ */ centralIcon(centralCode);

// A ::before / ::after layer: the two colons that name a pseudo-element.
export const PseudoElementIcon = (props: IconProps) => (
  <I {...props}>
    <path d="M5.5 5.25h.01M5.5 10.75h.01M10.5 5.25h.01M10.5 10.75h.01" strokeWidth={2.4} />
  </I>
);

export const PencilIcon = /* @__PURE__ */ centralIcon(centralEdit);

export const TagIcon = /* @__PURE__ */ centralIcon(centralCode);

export const ChevronLeftIcon = /* @__PURE__ */ mirroredInRightToLeft(/* @__PURE__ */ centralIcon(centralChevronLeft));

export const ChevronRightIcon = /* @__PURE__ */ mirroredInRightToLeft(/* @__PURE__ */ centralIcon(centralChevronRight));

/** A pushpin: what a table pins as its columns. */
export const PinIcon = /* @__PURE__ */ centralIcon(centralPin);

export const ChevronDownIcon = /* @__PURE__ */ centralIcon(centralChevronDown);

export const ChevronUpIcon = /* @__PURE__ */ centralIcon(centralChevronUp);

export const PlusIcon = /* @__PURE__ */ centralIcon(centralAdd);

// Central's clockwise rotate arrow: reload, refresh, rescan and update.
export const RefreshIcon = /* @__PURE__ */ centralIcon(centralArrowRotateClockwise);

// Two arrows chasing each other: a field kept in step with another.
export const SyncIcon = /* @__PURE__ */ centralIcon(centralSync);

export const CloseIcon = /* @__PURE__ */ centralIcon(centralClose);

export const ComponentPropertiesIcon = /* @__PURE__ */ centralIcon(centralProperties);

export const VariableTextSizeIcon = /* @__PURE__ */ centralIcon(centralTextSize);

export const FieldNumberIcon = /* @__PURE__ */ centralIcon(centralNumber);

// List prop — Central's bullet-list (Figma 5656:58264): a prop that holds a list of items, not code.
export const FieldListIcon = /* @__PURE__ */ centralIcon(centralBulletList);

// Make a component out of what's selected — the component cube with a plus.
export const ComponentPlusIcon = /* @__PURE__ */ centralIcon(centralComponentAdd);

export const ExpandVerticalIcon = /* @__PURE__ */ centralIcon(centralExpandVertical);

export const CollapseVerticalIcon = /* @__PURE__ */ centralIcon(centralCollapseVertical);

export const RepeatIcon = /* @__PURE__ */ centralIcon(centralRepeat);

export const PreviewIcon = /* @__PURE__ */ centralIcon(centralEye);

// A padlock: the Settings panel's Secrets tab, and the secret rows' hidden values.
export const LockIcon = /* @__PURE__ */ centralIcon(centralLock);
export const PlugIcon = /* @__PURE__ */ centralIcon(centralPlug);

// A play triangle: the titlebar button runs the site, so it reads as "run" rather than "look".
export const PlayIcon = /* @__PURE__ */ centralIcon(centralPlay);

export const FolderIcon = /* @__PURE__ */ centralIcon(centralFolder);

export const FolderDefaultIcon = /* @__PURE__ */ centralIcon(centralFolder);

export const CollectionIcon = /* @__PURE__ */ centralIcon(centralCollection);

export const FolderPlusIcon = /* @__PURE__ */ centralIcon(centralFolderAdd);

export const UploadCloudIcon = /* @__PURE__ */ centralIcon(centralUpload);

export const BracesIcon = /* @__PURE__ */ centralIcon(centralBraces);

export const ResetIcon = /* @__PURE__ */ centralIcon(centralUndo);

export const RedoIcon = /* @__PURE__ */ centralIcon(centralRedo);

export const DragIcon = /* @__PURE__ */ centralIcon(centralDrag);

// An eye with a slash distinguishes hidden nodes in the Navigator.
export const HideIcon = /* @__PURE__ */ centralIcon(centralEyeOff);

// The asterisk a required prop is marked with: a Visibility of Required.
export const RequiredIcon = /* @__PURE__ */ centralIcon(centralAsterisk);

// The slash crosses the cursor with gaps so both shapes read at Navigator size.
export const PointerEventsNoneIcon = (props: IconProps) => (
  <I {...props} size={centralIconSize(props.size ?? 16)} strokeWidth={1}>
    <path d="M8.6 5.3 3 3l2.3 5.6m5.5-2.4 2.7 1.1-4.8 1.4-1.4 4.8-1.1-2.7M2.5 13.5l11-11" />
  </I>
);

// A computer keyboard, drawn here because the icon set's own "keyboard" is a piano's.
export const KeyboardIcon = (props: IconProps) => (
  <I {...props} size={centralIconSize(props.size ?? 16)} strokeWidth={1}>
    <path d="M3 4h10a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 13 12H3a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 3 4Zm1 2.5h.01M6.65 6.5h.01M9.35 6.5h.01M12 6.5h.01M5.5 9.5h5" />
  </I>
);

export const CheckIcon = /* @__PURE__ */ centralIcon(centralCheck);
/** The microphone of the composer's dictation button, also the Dictation tab's mark in Settings. */
export const MicrophoneIcon = /* @__PURE__ */ centralIcon(centralMicrophone);

// The "goes here" elbow: one side of a condition, in the navigator.
export const CornerIcon = /* @__PURE__ */ centralIcon(centralCorner);

export const BranchIcon = /* @__PURE__ */ centralIcon(centralBranch);

// The reverse of BranchIcon: a side branch curving back into the trunk. The
// arrowhead is what tells the two apart at 12px — without it a merge and a
// branch are the same three dots and a curve.
// A clock turned back — the panel is about what the project looked like
// before, and a plain clock would read as "scheduled".
export const HistoryIcon = /* @__PURE__ */ centralIcon(centralHistory);

export const MergeIcon = /* @__PURE__ */ centralIcon(centralMerge);

export const ExternalIcon = /* @__PURE__ */ centralIcon(centralExternal);

export const MaximizeIcon = /* @__PURE__ */ centralIcon(centralExpand);

export const MinimizeIcon = /* @__PURE__ */ centralIcon(centralCollapse);

export const DesktopIcon = /* @__PURE__ */ centralIcon(centralStudioDisplay);

// Central's macbook-air: the Laptop device in the preview bar and in Settings > Breakpoints.
export const LaptopIcon = /* @__PURE__ */ centralIcon(centralMacbookAir);

// Central's studio-display (xdr, imac): the breakpoint just wider than Desktop.
export const StudioDisplayXdrIcon = /* @__PURE__ */ centralIcon(centralStudioDisplayXdr);

// Central's smartwatch-1: a breakpoint narrower than the Phone.
export const SmartwatchIcon = /* @__PURE__ */ centralIcon(centralSmartwatch);

// Central's television: each breakpoint wider than the first one past Desktop (Settings > Breakpoints, the preview bar).
export const TelevisionIcon = /* @__PURE__ */ centralIcon(centralTelevision);

export const TabletIcon = /* @__PURE__ */ centralIcon(centralTablet);

export const PhoneIcon = /* @__PURE__ */ centralIcon(centralPhone);

export const AssetManagerIcon = /* @__PURE__ */ centralIcon(centralImage, 20);

// Webflow's CMS icon, drawn on a 16px grid — scaled up for the rail.
export const CmsIcon = /* @__PURE__ */ centralIcon(centralDatabase, 20);

// The Apps rail icon. Central has no grid-with-plus glyph, so the collection stack stands in until it does.
// A storefront: apps are installed from the marketplace, and the grid it replaced read as a table.
export const AppsIcon = /* @__PURE__ */ centralIcon(centralMarketplace, 20);

// The Stacki mark from the wordmark (welcome/StackiLogo.tsx), in `currentColor`
// so it takes the color of the row it sits in.
export const StackiMarkIcon = ({ size = 16, className, style }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 458 458"
    fill="none"
    className={className}
    style={{ display: 'block', flexShrink: 0, ...style }}
    aria-hidden="true"
  >
    <path d={paths.stackiMarkPath} fill="currentColor" />
  </svg>
);

export const PagePanelIcon = /* @__PURE__ */ centralIcon(centralFile, 20);

// Indented menu rows: the Navigator's tree, apart from Git's branch and merge symbols.
export const NavigatorIcon = /* @__PURE__ */ centralIcon(centralBarsThree, 20);

export const ComponentFillIcon = /* @__PURE__ */ centralIcon(centralCube, 20);

export const LayersIcon = /* @__PURE__ */ centralIcon(centralLayers);

export const CanvasIcon = /* @__PURE__ */ centralIcon(centralCanvas);

// A laptop with a phone: the canvas that shows every breakpoint at once.
export const AllBreakpointsIcon = /* @__PURE__ */ centralIcon(centralDevices);

// Three dots: the row's own menu, shown on hover.
export const MoreIcon = /* @__PURE__ */ centralIcon(centralMore);

// Three dots stacked: a list row's menu that is always on show (the Frontmatter manager's rows).
export const MoreVerticalIcon = /* @__PURE__ */ centralIcon(centralMoreVertical);

export const CopyIcon = /* @__PURE__ */ centralIcon(centralCopy);

// Compressing an asset, in its tile's menu and the selection toolbar: Central's `minimize-45, arrow, shrink` (set 9303:25133).
export const CompressIcon = /* @__PURE__ */ centralIcon(centralCollapse);

// --- CMS field types -------------------------------------------------------

export const ParagraphIcon = /* @__PURE__ */ centralIcon(centralParagraph);

export const SwitchIcon = /* @__PURE__ */ centralIcon(centralToggle);

export const CalendarIcon = /* @__PURE__ */ centralIcon(centralCalendar);

// A time of day: the picker's time tab.
export const ClockIcon = /* @__PURE__ */ centralIcon(centralClock);

// A place on a map: a CMS location field.
export const MapPinIcon = /* @__PURE__ */ centralIcon(centralMapPin);

// An attached file: a CMS file field.
export const PaperclipIcon = /* @__PURE__ */ centralIcon(centralPaperclip);

export const MailIcon = /* @__PURE__ */ centralIcon(centralMail);

export const PhoneCallIcon = /* @__PURE__ */ centralIcon(centralPhoneCall);

export const DropletIcon = /* @__PURE__ */ centralIcon(centralDroplet);

export const HelpCircleIcon = /* @__PURE__ */ centralIcon(centralHelp);

// A warning: a triangle with an exclamation mark, the triangle at 40% so the mark reads first.
export const WarningTriangleIcon = /* @__PURE__ */ centralIcon(centralWarning);

// An error: an exclamation mark in a circle (the Audits severity tags pair it with the warning triangle).
export const ExclamationCircleIcon = /* @__PURE__ */ centralIcon(centralExclamationCircle);

export const GearIcon = /* @__PURE__ */ centralIcon(centralSettings);
// A crosshair: "Show instances" finds where a component sits. Two people: the Roles submenu, as on the Roles tab.
// A folder with an arrow leaving it: "Move to folder…" (Figma move-folder).
export const MoveFolderIcon = /* @__PURE__ */ centralIcon(centralMoveFolder);
export const TargetIcon = /* @__PURE__ */ centralIcon(centralTarget);
export const UsersIcon = /* @__PURE__ */ centralIcon(centralRoles);

export const TrashIcon = /* @__PURE__ */ centralIcon(centralTrashCanSimple);

export const FolderOpenIcon = /* @__PURE__ */ centralIcon(centralFolderOpen);

export const SparkleIcon = /* @__PURE__ */ centralIcon(centralSparkle);
/** How important a page is, among a sitemap's hints. */
export const StarIcon = /* @__PURE__ */ centralIcon(centralStar);

export const UploadIcon = /* @__PURE__ */ centralIcon(centralUpload);

export const SearchIcon = /* @__PURE__ */ centralIcon(centralSearch);

// A list's filters: a funnel, as a builder's collection list settings draw them.
export const FilterIcon = /* @__PURE__ */ centralIcon(centralFilter);

// A list's sort: an up-and-down arrow beside the lines it orders.
export const SortIcon = /* @__PURE__ */ centralIcon(centralSort);

// The Assets panel's views: tiles in a grid, rows with a thumbnail and two lines, and compact rows.
export const GridViewIcon = /* @__PURE__ */ centralIcon(centralLayoutGridTwo);
export const ListViewIcon = /* @__PURE__ */ centralIcon(centralTextBlock);
export const CompactListViewIcon = /* @__PURE__ */ centralIcon(centralListMenu);
/** Central's table: a CMS collection shown as a table of its items. */
export const TableViewIcon = /* @__PURE__ */ centralIcon(centralTable);
/** Central's globe (Figma 5649:59726): a CMS source read from a web address (an API). */
export const GlobeIcon = /* @__PURE__ */ centralIcon(centralGlobe);
/** Central's link (Figma 5473:1103): a CMS source read from a shared link (a Google Sheet or CSV link). */
export const LinkIcon = /* @__PURE__ */ centralIcon(centralLink);
/** Central's live-full (Figma 7306:63885): a CMS source read from a blog or news feed (RSS or Atom). */
export const FeedIcon = /* @__PURE__ */ centralIcon(centralLiveFull);

// Disconnecting a setting from a property: a chain link broken in two.
// A link broken in two: what disconnecting a value from what it was bound to does.
export const UnlinkIcon = /* @__PURE__ */ centralIcon(centralUnlink);

export const TerminalIcon = /* @__PURE__ */ centralIcon(centralTerminal);

// The direction arrows that the Style panel's flex direction bar (DirectionControl.tsx) and the component canvas's
// Layout choices (ComponentCanvasPanel.tsx) both draw. They live here because the two features may not import each other.
export const ArrowDownIcon = /* @__PURE__ */ centralIcon(centralArrowDown);
export const ArrowRightIcon = /* @__PURE__ */ centralIcon(centralArrowRight);

const ROW_WRAP_ICON_FIRST_PATH =
  'M14.207 11.5L10.8535 14.8535L10.1465 14.1465L12.293 12H3V11H12.293L10.1465 8.85352' + 'L10.8535 8.14648L14.207 11.5ZM11 4H3V3H11V4Z';

export function RowWrapIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d={ROW_WRAP_ICON_FIRST_PATH} fill="currentColor" />
      <path opacity="0.4" d="M11 4.20703L4.20703 11H3V10.793L9.79297 4H11V4.20703Z" fill="currentColor" />
    </svg>
  );
}
/** Replace: Central's arrow-left-right (Figma 5579:2309), the file's swap glyph; it has no dedicated replace icon. */
export const ReplaceIcon = /* @__PURE__ */ centralIcon(centralArrowLeftRight);

const AstroImageIcon = /* @__PURE__ */ centralIcon(centralImage);
const AstroPictureIcon = /* @__PURE__ */ centralIcon(centralLayers);
// The <svg> element's icon: an imported .svg file is the third asset, and goes by whatever name the page imports it as.
const AstroSvgIcon = /* @__PURE__ */ centralIcon(centralVector);

// Astro's accent distinguishes optimized images from plain HTML images in the
// palette, props and navigator. `tint: 'inherit'` keeps currentColor for a
// surface that colors its own icons (the canvas tag, whose text and outline
// are one color; an orange glyph there read as an error).
export function astroAssetIcon(name: unknown, size = 16, className?: string, tint: 'astro' | 'inherit' = 'astro') {
  const Icon = astroAssetGlyph(name);
  return <Icon size={size} className={className} style={tint === 'astro' ? { color: ASTRO_ASSET_ACCENT } : undefined} />;
}

function astroAssetGlyph(name: unknown): typeof AstroImageIcon {
  if (name === 'Picture') {
    return AstroPictureIcon;
  }
  return name === 'Image' ? AstroImageIcon : AstroSvgIcon;
}

// Boolean prop — a switch, matching the True/False control the field renders.
export const FieldSwitchIcon = /* @__PURE__ */ centralIcon(centralToggle);

// Variables — the panel that reads a project's CSS custom properties.
export const VariableIcon = /* @__PURE__ */ centralIcon(centralVariables, 20);
/** The paint brush the Style selectors rail draws (central `styles`): a CSS class. */
export const PaintBrushIcon = /* @__PURE__ */ centralIcon(centralStyles, 20);

// A value that is a function (central `math-scientific`): something the page calls, not data it shows.
export const ValueFunctionIcon = /* @__PURE__ */ centralIcon(centralMathScientific);

// A frontmatter (JavaScript) variable: the Frontmatter manager's Variables section and the data picker's Frontmatter group.
// Central's `math-notes`; CSS variables keep VariableIcon, so the two kinds never read as one.
export const FrontmatterVariableIcon = /* @__PURE__ */ centralIcon(centralMathNotes);
// A value that is text (central `open-quote-2`): the quotation marks a string is written between.
export const ValueTextIcon = /* @__PURE__ */ centralIcon(centralOpenQuote2);
// A value that is a list (central `brackets-1`): the square brackets an array is written between.
export const ValueListIcon = /* @__PURE__ */ centralIcon(centralBrackets1);
// A value whose kind is unknown or empty (central `placeholder`): a dashed box that claims nothing.
export const ValueUnknownIcon = /* @__PURE__ */ centralIcon(centralPlaceholder);
