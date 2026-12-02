// Element icons shared by the Navigator, canvas labels and insert palette, and (at the end) the file-type icons the
// Files panel and the Git panel's list of changes share.
import { centralIcon, centralIconSize } from './central/CentralIcon';
import {
  braces as centralBraces,
  bulletList as centralBulletList,
  code as centralCode,
  headingOne as centralH1,
  headingTwo as centralH2,
  headingThree as centralH3,
  home as centralHome,
  homeRoundDoor as centralHomeRoundDoor,
  image as centralImage,
  fileText as centralFileText,
  input as centralInput,
  info as centralInfo,
  link as centralLink,
  lock as centralLock,
  search as centralSearch,
  select as centralSelect,
  slot as centralSlot,
  square as centralSquare,
  video as centralVideo,
  audio as centralAudio,
  block as centralBlock,
  bold as centralBold,
  book as centralBook,
  bookmark as centralBookmark,
  chainLink as centralChainLink,
  caption as centralCaption,
  check as centralCheck,
  chevronDown as centralChevronDown,
  circle as centralCircle,
  clock as centralClock,
  collection as centralCollection,
  cube as centralCube,
  columns as centralColumns,
  comment as centralComment,
  divider as centralDivider,
  document as centralDocument,
  file as centralFile,
  form as centralForm,
  globe as centralGlobe,
  heading as centralHeading,
  highlight as centralHighlight,
  indentRight as centralIndentRight,
  italic as centralItalic,
  keyboard as centralKeyboard,
  layers as centralLayers,
  layout as centralLayout,
  linebreak as centralLinebreak,
  listMenu as centralListMenu,
  mapPin as centralMapPin,
  number as centralNumber,
  numberList as centralNumberList,
  panelRight as centralPanelRight,
  pieChartOne as centralPieChartOne,
  pointerHand as centralPointerHand,
  quote as centralQuote,
  rewrite as centralRewrite,
  sectionRows as centralSectionRows,
  spinner as centralSpinner,
  strike as centralStrike,
  styles as centralStyles,
  subscript as centralSubscript,
  superscript as centralSuperscript,
  terminal as centralTerminal,
  text as centralText,
  textBlock as centralTextBlock,
  textSize as centralTextSize,
  underline as centralUnderline,
  variables as centralVariables,
  vector as centralVector,
  brandBun as centralBun,
  brandGit as centralGit,
  brandJavascript as centralJavascript,
  brandJson as centralJson,
  brandNetlify as centralNetlify,
  brandNpm as centralNpm,
  brandPhp as centralPhp,
  brandPython as centralPython,
  brandReact as centralReact,
  brandSvelte as centralSvelte,
  brandTypescript as centralTypescript,
  brandVercel as centralVercel,
  brandVue as centralVue,
  filePdf as centralFilePdf,
  fileZip as centralFileZip,
  fontStyle as centralFontStyle,
  law as centralLaw,
  markdown as centralMarkdown,
  table as centralTable,
  vectorLogo as centralVectorLogo,
} from './central/centralGeometry';

import type { ReactElement } from 'react';
import { assert } from '../../shared/core/assert';
import type { HTML_TAGS } from '../editor/elementSchemas';
import { type IconProps, I } from './IconBase';
import { mediaKindOf, type ExplorerEntryKind } from '../../shared/ipc/fileExplorer';
// Icons.tsx re-exports this module's icons, so the two import each other: what comes from it is only ever read while
// drawing, never while this module loads (test/renderer/app/builtRendererBoots.test.js starts the built app).
import { AstroIcon, ExternalIcon, FolderIcon, FolderOpenIcon, UnlinkIcon } from './Icons';
import { elementHeading4IconPath1, elementHeading5IconPath1, elementHeading6IconPath1 } from './iconPaths';

// Astro components keep their cube so they stand apart from HTML elements.
export const ElementComponentIcon = /* @__PURE__ */ centralIcon(centralCube);

