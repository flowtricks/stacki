# Site settings

Settings > Site was folded into Settings > Config (owner decision, 2026-12-03): astro.config has one panel, and no
setting is editable in more than one place. Why and what moved is [settings-duplicates.md](settings-duplicates.md);
the screen is [config-options.md](config-options.md). This page keeps what the site settings' own engine does,
because Config still writes the sixteen settings through it.

## Layout

| Part | Where |
|---|---|
| The sixteen settings, their value parsers and limits, the "Review changes" shape | `shared/properties/siteSettings/` |
| Nested settings by path (read, set, add, take out), as text, never run | `electron/project/astroConfig/configPaths.ts` |
| Reading the config, its revision, the settings' views, hosting mode, adapter, add-ons, env names | `electron/project/siteSettings/siteSettingsState.ts` |
| The planner (language rules, read-back) and what an address change affects | `siteSettingsPlan.ts`, `siteImpact.ts` |
| The add-ons' options read without running them | `integrationOptions.ts` |
| One write step, undo store, plain text port | `electron/project/changeSteps/` (shared with Redirects) |

## The sixteen settings

| Config section | Settings (astro.config path) |
|---|---|
| Site and URLs | `site`, `base`, `trailingSlash`, `i18n.locales` (codes only), `i18n.defaultLocale`, `i18n.routing.prefixDefaultLocale` |
| Build and output | `build.format`, `build.inlineStylesheets` (and the Hosting and Add-ons rows: `output`, `adapter`, `integrations`) |
| Images | `image.domains`, `image.layout`, `image.responsiveStyles` |
| Prefetch | `prefetch` (off, marked links, all links, and when) |
| Server and preview | `server.port`, `server.host` (on/off), `devToolbar.enabled` |
| Security | `security.checkOrigin` |

Languages change together: listing languages for the first time names the first as the default; a list that drops
the default moves it to the first; taking both out takes `i18n` out whole (Astro refuses an `i18n` without both).
Locale objects (`{ path, codes }`), `routing: 'manual'` and domains are shown as code. Pages are never created,
moved or translated.

## Writes

- For `site`, `base`, `trailingSlash` and `build.format`, Config's review shows example addresses before and after
  and the files that write the old address or link from `/` ("Worth a look"). Links pages build with code cannot be
  checked; a tip says so.
- Writes are offered for Astro 7 (checked against 7.4.13's schema); another major, a config built by code, a config
  that does not parse, or no config, is look-only and says why.
- Checked with real builds (`test/electron/project/configOptions/siteBasicsBuild.test.ts`): a new `site`, `base` and
  `trailingSlash` change the canonical link, `Astro.url.pathname`, `BASE_URL` and asset paths exactly as the review's
  example said; `build.format: 'file'` writes `about.html`.

## Who may do what

The settings are Config's, so `panel:config` shows them and `code:edit` changes them. `panel:siteSettings` keeps its
id (roles.json stores it) and now opens Redirects only.
