// The major versions Stacki has been tested with, for the packages whose major versions change how a site is set up,
// built or published. This list is the one source of truth, used to:
//
// - choose what a new setup installs: the newest release of the newest listed major that takes the site's Astro, never
//   a bare `latest`, so a new major cannot break setups the day it is published (testedVersions.ts);
// - warn before a package is moved to a major that is not listed (electron/project/packages/companionEdits.ts);
// - name an unlisted version as a likely cause when something fails;
// - remind whoever releases Stacki that npm has a newer major (scripts/release/testedMajors.mts).
//
// Minor and patch releases need no change here. docs/tested-versions.md says how a major is added. This file imports
// nothing, because the release check reads it with plain Node, which cannot follow the app's extensionless imports.
export const TESTED_MAJORS = {
  '@astrojs/cloudflare': [13, 14, 15],
  // Cloudflare's own tools: Stacki uses Wrangler for adapters up to 14 and `cf` from 15 on.
  wrangler: [4],
  cf: [1],
} as const satisfies Readonly<Record<string, readonly [number, ...(readonly number[])]>>;
