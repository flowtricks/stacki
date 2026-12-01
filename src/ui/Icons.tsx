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
  calendar as centralCalendar,
  canvas as centralCanvas,
  devices as centralDevices,
  check as centralCheck,
  chevronDown as centralChevronDown,
  chevronLeft as centralChevronLeft,
  chevronRight as centralChevronRight,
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
  help as centralHelp,
  history as centralHistory,
  image as centralImage,
  layers as centralLayers,
  layout as centralLayout,
  lock as centralLock,
  plug as centralPlug,
  barsThree as centralBarsThree,
  mail as centralMail,
  mapPin as centralMapPin,
  merge as centralMerge,
  more as centralMore,
  number as centralNumber,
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
  moveFolder as centralMoveFolder,
  roles as centralRoles,
  settings as centralSettings,
  target as centralTarget,
  sort as centralSort,
  layoutGridTwo as centralLayoutGridTwo,
  listMenu as centralListMenu,
  textBlock as centralTextBlock,
  sparkle as centralSparkle,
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

export const ComponentEditIcon = centralIcon(centralComponentEdit);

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
// takes the same size and colour as Payload's and Sanity's.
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

export const BucketIcon = centralIcon(centralBucket);

export const AudioFileIcon = centralIcon(centralAudio);

// Brand marks inherit the label colour to stay legible on both white and dark buttons.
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

export const FileIcon = centralIcon(centralFile);

// A document with text lines: the Instructions panel holds the project's Markdown files.
export const InstructionsIcon = centralIcon(centralFileText);

// A robot: an agent definition, the persona a coding agent runs as (Settings > Agents).
export const AgentIcon = centralIcon(centralRobot);

// A document with a sparkle: a skill is a written playbook an agent picks up when a task calls for it.
export const SkillIcon = centralIcon(centralDocumentSparkle);

// An easing curve: what the editor behind it edits.
export const EaseIcon = centralIcon(centralEase);

export const ComponentIcon = centralIcon(centralCube);

// Three tall columns represent the preview's column guide.
export const GuideIcon = centralIcon(centralGuide);

export const LayoutIcon = centralIcon(centralLayout);

// The class `:root[dir='rtl'] .icon-mirror-rtl` (controls.css) flips: a chevron that means back, next or "opens to this side"
// points the other way in a right-to-left language, where reading runs from right to left. The drawing itself never changes.
function mirroredInRightToLeft(Icon: ReturnType<typeof centralIcon>): ReturnType<typeof centralIcon> {
  return function MirroredIcon(props: IconProps & { readonly title?: string }) {
    const className = props.className === undefined ? 'icon-mirror-rtl' : `icon-mirror-rtl ${props.className}`;
    return <Icon {...props} className={className} />;
  };
}

// A window with its right-hand column marked: the Style and Settings panel. It toggles the inspector, which sits at the inline end: on the left in a right-to-left language.
export const PanelRightIcon = mirroredInRightToLeft(centralIcon(centralPanelRight));

export const TextIcon = centralIcon(centralText);

export const CommentIcon = centralIcon(centralComment);

export const CodeIcon = centralIcon(centralCode);

// A ::before / ::after layer: the two colons that name a pseudo-element.
export const PseudoElementIcon = (props: IconProps) => (
  <I {...props}>
    <path d="M5.5 5.25h.01M5.5 10.75h.01M10.5 5.25h.01M10.5 10.75h.01" strokeWidth={2.4} />
  </I>
);

export const PencilIcon = centralIcon(centralEdit);

export const TagIcon = centralIcon(centralCode);

export const ChevronLeftIcon = mirroredInRightToLeft(centralIcon(centralChevronLeft));

export const ChevronRightIcon = mirroredInRightToLeft(centralIcon(centralChevronRight));

/** A pushpin: what a table pins as its columns. */
export const PinIcon = centralIcon(centralPin);

export const ChevronDownIcon = centralIcon(centralChevronDown);

export const PlusIcon = centralIcon(centralAdd);

// Central's clockwise rotate arrow: reload, refresh, rescan and update.
export const RefreshIcon = centralIcon(centralArrowRotateClockwise);

// Two arrows chasing each other: a field kept in step with another.
export const SyncIcon = centralIcon(centralSync);

export const CloseIcon = centralIcon(centralClose);

export const ComponentPropertiesIcon = centralIcon(centralProperties);

export const VariableTextSizeIcon = centralIcon(centralTextSize);

export const FieldNumberIcon = centralIcon(centralNumber);

// Make a component out of what's selected — the component cube with a plus.
export const ComponentPlusIcon = centralIcon(centralComponentAdd);