export const ElementSlotIcon = /* @__PURE__ */ centralIcon(centralSlot);

export const CustomElementIcon = /* @__PURE__ */ centralIcon(centralCode);

export const ElementDivIcon = /* @__PURE__ */ centralIcon(centralSquare);

export const ElementImageIcon = /* @__PURE__ */ centralIcon(centralImage);

export const ElementSectionIcon = /* @__PURE__ */ centralIcon(centralSectionRows);

export const ElementListDefaultIcon = /* @__PURE__ */ centralIcon(centralBulletList);

export const ElementListItemIcon = /* @__PURE__ */ centralIcon(centralBulletList);

export const ElementLinkIcon = /* @__PURE__ */ centralIcon(centralLink);

// A different chain from <a>'s link, so the head's <link> reads apart from anchors.
const ElementStylesheetLinkIcon = /* @__PURE__ */ centralIcon(centralChainLink);
const InfoIcon = /* @__PURE__ */ centralIcon(centralInfo);
const SearchIcon = /* @__PURE__ */ centralIcon(centralSearch);

export const ElementHeading1Icon = /* @__PURE__ */ centralIcon(centralH1);

export const ElementHeading2Icon = /* @__PURE__ */ centralIcon(centralH2);

export const ElementHeading3Icon = /* @__PURE__ */ centralIcon(centralH3);

export const ElementHeading4Icon = (props: IconProps) => (
  <I {...props} filled>
    <path d="M3 4V12H4V9H7V12H8V4H7V8H4V4H3Z" />
    <path d={elementHeading4IconPath1} />
  </I>
);

export const ElementHeading5Icon = (props: IconProps) => (
  <I {...props} filled>
    <path d="M3 4V12H4V9H7V12H8V4H7V8H4V4H3Z" />
    <path d={elementHeading5IconPath1} />
  </I>
);

export const ElementHeading6Icon = (props: IconProps) => (
  <I {...props} filled>
    <path d="M3 12V4H4V8H7V4H8V12H7V9H4V12H3Z" />
    <path fillRule="evenodd" clipRule="evenodd" d={elementHeading6IconPath1} />
  </I>
);

export const ElementVideoIcon = /* @__PURE__ */ centralIcon(centralVideo);

export const ElementFormBlockIcon = /* @__PURE__ */ centralIcon(centralForm);

export const ElementInputIcon = /* @__PURE__ */ centralIcon(centralInput);

export const ElementSelectIcon = /* @__PURE__ */ centralIcon(centralSelect);

// The pointing hand says "press me"; the plain pill outline looked like a toggle or a generic shape.
export const ElementButtonIcon = /* @__PURE__ */ centralIcon(centralPointerHand);

export const HomeIcon = /* @__PURE__ */ centralIcon(centralHome);

// Text with edit arrows: a textarea is a field people rewrite text in, apart from static text blocks.
const RewriteIcon = /* @__PURE__ */ centralIcon(centralRewrite);

// A home with a round door: <nav> holds the site's way around.
const NavIcon = /* @__PURE__ */ centralIcon(centralHomeRoundDoor);

