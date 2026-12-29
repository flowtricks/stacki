# Packages

Settings > Packages (⌥H), in Desktop. The approved plan is the packages stage of the fonts, site settings and
packages plan, with the owner's "Project health" addendum (owner approval, 2026-12-01): a designer-friendly view of
the project's packages and health, and one change at a time, safe by default.

## Layout

| Part | Where |
|---|---|
| Contract, parsers, limits, versions, health rows, glossary | `shared/properties/packages/` |
| Reading package.json, lockfiles and node_modules; uses; registry; plan; runs; undo | `electron/project/packages/` (one `PackagesService`) |
| The one safe installer (also the sitemap setup's) | `electron/project/packages/packageInstaller.ts`, `packageCommands.ts` |
| Package manager detection (bounded to the workspace or repository) | `electron/project/packageManager.ts` |
| Screen, Project health, list, Add a package, Review changes | `src/features/packages/`, behind `PackagesHost` (`src/lib/packagesHost.ts`) |
| Desktop host | `electron/handlers/packagesHandlers.ts`, `src/ipc/packagesBridge.ts`, `src/app/shell/DesktopPackages.tsx` |
| Preview restart seam (a no-op until preview auto-restart lands) | `electron/lib/previewRestart.ts` |

## What it reads (offline)

- package.json's `dependencies` and `devDependencies`, as written.
- The lockfile of the manager the project uses: npm's `package-lock.json` (versions 1 to 3), pnpm's
  `pnpm-lock.yaml`, Yarn's `yarn.lock` (classic and 2+) and Bun's `bun.lock`; Bun's binary `bun.lockb` is not
  read, so versions come from node_modules. Read as data, never by running a manager (`lockfiles.ts`).
- node_modules: each direct package's own description, peers, Node.js range and commands.
- Where each is used: astro.config's integrations and adapter (the shared config engine), imports of config
  files, imports in `src/` code and `@import` in styles, and package.json scripts that run a package's command.
  "No direct use found" is said, never "unused"; a search cut short by its bound says so.
- Node.js on this computer (as the preview runs it) and the manager's own version.

Groups, by purpose (docs/packages-panel.md): **Astro and integrations**, **Design and UI**, **Fonts**, **Tools**, **Other**
(last), from the glossary, the integration flag, the name, the section and the uses (`packageSections.ts`). Descriptions:
a translated glossary first, then the README's opening paragraph once the registry was asked, then the package's own
text, labelled.

## Project health

Drawn as "Keep things up to date" and its health popover (docs/packages-screen.md): problems first, then one line each for
Astro, package updates and security, each with its own state and time (`healthChecks.ts`). The rows below are
`projectHealth()`'s, which the detail's problem lines and the summary counts are built from.

One calm line when nothing needs a look: "Everything is up to date" only after an update check, otherwise "Nothing
needs attention" with the offers to check. Rows, in order: security warnings; Node.js missing or too old for the
installed Astro (`engines.node`), with how to update it (Stacki never installs Node.js); Astro missing; the package
manager (not found, conflicting lockfiles, no lockfile, not installed); packages that need a look (peers, Node.js);
a newer Astro ("Your site runs on Astro 7.4. A newer version, 7.5, is available.", Update); other updates counted;
then quiet offers (Stacki only looks at this manager's projects, updates not checked, security off). Worked out by the pure
`projectHealth()` so Studio can show the same rows.

## Online checks

Off until the person allows each one, per project and per computer (kept in the app's data folder, never in the
project; a project file cannot give consent). A one-time notice says who is asked, that they see the network
address, and lists what will be sent. The notice is shown once per person (remembered in the app's local storage,
as the Fonts screen remembers its Fontsource notice; `src/features/packages/registryNotice.ts`); on a later
project the screen allows the host's per-project record quietly, and only when the person acts (Add, Check for
updates, Turn on).

| Check | Asks | Sends |
|---|---|---|
| Updates, search, a package's details | `registry.npmjs.org` (`/<name>/latest`, `/-/v1/search`), `api.npmjs.org` downloads | Package names, or the typed search |
| Deprecated flags for search results | `/<name>/latest` for the results on screen (at most 20, four at a time, within 10 s; `packages:flags`) | Those names |
| First publish date ("Very new") | `/<name>`, the package's full document, for the one package being opened (capped at 4 MiB) | That name |
| Security | npm's advisory service, `POST /-/npm/v1/security/advisories/bulk` | Names and installed versions of public packages only |

Never `npm audit` (it can send the project's name, its tree, platform and tool versions). Private, local, Git and
workspace packages are never sent; a package the lockfile cannot place is "Not checked". Everything goes through
safeFetch (public https only, bounded replies, fixed headers saying only that it is Stacki). A redirect is never
followed: any 3xx from either host is an error, so a name only ever reaches `registry.npmjs.org` and `api.npmjs.org`.

Why the full document for the first publish date: neither `/<name>/latest` nor a search result has it (a search
result's `date` is the newest version's). It is read only for the package the person opens; a document over 4 MiB
means a long history, so the package is not "very new" and nothing more is read. Cautions in Add a package are
quiet and never block: Very new (first published under 14 days ago), Few downloads (under 500 a week), Deprecated,
Runs a setup step, and Needs its setup step to work (sharp, esbuild and other known native packages).

## Changes

One change at a time: one package, or "Update all" (several updates as one change, owner 2026-12-03), on Desktop only, with npm, pnpm or Bun and a lockfile; Yarn,
workspaces and projects without a lockfile are look-only and say why. A change needs package.json and the lockfile
to have no unsaved changes against History (or no repository at all).

1. **Review changes**: the steps, the exact command, package.json as the manager will write it and astro.config when an
   integration is switched on, a major version flagged ("may change how your site works"), install scripts
   blocked unless switched on for this install (the tip says why).
   A newer major than Stacki was tested with (docs/tested-versions.md) and a settings file the update makes are said in
   this same review, never in a second dialog. Moving to `@astrojs/cloudflare` 15 makes `cloudflare.config.ts` from the
   Wrangler file with Cloudflare's own `cf migrate`, run on a copy away from the site. The review shows the new file and
   names every setting that could not be carried over. Values that look secret are left out and named. The Wrangler file
   stays as it is, and Undo takes the new file away with the packages (`companionEdits.ts`, `electron/project/cloudflare/`).
2. **Save point**: other unsaved work is saved first as one commit through the app's own commit path.
3. **Install** with `--ignore-scripts` (Yarn 2+: `YARN_ENABLE_SCRIPTS=false`), `--no-audit --no-fund`, the version
   prefix written explicitly. Bounded (10 minutes) and cancellable.
4. **Integration**: switched on in astro.config through `addIntegration` (the document actors write it). When the
   config cannot be safely extended the review says "Set in code" and shows the lines to add.
5. **Test build**: the project's own `astro build` into a temporary folder (the site's `dist` is never touched),
   bounded and cancellable.
6. **Kept**, joining the app's undo, and the preview is asked to restart. **Or put back** on any failure, cancel or
   timeout: astro.config, package.json and lockfiles written back, then the manager's install with scripts blocked,
   so node_modules matches; after a failed build the site is built once more to say whether it built before. When
   putting back cannot finish, the files that differ are named and the toast says to run the project's own `npm install`, `pnpm install` or `bun install`.

7. **Already broken?** When both builds ran to their end and failed, the person is asked: "Your site was already broken
   before this change. Keep it anyway?", with both errors and whether they are the same (`sameBuildError`).

| Built before | Builds after | What happens |
|---|---|---|
| yes | yes | Kept |
| yes | no | Put back |
| no | yes | Kept |
| no | no | Asked: Keep or Undo |
| not known (stopped, out of time, could not start) | no | Put back |

The question is asked **after** everything was put back (`keepOffers.ts`), so while it is open the site is byte for byte
as it was. Closing the window, quitting or changing project therefore needs no clean-up. In the same session, coming
back to Packages asks again; after a quit the question is gone. **Keep** runs the reviewed commands and edits again,
without another build, and is one undo step. It is refused when package.json or the lockfile changed since. Undo, Escape
or a new change closes the question.

**What goes with a change** (`companionEdits.ts`): edits to the project's own files that a new version needs, and notices
to read first. Both show in Review changes, and a change with either never starts without it. The edits are written after
the install and put back, undone, redone and kept with the packages.

Undo and redo are runs of their own (put the files back, reinstall). Neither can reverse what an install script
did. Progress shows as a status toast with Cancel and Show output, and a bar on the screen; the output view keeps
the run's last 64 KiB.

The sitemap and robots.txt setup installs through the same installer (it used to restore package.json and the
lockfiles only, with scripts allowed).

### pnpm

Every rule here was seen on a real pnpm (9.15, 10.34, 11.29 and 12.31 on macOS). `pnpmProject.test.ts` runs the real
service on a real pnpm 11 (a development dependency, so CI has it after `npm ci`), with a registry on this computer and
a store of its own. To run it on another version, install that one in a temporary folder, build with a normal run, then
`STACKI_TEST_PNPM=<folder>/node_modules/.bin node test/electron/project/packages/pnpmProject.test.ts`.

| What pnpm does | What Stacki does |
|---|---|
| `pnpm add name@version` drops the `^` (11 and later) | Updates use `pnpm update`, which keeps `^`, `~` and exact. Entries it would not keep to the reviewed version (`>=1`, `latest`, a prerelease) become exact, and the review shows it. A newly added package is exact |
| `pnpm remove` refuses `--ignore-scripts` | `--config.ignore-scripts=true` |
| Blocks install scripts itself since 10, and fails or writes a list | `strict-dep-builds=false`; when allowed for one run, `dangerously-allow-all-builds=true` for that run. A list in package.json stays in charge |
| Writes `minimumReleaseAgeExclude` into pnpm-workspace.yaml for a version published today | The file is put back to its bytes; the lockfile installs without it |
| Stopped halfway, trusts its own record and reports "up to date" | The put back drops that record and takes out what the stopped run added (`pnpmModules.ts`) |
| 9 and 10 update past `overrides`, leaving a lockfile a clean install refuses | After each change Stacki checks the installed versions and has pnpm check the lockfile; either failing puts everything back |
| Runs the version pinned in `packageManager` (10 and later), fetching it when needed | `pnpm root` runs first; when it cannot run, nothing is touched. pnpm 9 ignores the pin |
| Looks for a workspace file above the repository too | Such a site is look-only |

A package written as `catalog:`, `workspace:`, `link:`, `file:` or from Git cannot be updated here, as with npm, and does not
stop changes to other packages.
Not proven: Windows and Linux runs (command text and program lookup are tested), a virtual store moved elsewhere
(`virtualStoreDir`), and `nodeLinker: hoisted`.

### Bun

Every rule here was seen on a real Bun (1.3.0, 1.3.14, 1.4.0, 1.4.5 and 1.5.0 on macOS), in both of its layouts: hoisted (flat,
like npm's) and isolated (links into `node_modules/.bun`). `bunProject.test.ts` runs the real service on the Bun that `npm ci`
installs, with a registry on this computer and a home and cache of its own. To run it on another version, put that one in a
temporary folder, then `STACKI_TEST_BUN=<folder> npm test -- electron/project/packages/bunProject`.

**Oldest version: 1.3.0** (`BUN_VERSION_MIN`). Older ones ignore bunfig.toml's `minimumReleaseAge`, a safety setting, and most
ignore `linker = "isolated"`. Below it the panel only looks and says to run `bun upgrade`.

| What Bun does | What Stacki does |
|---|---|
| `bun add name@version` writes the version exactly | Updates use `bun update`, which keeps `^`, `~` and exact. Entries it writes differently from version to version (`*`, `1.x`, `>=1`, `latest`, a prerelease) become exact, and the review shows it. A newly added package is exact |
| `exact = true` in bunfig.toml (or `save-exact` in .npmrc) makes every changed version exact | Read before the review, so it shows what will be written |
| Runs the install scripts of `trustedDependencies` by itself | `--ignore-scripts` on every command. When allowed for one run, `--trust`; the list Bun then writes is taken out again |
| Re-sorts lists, turns CRLF into LF and moves keys, each version differently | package.json is written back exactly as reviewed. If Bun wrote anything the review did not show, everything is put back |
| Given a lockfile it cannot read (from a newer Bun), forgets every locked version, installs the newest and reports success | Bun checks the lockfile first; when it cannot read it, nothing is touched |
| Reports success when `overrides` held a package back, and when an update leaves a patch unused | Stacki compares what is installed with the review, bun.lock and the project's patches; any difference puts everything back |
| Never takes out what the lockfile does not name: added packages, `.old-…` and `.bun-tmp-…` folders of a stopped run | The put back, undo and redo take out what was not there before (`bunModules.ts`). Links are never followed, and test builds (`.stacki-build`) are never touched |
| Prints a registry's user and password in an error (up to 1.4) | Addresses, tokens and passwords are taken out of the output |
| Looks for a workspace above the repository too | Such a site is look-only |

The registry, scopes, linker, minimum release age and cache folder in bunfig.toml are Bun's to read, and are kept: the file is
part of what is put back. A binary `bun.lockb` is look-only: it is never converted without asking, and the panel gives the
command that makes a text `bun.lock` with the same versions.

A package written as `catalog:`, `workspace:`, `link:`, `file:` or from Git cannot be updated here, as with npm, and does not
stop other changes. Not proven: Windows and Linux runs by hand (the suite runs there every night), and a store shared
between projects (`globalStore`) beyond never following its links.

## Who may do what

`panel:packages` shows the screen (not in the client defaults). Planning, running and cancelling a change also
need `code:edit`; without it the screen only looks and says why. Desktop does not enforce roles; the service takes
the caller's permissions.

## Not built yet

- Studio: no screen yet (status only by design; the shared contract and `projectHealth()` are in its shared
  sources). Studio never runs a package manager.
- Changes with Yarn (look only), workspaces, and packages from Git, local folders or aliases.
- The preview restart: `requestPreviewRestart()` is a no-op until preview auto-restart lands.
- Not verified against the live services: the registry's search reply's `downloads` field, the advisory service's
  reply shape (both parsed defensively, tested against stored shapes), and real npm installs (tests use a stand-in npm; pnpm's and Bun's run a real one).
