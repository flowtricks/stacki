import { centralIcon } from '../../ui/central/CentralIcon';
import {
  accessibility as centralAccessibility,
  block as centralBlock,
  chart as centralChart,
  contrast as centralContrast,
  gauge as centralGauge,
  globe as centralGlobe,
  headingOne as centralH1,
  image as centralImage,
  input as centralInput,
  link as centralLink,
  number as centralNumber,
  placeholder as centralPlaceholder,
  ruler as centralRuler,
  star as centralStar,
  target as centralTarget,
} from '../../ui/central/centralGeometry';
// One icon per audit rule, so a row reads at a glance: an image for alt text,
// a hash for ids, a half-filled circle for contrast. Existing icons
// (src/ui/Icons.tsx) are reused where one says the same thing.
import type { ComponentType } from 'react';
import type { AuditCheckId } from '../../../shared/page/auditFindings';
import type { LintAuditIcon } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import type { IconProps } from '../../ui/IconBase';
import {
  BracesIcon,
  ClockIcon,
  DropletIcon,
  FileIcon,
  HideIcon,
  LayersIcon,
  PreviewIcon,
  RobotsIcon,
  SitemapIcon,
  TagIcon,
  TextIcon,
  UnlinkIcon,
  VariableIcon,
} from '../../ui/Icons';

type Icon = ComponentType<Pick<IconProps, 'size'>>;

export const ImageIcon: Icon = centralIcon(centralImage);

export const LinkIcon: Icon = centralIcon(centralLink);

export const HashIcon: Icon = centralIcon(centralNumber);

export const HeadingIcon: Icon = centralIcon(centralH1);

export const ContrastIcon: Icon = centralIcon(centralContrast);

export const FormIcon: Icon = centralIcon(centralInput);

export const GlobeIcon: Icon = centralIcon(centralGlobe);

export const AccessibilityIcon: Icon = centralIcon(centralAccessibility);

/** A dashed box: copy or an image that is still a placeholder. */
export const PlaceholderIcon: Icon = centralIcon(centralPlaceholder);

export const StarIcon: Icon = centralIcon(centralStar);

export const ChartIcon: Icon = centralIcon(centralChart);

export const RulerIcon: Icon = centralIcon(centralRuler);

export const GaugeIcon: Icon = centralIcon(centralGauge);

export const BlockIcon: Icon = centralIcon(centralBlock);

/** Go to the element: a crosshair. */
export const CrosshairIcon: Icon = centralIcon(centralTarget);

/** Every rule's icon. Total over AUDIT_CHECK_IDS, so a new rule needs one. */
export const AUDIT_ICONS: Readonly<Record<AuditCheckId, Icon>> = {
  'img-decorative': ImageIcon,
  'link-noopener': LinkIcon,
  'link-broken': UnlinkIcon,
  'h1-count': HeadingIcon,
  'duplicate-id': HashIcon,
  'video-autoplay': PreviewIcon,
  'title-duplicate': TextIcon,
  'description-duplicate': TextIcon,
  'description-short': TextIcon,
  'description-long': TextIcon,
  canonical: TagIcon,
  'social-tags': TagIcon,
  // The same icons as the Robots.txt and Sitemap rows in Settings, where these findings are fixed.
  sitemap: SitemapIcon,
  robots: RobotsIcon,
  'structured-data': BracesIcon,
  'launch-favicon': StarIcon,
  'launch-404': FileIcon,
  'launch-social-image': ImageIcon,
  'launch-analytics': ChartIcon,
  'style-global': LayersIcon,
  'style-layer': LayersIcon,
  'perf-lazy': ImageIcon,
};

/**
 * The icons a lint audit shows, by the name lintAuditIcon chooses (shared/properties/lintAudits/lintAuditIcon.ts). Total over
 * LINT_AUDIT_ICONS, and every one is an icon this panel already draws: a lint audit never brings an icon of its own.
 */
export const LINT_AUDIT_ICON_COMPONENTS: Readonly<Record<LintAuditIcon, Icon>> = {
  droplet: DropletIcon,
  text: TextIcon,
  ruler: RulerIcon,
  variable: VariableIcon,
  layers: LayersIcon,
  tag: TagIcon,
  braces: BracesIcon,
  image: ImageIcon,
  link: LinkIcon,
  globe: GlobeIcon,
  hash: HashIcon,
  heading: HeadingIcon,
  contrast: ContrastIcon,
  form: FormIcon,
  accessibility: AccessibilityIcon,
  placeholder: PlaceholderIcon,
  star: StarIcon,
  chart: ChartIcon,
  gauge: GaugeIcon,
  block: BlockIcon,
  file: FileIcon,
  hide: HideIcon,
  clock: ClockIcon,
  target: CrosshairIcon,
};
