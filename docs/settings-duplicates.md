# Settings: one home per setting

Owner decision (2026-12-03): one panel for astro.config's settings, and no setting editable in more than one place
across the settings-type panels. This page is the audit that led to it (derived from the code, not from memory) and
what each duplicate became. The rule is held by `shared/properties/settingHomes.ts` and its test
(`test/shared/properties/settingHomes.test.ts`).

## How the rule holds

- `SETTING_HOMES` is one object literal keyed by setting (`astro:<path>`, `file:<path>[#key]`, `app:<preference>`):
  a setting can name one home only, a repeated key does not compile. An astro.config option it does not name is
  Config's, so a newer Astro's options are homed without an edit.
- `settingHomeProblems` reports a setting two panels expose (`duplicate`), a setting exposed away from its home
  (`awayFromHome`) and a setting with no home (`missingHome`). The test runs it on the real exposures: Config's are
  computed from its sections (`CONFIG_SCREEN_OPTIONS`), the other panels' are `PANEL_EXPOSURES`.
- A few setup steps fill another panel's setting while it is still unset (`SETTING_PREREQUISITES`); they never edit
  a value that is set, and the test holds that none is the setting's own home.

## Panels before the change

| Panel | Where in code | What it edits |
|---|---|---|
| Settings > Site (removed) | `src/features/siteSettings/` (deleted) | 16 astro.config settings (`SITE_FIELDS`), hosting mode and adapter, add-on options and removal; read-only: env names, redirect count |
| Settings > Config | `src/features/configOptions/`, `shared/properties/configOptions/` | every option of the installed Astro's schema (104 in the catalog), the 16 above among them |
| Settings > Fonts | `src/features/fonts/`, `electron/project/astroConfig/configFonts.ts` | astro.config `fonts` (`experimental.fonts` on older Astro), `<Font>` tags, CSS roles, font files |
| Settings > Packages | `src/features/packages/` | package.json dependencies; "Switch it on" adds an `integrations` entry |
| Settings > Secrets | `src/features/projectSettings/SecretsTab.tsx` | `.env*` files, `.gitignore` |
| Settings > MCP | `src/features/projectSettings/Mcp*.tsx` | `.mcp.json` |
| Settings > Instructions, Agents | `src/features/instructions/`, `src/app/settings/AgentsSettings.tsx` | skill, rule and doc files, `.stacki/instructions.json`, agent definitions |
| Settings > robots.txt | `src/features/robots/` | `public/robots.txt` or `src/pages/robots.txt.ts` |
| Settings > Sitemap | `src/features/sitemap/`, `electron/project/seo/` | `@astrojs/sitemap` options, `src/sitemap.settings.json`, `public/sitemap.xml`; setup writes `site` when unset |
| Settings > Redirects | `src/features/redirects/` | astro.config `redirects` or `public/_redirects` |
| Publish settings | `src/features/publishing/` | `.stacki/publish.json`, `publish-destinations.json`, `wrangler.jsonc` |
| Page settings | `src/app/shell/PageSettingsDesktop.tsx`, `electron/handlers/pageSettingsPlan.ts` | page files, `prerender`; "Add a server adapter" writes astro.config `adapter` |
| App Settings | `src/app/settings/` | app preferences (`stacki.locale`, rail order, `<userData>/settings.json`), `.stacki/folders.json`, `roles.json` |

Studio and the static demo show none of Site, Config, Fonts, Packages or Redirects (Studio lists Secrets, MCP,
robots.txt, Sitemap and Roles), so nothing there duplicates.

## Every setting that appeared in more than one place

