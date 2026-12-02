# Site settings

Settings > Site (⌥W), in Desktop. The approved plan is stage 2 of the fonts, site settings and packages plan
(owner approval, 2026-12-01): a designer-friendly screen for the safe, common parts of `astro.config.*`, through
the shared config engine, that never rewrites what it cannot read.

## Layout

| Part | Where |
|---|---|
| Contract, value parsers, limits, the "Review changes" shape | `shared/properties/siteSettings/` |
| Nested settings by path (read, set, add, take out), as text, never run | `electron/project/astroConfig/configPaths.ts` |
| Describe, plan, impact, service | `electron/project/siteSettings/` (one `SiteSettingsService`) |
| One write step, undo store, plain text port | `electron/project/changeSteps/` (shared with Redirects) |
| Screen | `src/features/siteSettings/`, behind `SiteSettingsHost` (`src/lib/siteSettingsHost.ts`); drawn with the shared settings list (`src/ui/settingsList/`, design in [site-settings-screen.md](site-settings-screen.md)) |
| Review window, `{}` view, screen life | `src/ui/settingsSource/` (shared with Redirects) |
| Desktop host | `electron/handlers/siteSettingsHandlers.ts`, `src/ipc/siteSettingsBridge.ts`, `src/app/shell/DesktopSiteSettings.tsx` |

## What it reads and changes

Every setting is in one of four states: **not set** (Astro's default shows, greyed), **plain** (editable, with
"Use Astro's default" to take it out), **set in code** (read-only, "Open as code" opens astro.config in the code
window), or **written another way** (a plain value the screen does not offer, such as `server.host: '0.0.0.0'`,
shown as written, read-only).

| Section | Settings (astro.config path) |
|---|---|
| Site address | `site`, `base` |
| Page addresses | `trailingSlash`, `build.format` |
| Site languages | `i18n.locales` (codes only), `i18n.defaultLocale`, `i18n.routing.prefixDefaultLocale` |
| Images | `image.domains`, `image.layout`, `image.responsiveStyles` |
| Speed | `prefetch` (off, marked links, all links, and when), `build.inlineStylesheets` |
| Preview | `server.port`, `server.host` (on/off), `devToolbar.enabled` |
| Security | `security.checkOrigin` |
| Hosting and add-ons (read-only) | `output`, `adapter` (by package), `integrations` (by package), `env.schema` names, the redirect count |

Languages change together: listing languages for the first time names the first as the default; a list that drops
the default moves it to the first; "Turn off" takes `i18n` out whole (Astro refuses an `i18n` without both).
Locale objects (`{ path, codes }`), `routing: 'manual'` and domains are shown as code. Pages are never created,
moved or translated.

## Writes

- A control proposes a change; the host plans the new config and the window shows the lines it swaps, with, for
  `site`, `base`, `trailingSlash` and `build.format`, example addresses before and after and the files that write
  the old address or link from `/` ("Worth a look"). Links pages build with code cannot be checked; a tip says so.
- Save writes the one file through the document actors, only while it holds what was read, and reads it back.
  Every other setting the screen knows must read as it did, or nothing is written. One undo reverses it.
- The `{}` view saves the whole file only over the text it opened, and only text that still parses.
- Writes are offered for Astro 7 (checked against 7.4.13's schema); another major, a config built by code, a
  config that does not parse, or no config, is look-only and says why.
- Checked with real builds (`test/electron/project/siteSettings/siteSettingsBuild.test.ts`): a new `site`, `base`
  and `trailingSlash` change the canonical link, `Astro.url.pathname`, `BASE_URL` and asset paths exactly as the
  preview's example said; `build.format: 'file'` writes `about.html`.

## Config

The same 16 settings are rows of Settings > Config (`docs/config-options.md`), which reuses their field
definitions, words, value parser and planner. A quiet "All config options" link after the last section opens Config at
"Site and URLs", for roles that may open it.

## Who may do what

`panel:siteSettings` shows the screen (and Redirects); it is not in the client defaults. Any change, and the
`{}` view, also need `code:edit`; without it the screen only looks and says why. Desktop does not enforce roles;
the service takes the caller's permissions, so a host that serves others passes theirs.

## Not built yet

Studio (the screen is Desktop only; its contract files are in Studio's shared sources), editing add-ons here (they
are added and switched on from Settings > Packages, which the add-ons row links to; docs/packages.md), changing hosting mode or adapter (publishing), locale objects, routing beyond the default-prefix switch,
domains and fallbacks (shown as code), `image.remotePatterns`, `server.host` as a host name, and Astro majors other
than 7 (look-only).