const AsideIcon = /* @__PURE__ */ centralIcon(centralPanelRight);
const AudioIcon = /* @__PURE__ */ centralIcon(centralAudio);
const ArticleIcon = /* @__PURE__ */ centralIcon(centralDocument);
const BoldIcon = /* @__PURE__ */ centralIcon(centralBold);
const BookIcon = /* @__PURE__ */ centralIcon(centralBook);
const CaptionIcon = /* @__PURE__ */ centralIcon(centralCaption);
const CellIcon = /* @__PURE__ */ centralIcon(centralSquare);
const CheckIcon = /* @__PURE__ */ centralIcon(centralCheck);
const CircleIcon = /* @__PURE__ */ centralIcon(centralCircle);
const CodeDisabledIcon = /* @__PURE__ */ centralIcon(centralBlock);
const ColumnsIcon = /* @__PURE__ */ centralIcon(centralColumns);
const DataIcon = /* @__PURE__ */ centralIcon(centralNumber);
const DetailsIcon = /* @__PURE__ */ centralIcon(centralChevronDown);
const DialogIcon = /* @__PURE__ */ centralIcon(centralComment);
const DividerIcon = /* @__PURE__ */ centralIcon(centralDivider);
const FileIcon = /* @__PURE__ */ centralIcon(centralFile);
const FooterIcon = (props: IconProps) => (
  <I {...props} size={centralIconSize(props.size ?? 16)} strokeWidth={0.9}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.2" />
    <path d="M2.5 10.5h11" />
  </I>
);
const GlobeIcon = /* @__PURE__ */ centralIcon(centralGlobe);
const HeaderIcon = (props: IconProps) => (
  <I {...props} size={centralIconSize(props.size ?? 16)} strokeWidth={0.9}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.2" />
    <path d="M2.5 5.5h11" />
  </I>
);
const HeadingGroupIcon = /* @__PURE__ */ centralIcon(centralHeading);
const HighlightIcon = /* @__PURE__ */ centralIcon(centralHighlight);
const ItalicIcon = /* @__PURE__ */ centralIcon(centralItalic);
const KeyboardIcon = /* @__PURE__ */ centralIcon(centralKeyboard);
const LabelIcon = /* @__PURE__ */ centralIcon(centralBookmark);
const LayersIcon = /* @__PURE__ */ centralIcon(centralLayers);
const LineBreakIcon = /* @__PURE__ */ centralIcon(centralLinebreak);
const LocationIcon = /* @__PURE__ */ centralIcon(centralMapPin);
const MenuIcon = /* @__PURE__ */ centralIcon(centralListMenu);
// A filled share of a circle: a meter shows where a value sits in its range. Not the gauge, which is the Audits
// panel's icon in the rail, so the tile does not read as that panel.
const MeterIcon = /* @__PURE__ */ centralIcon(centralPieChartOne);
const NumberedListIcon = /* @__PURE__ */ centralIcon(centralNumberList);
const OutputIcon = /* @__PURE__ */ centralIcon(centralTerminal);
const PictureIcon = /* @__PURE__ */ centralIcon(centralLayers);
// The loader: a progress bar tells how far a task has run.
const ProgressIcon = /* @__PURE__ */ centralIcon(centralSpinner);
const QuoteIcon = /* @__PURE__ */ centralIcon(centralQuote);
const RowIcon = /* @__PURE__ */ centralIcon(centralSectionRows);
const StrikeIcon = /* @__PURE__ */ centralIcon(centralStrike);
const StyleIcon = /* @__PURE__ */ centralIcon(centralStyles);
const SubscriptIcon = /* @__PURE__ */ centralIcon(centralSubscript);
const SuperscriptIcon = /* @__PURE__ */ centralIcon(centralSuperscript);
const TableIcon = /* @__PURE__ */ centralIcon(centralCollection);
const TemplateIcon = /* @__PURE__ */ centralIcon(centralSlot);
const TerminalIcon = /* @__PURE__ */ centralIcon(centralTerminal);
const TextBlockIcon = /* @__PURE__ */ centralIcon(centralTextBlock);
const TextDirectionIcon = /* @__PURE__ */ centralIcon(centralIndentRight);
const TextIcon = /* @__PURE__ */ centralIcon(centralText);
const TextSizeIcon = /* @__PURE__ */ centralIcon(centralTextSize);
const TimeIcon = /* @__PURE__ */ centralIcon(centralClock);
const UnderlineIcon = /* @__PURE__ */ centralIcon(centralUnderline);
const VariableIcon = /* @__PURE__ */ centralIcon(centralVariables);
const VectorIcon = /* @__PURE__ */ centralIcon(centralVector);
const WindowIcon = /* @__PURE__ */ centralIcon(centralLayout);

type ElementIcon = (props: IconProps) => ReactElement;