export const ExpandVerticalIcon = centralIcon(centralExpandVertical);

export const CollapseVerticalIcon = centralIcon(centralCollapseVertical);

export const RepeatIcon = centralIcon(centralRepeat);

export const PreviewIcon = centralIcon(centralEye);

// A padlock: the Settings panel's Secrets tab, and the secret rows' hidden values.
export const LockIcon = centralIcon(centralLock);
export const PlugIcon = centralIcon(centralPlug);

// A play triangle: the titlebar button runs the site, so it reads as "run" rather than "look".
export const PlayIcon = centralIcon(centralPlay);

export const FolderIcon = centralIcon(centralFolder);

export const FolderDefaultIcon = centralIcon(centralFolder);

export const CollectionIcon = centralIcon(centralCollection);

export const FolderPlusIcon = centralIcon(centralFolderAdd);

export const UploadCloudIcon = centralIcon(centralUpload);

export const BracesIcon = centralIcon(centralBraces);

export const ResetIcon = centralIcon(centralUndo);

export const RedoIcon = centralIcon(centralRedo);

export const DragIcon = centralIcon(centralDrag);

// An eye with a slash distinguishes hidden nodes in the Navigator.
export const HideIcon = centralIcon(centralEyeOff);

// The asterisk a required prop is marked with: a Visibility of Required.
export const RequiredIcon = centralIcon(centralAsterisk);

// The slash crosses the cursor with gaps so both shapes read at Navigator size.
export const PointerEventsNoneIcon = (props: IconProps) => (
  <I {...props} size={centralIconSize(props.size ?? 16)} strokeWidth={1}>
    <path d="M8.6 5.3 3 3l2.3 5.6m5.5-2.4 2.7 1.1-4.8 1.4-1.4 4.8-1.1-2.7M2.5 13.5l11-11" />
  </I>
);

export const CheckIcon = centralIcon(centralCheck);
/** The microphone of the composer's dictation button, also the Dictation tab's mark in Settings. */
export const MicrophoneIcon = centralIcon(centralMicrophone);

// The "goes here" elbow: one side of a condition, in the navigator.
export const CornerIcon = centralIcon(centralCorner);

export const BranchIcon = centralIcon(centralBranch);

// The reverse of BranchIcon: a side branch curving back into the trunk. The
// arrowhead is what tells the two apart at 12px — without it a merge and a
// branch are the same three dots and a curve.
// A clock turned back — the panel is about what the project looked like
// before, and a plain clock would read as "scheduled".
export const HistoryIcon = centralIcon(centralHistory);

export const MergeIcon = centralIcon(centralMerge);

export const ExternalIcon = centralIcon(centralExternal);

export const MaximizeIcon = centralIcon(centralExpand);

export const MinimizeIcon = centralIcon(centralCollapse);

export const DesktopIcon = centralIcon(centralStudioDisplay);

// Central's macbook-air: the Laptop device in the preview bar and in Settings > Breakpoints.
export const LaptopIcon = centralIcon(centralMacbookAir);

// Central's studio-display (xdr, imac): the breakpoint just wider than Desktop.
export const StudioDisplayXdrIcon = centralIcon(centralStudioDisplayXdr);

// Central's smartwatch-1: a breakpoint narrower than the Phone.
export const SmartwatchIcon = centralIcon(centralSmartwatch);

// Central's television: each breakpoint wider than the first one past Desktop (Settings > Breakpoints, the preview bar).
export const TelevisionIcon = centralIcon(centralTelevision);

export const TabletIcon = centralIcon(centralTablet);

export const PhoneIcon = centralIcon(centralPhone);

export const AssetManagerIcon = centralIcon(centralImage, 20);

// Webflow's CMS icon, drawn on a 16px grid — scaled up for the rail.
export const CmsIcon = centralIcon(centralDatabase, 20);

// The Apps rail icon. Central has no grid-with-plus glyph, so the collection stack stands in until it does.
// A storefront: apps are installed from the marketplace, and the grid it replaced read as a table.
export const AppsIcon = centralIcon(centralMarketplace, 20);

// The Stacki mark from the wordmark (welcome/StackiLogo.tsx), in `currentColor`
// so it takes the colour of the row it sits in.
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

export const PagePanelIcon = centralIcon(centralFile, 20);

// Indented menu rows: the Navigator's tree, apart from Git's branch and merge symbols.
export const NavigatorIcon = centralIcon(centralBarsThree, 20);

export const ComponentFillIcon = centralIcon(centralCube, 20);

export const LayersIcon = centralIcon(centralLayers);

export const CanvasIcon = centralIcon(centralCanvas);

