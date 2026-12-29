# Tested versions

`shared/properties/packages/testedMajors.ts` lists the major versions Stacki has been tested with, for packages whose
major versions change how a site is set up, built or published: today `@astrojs/cloudflare`, and Cloudflare's own
tools `wrangler` and `cf`.

| Where the list is used | What it does |
|---|---|
| A new setup (Site settings, Page settings, Add Worker) | Installs the newest release of the newest listed major that takes the site's Astro. Never a bare `latest`. A site with a Wrangler file gets the newest `@astrojs/cloudflare` that reads one (14). Without npm, or when no listed version fits, nothing is installed and the message says why. |
| Settings > Packages | Moving a package to a newer major than the list has is allowed, and the review says first that Stacki has not been tested with it. |
| A site already on a newer major | Opens and is handled as the newest listed major. When something fails, the message names the version as a likely cause. |
| `npm run release:preflight` | Warns, never fails, when npm has a newer major (`scripts/release/testedMajors.mts`). |

Minor and patch releases need no change: new setups take them as they come out.

## Adding a major

1. Read the package's changelog and the official docs for what changed: its peer range (which Astro), its config file,
   what the build writes and what deploys it.
2. Build a real site on it, static and server-rendered, with npm, pnpm and Bun. Try the preview, Design Mode, the
   package test build, and a publish against a local stand-in for the host.
3. Where behaviour differs, choose it from the version installed in the site (`installedPackageVersion`,
   `electron/lib/installFolders.ts`), and keep the older majors working.
4. Add the major to the list, oldest first, and a case to the suites that build real sites.
5. For a tool Stacki installs for itself (`WRANGLER_PIN`, `CF_PIN` in `electron/project/publishToolInstall.ts`), move the
   pinned version and its integrity too.

A package joins the list by adding a line to `TESTED_MAJORS`. Do that only together with the behaviour the versions need.