// Each insertable tag has an icon, including when new tags are added to the palette.
const HTML_ICONS: Readonly<Record<string, ElementIcon>> = {
  a: ElementLinkIcon,
  abbr: TextIcon,
  address: LocationIcon,
  article: ArticleIcon,
  aside: AsideIcon,
  audio: AudioIcon,
  b: BoldIcon,
  bdi: TextIcon,
  bdo: TextDirectionIcon,
  blockquote: QuoteIcon,
  br: LineBreakIcon,
  button: ElementButtonIcon,
  canvas: VectorIcon,
  caption: CaptionIcon,
  cite: QuoteIcon,
  code: CustomElementIcon,
  col: ColumnsIcon,
  colgroup: ColumnsIcon,
  data: DataIcon,
  datalist: ElementListDefaultIcon,
  dd: TextBlockIcon,
  del: StrikeIcon,
  details: DetailsIcon,
  dfn: BookIcon,
  dialog: DialogIcon,
  div: ElementDivIcon,
  dl: ElementListDefaultIcon,
  dt: TextIcon,
  em: ItalicIcon,
  embed: WindowIcon,
  fieldset: ElementFormBlockIcon,
  figcaption: CaptionIcon,
  figure: ElementImageIcon,
  footer: FooterIcon,
  form: ElementFormBlockIcon,
  h1: ElementHeading1Icon,
  h2: ElementHeading2Icon,
  h3: ElementHeading3Icon,
  h4: ElementHeading4Icon,
  h5: ElementHeading5Icon,
  h6: ElementHeading6Icon,
  header: HeaderIcon,
  hgroup: HeadingGroupIcon,
  hr: DividerIcon,
  i: ItalicIcon,
  iframe: WindowIcon,
  img: ElementImageIcon,
  input: ElementInputIcon,
  ins: UnderlineIcon,
  kbd: KeyboardIcon,
  label: LabelIcon,
  legend: LabelIcon,
  li: ElementListItemIcon,
  main: WindowIcon,
  mark: HighlightIcon,
  menu: MenuIcon,
  meter: MeterIcon,
  nav: NavIcon,
  noscript: CodeDisabledIcon,
  object: WindowIcon,
  ol: NumberedListIcon,
  optgroup: ElementListDefaultIcon,
  option: CheckIcon,
  output: OutputIcon,
  p: TextIcon,
  picture: PictureIcon,
  pre: TextBlockIcon,
  progress: ProgressIcon,
  q: QuoteIcon,
  ruby: TextSizeIcon,
  s: StrikeIcon,
  samp: TerminalIcon,
  section: ElementSectionIcon,
  select: ElementSelectIcon,
  small: TextSizeIcon,
  source: FileIcon,
  span: TextIcon,
  strong: BoldIcon,
  sub: SubscriptIcon,
  summary: DetailsIcon,
  sup: SuperscriptIcon,
  table: TableIcon,
  tbody: TableIcon,
  td: CellIcon,
  template: TemplateIcon,
  textarea: RewriteIcon,
  tfoot: FooterIcon,
  th: BoldIcon,
  thead: HeaderIcon,
  time: TimeIcon,
  tr: RowIcon,
  track: CaptionIcon,
  u: UnderlineIcon,
  ul: ElementListDefaultIcon,
  var: VariableIcon,
  video: ElementVideoIcon,
  wbr: LineBreakIcon,
  area: CellIcon,
  base: ElementLinkIcon,
  body: WindowIcon,
  head: HeaderIcon,
  html: GlobeIcon,
  meta: InfoIcon,
  script: CustomElementIcon,
  style: StyleIcon,
  title: TextIcon,
  link: ElementStylesheetLinkIcon,
  map: LocationIcon,
  rp: TextSizeIcon,
  rt: TextSizeIcon,
  search: SearchIcon,
} satisfies Readonly<Record<(typeof HTML_TAGS)[number], ElementIcon>>;

