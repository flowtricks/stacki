// The page's block map: each section's `_type` names the component that draws it.
// The repository's own type check reads this file without Astro, so the
// components' types come from astroModules.d.ts beside it.
import Hero from './Hero.astro';
import Section from './Section.astro';
import Cta from './Cta.astro';

export const blocks = {
  hero: Hero,
  section: Section,
  cta: Cta,
} as const;