// A laptop with a phone: the canvas that shows every breakpoint at once.
export const AllBreakpointsIcon = centralIcon(centralDevices);

// Three dots: the row's own menu, shown on hover.
export const MoreIcon = centralIcon(centralMore);

export const CopyIcon = centralIcon(centralCopy);

// Compressing an asset, in its tile's menu and the selection toolbar: Central's `minimize-45, arrow, shrink` (set 9303:25133).
export const CompressIcon = centralIcon(centralCollapse);

// --- CMS field types -------------------------------------------------------

export const ParagraphIcon = centralIcon(centralParagraph);

export const SwitchIcon = centralIcon(centralToggle);

export const CalendarIcon = centralIcon(centralCalendar);

// A time of day: the picker's time tab.
export const ClockIcon = centralIcon(centralClock);

// A place on a map: a CMS location field.
export const MapPinIcon = centralIcon(centralMapPin);

// An attached file: a CMS file field.
export const PaperclipIcon = centralIcon(centralPaperclip);

export const MailIcon = centralIcon(centralMail);

export const PhoneCallIcon = centralIcon(centralPhoneCall);

export const DropletIcon = centralIcon(centralDroplet);

export const HelpCircleIcon = centralIcon(centralHelp);

// A warning: a triangle with an exclamation mark, the triangle at 40% so the mark reads first.
export const WarningTriangleIcon = centralIcon(centralWarning);

export const GearIcon = centralIcon(centralSettings);
// A crosshair: "Show instances" finds where a component sits. Two people: the Roles submenu, as on the Roles tab.
// A folder with an arrow leaving it: "Move to folder…" (Figma move-folder).
export const MoveFolderIcon = centralIcon(centralMoveFolder);
export const TargetIcon = centralIcon(centralTarget);
export const UsersIcon = centralIcon(centralRoles);

export const TrashIcon = centralIcon(centralTrashCanSimple);

export const FolderOpenIcon = centralIcon(centralFolderOpen);

export const SparkleIcon = centralIcon(centralSparkle);

export const UploadIcon = centralIcon(centralUpload);

export const SearchIcon = centralIcon(centralSearch);

// A list's filters: a funnel, as a builder's collection list settings draw them.
export const FilterIcon = centralIcon(centralFilter);

// A list's sort: an up-and-down arrow beside the lines it orders.
export const SortIcon = centralIcon(centralSort);

// The Assets panel's views: tiles in a grid, rows with a thumbnail and two lines, and compact rows.
export const GridViewIcon = centralIcon(centralLayoutGridTwo);
export const ListViewIcon = centralIcon(centralTextBlock);
export const CompactListViewIcon = centralIcon(centralListMenu);
/** Central's table: a CMS collection shown as a table of its items. */
export const TableViewIcon = centralIcon(centralTable);

// Disconnecting a setting from a property: a chain link broken in two.
// A link broken in two: what disconnecting a value from what it was bound to does.
export const UnlinkIcon = centralIcon(centralUnlink);

export const TerminalIcon = centralIcon(centralTerminal);

// The direction arrows that the Style panel's flex direction bar (DirectionControl.tsx) and the component canvas's
// Layout choices (ComponentCanvasPanel.tsx) both draw. They live here because the two features may not import each other.
export const ArrowDownIcon = centralIcon(centralArrowDown);
export const ArrowRightIcon = centralIcon(centralArrowRight);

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
export const ReplaceIcon = centralIcon(centralArrowLeftRight);

const AstroImageIcon = centralIcon(centralImage);
const AstroPictureIcon = centralIcon(centralLayers);

// Astro's accent distinguishes optimized images from plain HTML images in the
// palette, props and navigator. `tint: 'inherit'` keeps currentColor for a
// surface that colours its own icons (the canvas tag, whose text and outline
// are one colour; an orange glyph there read as an error).
export function astroAssetIcon(name: unknown, size = 16, className?: string, tint: 'astro' | 'inherit' = 'astro') {
  const Icon = name === 'Picture' ? AstroPictureIcon : AstroImageIcon;
  return <Icon size={size} className={className} style={tint === 'astro' ? { color: ASTRO_ASSET_ACCENT } : undefined} />;
}

// Boolean prop — a switch, matching the True/False control the field renders.
export const FieldSwitchIcon = centralIcon(centralToggle);

// Variables — the panel that reads a project's CSS custom properties.
export const VariableIcon = centralIcon(centralVariables, 20);
/** The paint brush the Style selectors rail draws (central `styles`): a CSS class. */
export const PaintBrushIcon = centralIcon(centralStyles, 20);