// Existing pages also contain document-level and inline SVG elements.
const EXTRA_ICONS: Readonly<Record<string, ElementIcon>> = {
  content: ArticleIcon,
  fragment: CodeDisabledIcon,
  circle: CircleIcon,
  defs: TemplateIcon,
  ellipse: CircleIcon,
  g: LayersIcon,
  line: DividerIcon,
  math: DataIcon,
  param: ElementInputIcon,
  path: VectorIcon,
  polygon: VectorIcon,
  polyline: VectorIcon,
  rect: ElementDivIcon,
  slot: ElementSlotIcon,
  svg: VectorIcon,
  symbol: TemplateIcon,
  text: TextIcon,
  tspan: TextIcon,
  use: ElementLinkIcon,
};

// A lookup over the two tables, not a Map built when the module loads: building one is a call a bundler must keep,
// and with it every icon in both tables, in bundles that draw none of them (the app UI kit, docs/engineering-plan.md).
function tagIcon(tag: string): ElementIcon | undefined {
  if (Object.hasOwn(HTML_ICONS, tag)) {
    return HTML_ICONS[tag];
  }
  if (Object.hasOwn(EXTRA_ICONS, tag)) {
    return EXTRA_ICONS[tag];
  }
  return undefined;
}
const TAG_NAME_LENGTH_MAX = 32;

/** Whether `tag` has an icon of its own rather than the generic custom-element one (the Add elements catalog's test asks). */
export function hasElementIcon(tag: string): boolean {
  return tagIcon(tag.toLowerCase()) !== undefined;
}

export function elementIcon(tag: unknown, size = 12, className?: string) {
  const name = typeof tag === 'string' ? tag.slice(0, TAG_NAME_LENGTH_MAX + 1).toLowerCase() : '';
  const Icon = tagIcon(name) ?? CustomElementIcon;
  return <Icon size={size} className={className} />;
}

// ---------------------------------------------------------------------------
// File-type icons
// ---------------------------------------------------------------------------
//
// The one table of what a listed file looks like, by its name: the Files tree and its search, the open file's header,
// the Git panel's changes and conflicts, `@` rows and chips, and the file lists in pickers and assets all read it, so
// a file looks the same everywhere. Every drawing is from the Central icon system (src/ui/central/centralGeometry.tsx,
// docs/central-icons.md), language and tool marks included, with one exception the owner asked for: an .astro file
// wears Astro's own mark, the app's `AstroIcon` (the supplied brand paths in src/ui/iconPaths.ts). Nothing new is
// drawn. A type Central has no mark for (CSS, Sass, Less, HTML, YAML, TOML, XML) keeps the plain code icon with no
// colour of its own, so it never passes for a mark it is not.

const FILE_GLYPHS = {
  bun: /* @__PURE__ */ centralIcon(centralBun),
  git: /* @__PURE__ */ centralIcon(centralGit),
  javascript: /* @__PURE__ */ centralIcon(centralJavascript),
  json: /* @__PURE__ */ centralIcon(centralJson),
  netlify: /* @__PURE__ */ centralIcon(centralNetlify),
  npm: /* @__PURE__ */ centralIcon(centralNpm),
  php: /* @__PURE__ */ centralIcon(centralPhp),
  python: /* @__PURE__ */ centralIcon(centralPython),
  react: /* @__PURE__ */ centralIcon(centralReact),
  svelte: /* @__PURE__ */ centralIcon(centralSvelte),
  typescript: /* @__PURE__ */ centralIcon(centralTypescript),
  vercel: /* @__PURE__ */ centralIcon(centralVercel),
  vue: /* @__PURE__ */ centralIcon(centralVue),
  archive: /* @__PURE__ */ centralIcon(centralFileZip),
  audio: /* @__PURE__ */ centralIcon(centralAudio),
  braces: /* @__PURE__ */ centralIcon(centralBraces),
  code: /* @__PURE__ */ centralIcon(centralCode),
  file: /* @__PURE__ */ centralIcon(centralFile),
  font: /* @__PURE__ */ centralIcon(centralFontStyle),
  image: /* @__PURE__ */ centralIcon(centralImage),
  info: /* @__PURE__ */ centralIcon(centralInfo),
  license: /* @__PURE__ */ centralIcon(centralLaw),
  lock: /* @__PURE__ */ centralIcon(centralLock),
  markdown: /* @__PURE__ */ centralIcon(centralMarkdown),
  pdf: /* @__PURE__ */ centralIcon(centralFilePdf),
  table: /* @__PURE__ */ centralIcon(centralTable),
  terminal: /* @__PURE__ */ centralIcon(centralTerminal),
  text: /* @__PURE__ */ centralIcon(centralFileText),
  vector: /* @__PURE__ */ centralIcon(centralVectorLogo),
  video: /* @__PURE__ */ centralIcon(centralVideo),
} as const;

