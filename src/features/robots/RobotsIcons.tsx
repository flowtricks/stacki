// The robots.txt editor's Central icons (docs/central-icons.md), and the tile a crawler row starts with.
import type { ReactNode } from 'react';
import { BrandLogo } from '../../ui/brandLogos/BrandLogo';
import { centralIcon } from '../../ui/central/CentralIcon';
import { brain, globe, robot, search, searchIntelligence } from '../../ui/central/centralGeometry';
import { crawlerLook, type CrawlerFallbackIcon, KIND_ICONS } from './crawlerLogos';

const GlobeIcon = centralIcon(globe, 16);
const SearchIcon = centralIcon(search, 16);
const BrainIcon = centralIcon(brain, 16);
const SearchAiIcon = centralIcon(searchIntelligence, 16);
const RobotIcon = centralIcon(robot, 12);
const SmallGlobeIcon = centralIcon(globe, 12);
const SmallSearchIcon = centralIcon(search, 12);

const KIND_DRAWINGS: Readonly<Record<(typeof KIND_ICONS)[keyof typeof KIND_ICONS], ReactNode>> = {
  globe: <GlobeIcon size={16} />,
  search: <SearchIcon size={16} />,
  brain: <BrainIcon size={16} />,
  searchIntelligence: <SearchAiIcon size={16} />,
};

/** The icon at the head of a group row: Everyone, Search engines, AI training, AI search. */
export function KindIcon({ kind }: { readonly kind: keyof typeof KIND_ICONS }) {
  return (
    <span className="robots-kind-icon" data-robots-kind-icon={KIND_ICONS[kind]} aria-hidden="true">
      {KIND_DRAWINGS[KIND_ICONS[kind]]}
    </span>
  );
}

const FALLBACKS: Readonly<Record<CrawlerFallbackIcon, ReactNode>> = {
  search: <SmallSearchIcon size={12} />,
  robot: <RobotIcon size={12} />,
  globe: <SmallGlobeIcon size={12} />,
};

/** A crawler's brand mark, or its Central fallback in the same tile. */
export function CrawlerLogo({ agent }: { readonly agent: string }) {
  const look = crawlerLook(agent);
  return <BrandLogo look={look.kind === 'mark' ? look : { kind: 'icon', icon: FALLBACKS[look.icon], name: look.icon }} />;
}