| Setting | Writes | Where it appeared | Duplicate? | Now |
|---|---|---|---|---|
| Web address | astro.config `site` | Site > Basics; Config > Site and URLs; Sitemap setup (only when unset) | yes | Config > Site and URLs. Sitemap setup keeps its one-time fill as a prerequisite. robots.txt's "Set address" opens Config there |
| Base path | `base` | Site > Basics; Config > Site and URLs | yes | Config > Site and URLs |
| Ending slash | `trailingSlash` | Site > Basics; Config > Site and URLs | yes | Config > Site and URLs |
| Languages, default language, default language in addresses | `i18n.locales`, `i18n.defaultLocale`, `i18n.routing.prefixDefaultLocale` | Site > Basics; Config > Languages | yes | Config > Languages, with the rest of `i18n` (routing, fallbacks, domains): every language setting in one short dialog, picked by name |
| Page files | `build.format` | Site > More options; Config > Build and output | yes | Config > Site and URLs |
| Stylesheets in the page | `build.inlineStylesheets` | Site > More options; Config > Build and output | yes | Config > Building |
| Image domains | `image.domains` | Site > More options; Config > Images | yes | Config > Images |
| Image layout, responsive image styles | `image.layout`, `image.responsiveStyles` | Site > More options; Config > Images | yes | Config > Images |
| Load links ahead | `prefetch` | Site > More options; Config > Prefetch | yes | Config > Prefetch |
| Preview port, open preview on other devices, Astro toolbar | `server.port`, `server.host`, `devToolbar.enabled` | Site > More options; Config > Server and preview | yes | Config > Server and preview |
| Check where forms come from | `security.checkOrigin` | Site > More options; Config > Security | yes | Config > Security |
| Hosting mode | `output` | Site > Hosting (editable); Config (read-only) | yes | Config > Hosting, its own reviewed row |
| Hosting adapter | `adapter` | Site > Hosting; Config (read-only); Page settings "Add a server adapter" (only when none) | yes | Config > Hosting, its own reviewed row; Page settings' add stays as a prerequisite |
| Add-ons (options, removal) | `integrations` | Site > Hosting and add-ons; Config (names only) | yes | Config > Hosting, its own reviewed row |
| Add-ons (adding one) | `integrations` + package.json | Packages "Switch it on"; Sitemap setup | prerequisite | Packages (and Sitemap setup) add; Config edits and removes |
| Sitemap options | `integrations[@astrojs/sitemap]` options | Sitemap; Site's add-on option controls | yes | Sitemap only; Config's add-on row shows them read-only with "Open Sitemap" |
| Redirects | `redirects` | Redirects; Site (count + link); Config (read-only row, "Redirects > Astro decides") | yes | Redirects only; Config has no row, its search links there |
| Fonts | `fonts` | Fonts; Config > Other options (read-only "set in code") | yes | Fonts only; Config has no row, its search links there |
| Environment variables (declared) | `env.schema` | Site (read-only); Config > Environment variables (read-only) | shown twice, edited nowhere | Settings > Secrets: each .env row says what the schema declares; declared variables missing from the file are flagged |
| Check secrets on start | `env.validateSecrets` | Config > Environment variables | no | Settings > Secrets, one switch |
| Published site URL | `.stacki/publish.json` `publishedSite.url` | Publish settings | no (another file, another meaning: where the site was published) | unchanged; see Decisions to review |
| Source folder | `srcDir` | Config; Folders (read-only) | no (Folders only shows it) | unchanged |
| Interface language | localStorage `stacki.locale` | App Settings | no (Stacki's language, not the site's) | unchanged |

Counts: 13 panels audited; 24 settings appeared in more than one place or moved home; 19 were real duplicates (two places could
edit the same key), 3 were one-time prerequisites, 1 was shown twice but edited nowhere. All now have one home.

## What moved

- Settings > Site is gone: its view, its rail and Settings-list entry, its ⌥W chord, its IPC channels (`site:read`,
  `:preview`, `:change`, `:revert`, `:readSource`, `:saveSource`) and its service. Its unique pieces moved into Config:
  the basics are "Site and URLs", its Hosting and Add-ons rows are "Hosting", and the review's address
  examples and "Worth a look" files now show in Config's review.
- Config no longer draws `fonts` or `redirects`; "Find a setting" lists them with "In Fonts" / "In Redirects" and opens
  that panel.
- Config is small topics (owner feedback, 2026-12-03): Site and URLs, Languages, Hosting, Folders, Building, Server and
  preview, Images, Markdown and MDX, Prefetch, Security, Experimental, Vite and Other options; each dialog is one row
  per option, with no sub-groups or rows that drill in.
- The Environment variables section is gone: `env.schema` and `env.validateSecrets` live on the Secrets screen with the
  .env values; Config's search finds them and opens Secrets.
- A "More options" fold hides at least four settings (`MORE_OPTIONS_FIELDS_MIN`), else its settings show inline; a
  lone setting is never a line to open first.

## Migration

- A rail order stored with `site` (on the rail or in the Settings list) puts Config in Site's place, once
  (`src/app/railOrder.ts`, `LEGACY_SETTINGS_VIEWS`).
- A request or link naming `site` maps to Config (`currentSettingsViewId`). robots.txt's "Set address" opens Config at
  "Site and URLs".
- The `panel:siteSettings` permission keeps its id (roles.json stores it) and now reads "Redirects", the one view it
  opens.
- Site's remembered folds (local storage) are no longer read; nothing else was stored per project.

## Decisions to review

- **Roles:** a role that had `panel:siteSettings` but not `panel:config` used to edit the web address; now it sees
  only Redirects. Config was not granted automatically, because that would widen the role to every astro.config
  option.
- **Prerequisites kept:** Sitemap setup's one-time web address and Page settings' "Add a server adapter" still write
  another panel's setting, only while it is unset.
- **⌥W retired:** Config keeps ⌥J; no chord was moved onto another action.
- **Published site URL** (`publish.json`) and the web address (`site`) can differ; they were not merged.
- **`vite.plugins`** links to Packages, which never writes it; left as is.
- **Uncurated options** (under "Other options") keep the raw tip (key and type), marked deliberate in the catalog
  (`UNCURATED_HELP_REASON`).