export type FileGlyph = keyof typeof FILE_GLYPHS | 'astro';
/** The colour a type wears, a theme token each (styles.css, `data-file-hue`). */
export type FileHue = 'astro' | 'blue' | 'cyan' | 'green' | 'grey' | 'orange' | 'purple' | 'red' | 'yellow';

export interface FileLook {
  readonly glyph: FileGlyph;
  /** Absent: the icon takes the colour of the row it is in. */
  readonly hue: FileHue | undefined;
}

type FileRule = readonly [RegExp, FileGlyph, FileHue?];

// The first rule that matches wins, so whole names come before the extensions they end in.
const NAMED_RULES: readonly FileRule[] = [
  // Files that by convention hold secrets: drawn with a lock, so a person sees what they are opening.
  [/^\.env(\..+)?$|\.(pem|key)$/, 'lock', 'yellow'],
  [/^astro\.config\.[cm]?[jt]s$/, 'astro', 'astro'],
  [/^tsconfig(\..+)?\.json$/, 'typescript', 'blue'],
  [/^jsconfig(\..+)?\.json$/, 'javascript', 'yellow'],
  [/^(package(-lock)?\.json|npm-shrinkwrap\.json|\.npmrc|\.npmignore)$/, 'npm', 'red'],
  [/^(bun\.lockb?|bunfig\.toml)$/, 'bun'],
  [/^\.git(ignore|attributes|modules|keep|config)$/, 'git', 'orange'],
  [/^vercel\.json$/, 'vercel'],
  [/^netlify\.toml$/, 'netlify', 'cyan'],
  [/^readme(\.(md|mdx|markdown|txt))?$/, 'info', 'blue'],
  [/^(licen[cs]e|copying)(\.(md|markdown|txt))?$/, 'license', 'yellow'],
];

const EXTENSION_RULES: readonly FileRule[] = [
  [/\.astro$/, 'astro', 'astro'],
  [/\.[cm]?ts$/, 'typescript', 'blue'],
  [/\.[jt]sx$/, 'react', 'cyan'],
  [/\.[cm]?js$/, 'javascript', 'yellow'],
  [/\.(json|jsonc|json5)$/, 'json', 'yellow'],
  [/\.(md|markdown)$/, 'markdown', 'blue'],
  [/\.mdx$/, 'markdown', 'yellow'],
  [/\.vue$/, 'vue', 'green'],
  [/\.svelte$/, 'svelte', 'orange'],
  [/\.py$/, 'python', 'blue'],
  [/\.php$/, 'php', 'purple'],
  [/\.(sh|zsh|bash|fish)$/, 'terminal', 'green'],
  [/\.svg$/, 'vector', 'orange'],
  [/\.(woff2?|ttf|otf|eot)$/, 'font', 'red'],
  [/\.pdf$/, 'pdf', 'red'],
  [/\.(zip|tar|gz|tgz|bz2|xz|rar|7z)$/, 'archive', 'grey'],
  [/\.(csv|tsv)$/, 'table', 'green'],
];

// Asked after pictures, video and audio: the types that keep a plain icon.
const PLAIN_RULES: readonly FileRule[] = [
  [/\.lock$/, 'braces'],
  [/\.(css|scss|sass|less|html?|toml|ya?ml|xml)$/, 'code'],
  [/\.(txt|log)$/, 'text'],
];

const MEDIA_LOOKS = {
  image: { glyph: 'image', hue: 'purple' },
  video: { glyph: 'video', hue: 'orange' },
  audio: { glyph: 'audio', hue: 'purple' },
} as const satisfies Record<string, FileLook>;

/** Longer names are read from their end, where the extension is. */
const FILE_NAME_LENGTH_MAX = 255;

/** What a file looks like, by its name or its path (only the last segment counts). */
export function fileLookOf(path: string): FileLook {
  const name = path
    .slice(path.lastIndexOf('/') + 1)
    .slice(-FILE_NAME_LENGTH_MAX)
    .toLowerCase();
  const named = matchingRule(NAMED_RULES, name) ?? matchingRule(EXTENSION_RULES, name);
  if (named !== undefined) {
    return named;
  }
  const media = mediaKindOf(name);
  if (media !== undefined) {
    return MEDIA_LOOKS[media];
  }
  return matchingRule(PLAIN_RULES, name) ?? { glyph: 'file', hue: undefined };
}

function matchingRule(rules: readonly FileRule[], name: string): FileLook | undefined {
  const rule = rules.find(([pattern]) => pattern.test(name));
  return rule === undefined ? undefined : { glyph: rule[1], hue: rule[2] };
}

/** Astro's mark runs to the edges of its drawing, so it is drawn at this share of the box to look the others' size. */
const ASTRO_BOX_SHARE = 0.75;

/** A file's icon in a square box of the Central size at or above `size`, in its type's colour. */
export function FileTypeIcon(props: { readonly name: string; readonly size?: number; readonly className?: string | undefined }) {
  const box = centralIconSize(props.size ?? 14);
  const look = fileLookOf(props.name);
  assert(look.glyph === 'astro' || look.glyph in FILE_GLYPHS, 'FileTypeIcon: every look has a drawing');
  return (
    <span
      className={props.className === undefined ? 'file-type-icon' : `file-type-icon ${props.className}`}
      style={{ width: box, height: box }}
      data-file-type={look.glyph}
      data-file-hue={look.hue}
    >
      <FileGlyphDrawing glyph={look.glyph} box={box} />
    </span>
  );
}

/**
 * A content collection's mark: Astro's logo in the colour an `.astro` file wears, so a collection reads the same in the CMS
 * list, its header, the connect dialog and the data pickers. It reuses the file-type drawing; nothing new is drawn.
 */
export function ContentCollectionIcon(props: { readonly size?: number; readonly className?: string | undefined }) {
  return <FileTypeIcon name="content-collection.astro" size={props.size ?? 14} className={props.className} />;
}

function FileGlyphDrawing({ glyph, box }: { readonly glyph: FileGlyph; readonly box: number }) {
  if (glyph === 'astro') {
    return <AstroIcon size={Math.round(box * ASTRO_BOX_SHARE)} />;
  }
  const Icon = FILE_GLYPHS[glyph];
  return <Icon size={box} />;
}

export function FileEntryIcon(props: { readonly name: string; readonly kind: ExplorerEntryKind; readonly open: boolean | undefined }) {
  switch (props.kind) {
    case 'directory':
    case 'link-directory':
      return props.open === true ? <FolderOpenIcon size={14} /> : <FolderIcon size={14} />;
    case 'link-outside':
      return <ExternalIcon size={14} />;
    case 'link-broken':
      return <UnlinkIcon size={14} />;
    case 'file':
    case 'link-file':
    case 'other':
      return <FileTypeIcon name={props.name} />;
    default: {
      const exhaustive: never = props.kind;
      return exhaustive;
    }
  }
}
