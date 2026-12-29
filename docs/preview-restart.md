# Restarting the preview

Stacki's preview is the project's Astro dev server. Some project changes reach a running server at once; others
are only read when it starts. When one of the second kind happens (Stacki adds an integration, an agent edits
`astro.config.mjs`, someone runs `npm install`), the preview restarts by itself, once, and comes back on the same
page at the same scroll position, with the same selection. When it cannot restart safely, the person is offered it
instead: a toast reads "Restart needed — restart the preview to apply this." with one button.

The person can also restart it at any time: **View › Restart Preview** in the menu bar, the button in that toast,
and the server status dot beside the address.

Desktop only: it owns the dev server. Studio previews through its own server (see "Studio" below).

## What a running server picks up by itself (measured)

Measured on Astro 7.4.13 with Vite 8.4 (the version Studio's `node_modules` carries), with the dev server started the
way Stacki starts it: `astro dev --config node_modules/.avb/astro.config.mjs`, a generated config that imports the
project's own. A throwaway project, one change at a time, each observed by a page that prints the value the change
affects, polled for 10 seconds; when the page did not change, a Stacki restart was made to confirm a restart is the
fix. Packages were stand-ins written into `node_modules` (no network). The same run with the project's own config
(`bare`) is the second column.

| Change | Stacki's config | Project's own config | Restart needed? |
|---|---|---|---|
| `astro.config` edited (a redirect added) | **not picked up** | picked up (Astro restarts in place) | **yes** |
| An integration added to `astro.config` | **not picked up** | picked up (Astro restarts in place) | **yes** |
| `.env` changed | picked up (Vite restarts itself) | picked up | no |
| `tsconfig.json` `paths` changed | **not picked up** (Vite clears its cache, the server keeps the old alias) | **not picked up** | **yes** |
| `src/content.config.ts`: a collection added | picked up (content layer reloads) | picked up | no |
| A dependency upgraded in `node_modules`, no lockfile change | **not picked up** (Node keeps the old module) | **not picked up** | **yes** |
| A dependency upgraded, lockfile changed | **not picked up** | **not picked up** | **yes** |
| A dependency upgraded, `package.json` and lockfile changed | **not picked up** (Astro restarts in place, Node keeps the old module) | **not picked up** | **yes** |
| A new dependency installed, named in `package.json` | picked up (Astro restarts in place on `package.json`) | picked up | no |
| A new dependency installed, `package.json` unchanged | **not picked up** | **not picked up** | **yes** |
| A `package.json` script changed | Astro restarts in place (harmless) | same | no |

Why Stacki's config misses `astro.config` edits: Astro restarts itself when the file it was started with changes,
and Stacki starts it with the generated config, not the project's.

Why upgrades are missed even after an in-place restart: Astro's in-place restart keeps the same Node process, and
Node never loads a module twice. Only a new process loads the new version.

The measurement script is kept out of the repository (it needs Studio's installed Astro); its method is the paragraph
above, and the classifier's suite (`test/electron/preview/restartTriggers.test.ts`) holds the resulting list.

## What triggers a restart

From the table (`electron/preview/restartTriggers.ts`):

- `astro-config`: `astro.config.{mjs,js,mts,ts,cjs,cts}` in the project folder (created, edited, deleted or renamed),
  and every local file the config loads (`electron/preview/configImports.ts`): a relative `import`, `export … from`,
  `import()`, `require()` or `new URL('./…', import.meta.url)`, resolved as Node and Vite do (`./fonts.js` naming
  `fonts.ts`, a folder's `index`, a JSON file), and followed through the files it finds. Why the imported files:
  Node keeps every module it has loaded, so a helper the config imports keeps its old content for as long as the
  server runs (flowtricks/stacki-releases#5). Packages are not followed; an install restarts through its lockfile. The
  watcher watches each folder that holds such a file (not the file: a save that renames a new file over the old one
  ends a watch on the file), and reads the list again whenever the config or one of its files changes.
- `typescript-config`: `tsconfig.json`, `jsconfig.json`.
- `dependencies`: a lockfile (`package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`,
  `bun.lockb`), or the file a package manager writes into `node_modules` when an install ends (npm's
  `.package-lock.json`, pnpm's `.modules.yaml`, Yarn's `.yarn-state.yml` and `.yarn-integrity`). pnpm's marker often
  has the same text after an install that moved a direct package, so with it the lockfile pnpm installed from
  (`node_modules/.pnpm/lock.yaml`) is compared too. Bun writes no marker: once a Bun project's packages were touched and
  have gone quiet, what is installed is compared with what was (`electron/preview/packagesStamp.ts`). In a pnpm or Bun
  workspace the root's lockfiles and `node_modules` are watched as well, since an install writes them only there.

Not triggers: `.env` and the content config (Astro and Vite reload them; Stacki's own `.env` and first-content-config
restarts are unchanged), `package.json` alone, and every dot folder in `node_modules` (`.vite`, and `.avb`, which Stacki
writes on every start: counting it would make each restart cause the next). Any other change to `node_modules`' own
entries is **install activity**: it holds a pending restart back and restarts nothing by itself.

A change is a change of content: the watcher keeps a digest of each file (size and time past 64 MB), so a touch, a
save of the same bytes or an event the system reports twice is nothing. Main watches two folders, not recursively:
the project folder and its `node_modules` (`electron/preview/restartWatcher.ts`), and reports `dev:projectChange`. A pnpm
or Bun workspace adds the same two at its root, and an isolated Bun install its store (`node_modules/.bun`) and the
folders of scoped packages, where a new version shows and `node_modules` itself does not change.

## When it restarts (the rules)

`src/features/preview/server/restartScheduler.ts` decides; `src/app/state/appPreviewServer.ts` feeds it.

1. **Debounce.** One second after the last trigger or install activity. Several changes are one restart.
2. **Installs.** While an install Stacki started runs (the project's first install, the sitemap setup, EmDash), nothing
   restarts (`electron/preview/installActivity.ts`). EmDash restarts the preview itself; the scheduler then finds the
   server already current and does nothing. An outside install holds the restart through its activity; the lockfile
   or marker it writes last is the trigger.
3. **Holds.** Asked every second while pending:
   - typing in a field (a key in the last 2 s with an editable field focused), or text being edited on the canvas;
   - an AI turn running (it may be reading the preview, and it changes files in bursts: one restart at the end);
   - a start or a supervisor restart under way, or a restart already running in main (`busy`).
   
   Past its bound (2 minutes; 10 for an install; 30 for an AI turn) the restart is not forced: it is offered.
4. **No preview, no restart.** A stopped or never-started preview drops the change: the next start reads the files.
5. **Cap.** At most 3 automatic restarts a minute. The next is offered instead, so a tool rewriting a config in a loop
   cannot keep the preview restarting. The supervisor's own bound on restarting a crashed server (2 per 10 minutes,
   then the stopped screen with the output and Restart, `previewSupervisor.ts`) is unchanged.
6. **Already current.** Main compares the change's time with the time the running server was spawned; a server that
   started after the change answers `current` and nothing restarts. This is what stops a second restart after
   Stacki's own restarts (EmDash, `.env`, network mode) and after a branch switch.

What is deliberately **not** a hold: dialogs and publishing. Publishing builds with its own process and never uses the
dev server; Settings, page and component dialogs do not either. The only dialog that drives the server (EmDash setup)
is covered by rule 2. A restart reloads the preview frame only: it never takes the app's focus, caret or unsaved text.

## What the person sees

- Automatic restart: a quiet info toast, "Restarting the preview…". Nothing covers the frame: the page last drawn stays
  on show until the restarted server's page has painted, then swaps in at once (`PreviewFrame.tsx`; never a skeleton,
  a spinner or a line of text, docs/ui-loading.md).
- Back on the same page (the route is app state), the same selection (editor state), and the same scroll: each
  canvas frame's last reported scroll is asked for again (`placeRestore.ts`), at most 20 times over 6 seconds, and the
  help stops the moment the person presses, types, scrolls the app or scrolls the page the other way.
- A config that does not load: before it stops the running server, main loads the project's Astro config in a
  separate Node process with the project's own Astro (`electron/preview/configCheck.ts`: Astro's `resolveConfig`, the
  function `astro dev` calls, so a syntax error, a config that throws, a missing import and a schema error are all
  caught). One that fails is answered `config-invalid` with Astro's message, and nothing is stopped: the canvas keeps
  the last page that worked, an error toast says "The Astro config has an error, so the preview still shows the last
  version that worked." with Astro's words, and the next save of the config or one of its files asks again (the toast
  goes when a restart succeeds). Why check first rather than swap servers: Astro allows one dev server per project (its
  lock refuses a second, and `--force` ends the first), so the new server cannot start beside the old one. What the
  check cannot see is an integration's hook that throws (hooks may write files, so they run only in the real start);
  that restart fails as below. An Astro that keeps `resolveConfig` elsewhere, no Node, or a check past 30 seconds is
  `unchecked`, and the restart goes ahead as it did before the check existed.
- A restart that fails: main sends `dev:exit` with the log; the supervisor tries its bounded restarts and then shows
  the stopped screen, with "Show diagnostics" (the output) and Restart.

## The server status dot

Beside the address bar. Hidden by default ("Show server status" in Settings › Editor turns it on for good). It shows
itself while the server needs a look: starting or restarting for more than 3 seconds, or stopped (by the person, by
itself, or failing to start). Green with a tick when running, amber with a clock while starting, red with a square
when stopped, red with a warning when it stopped by itself; the tooltip and the accessible name say the state in
words, so color is never alone.

Pressing it opens the shared menu: the state as its first row, Start (when stopped) or Stop, Restart, and "Show
server output" (the same output view the stopped screen's "Show diagnostics" opens). Stop's tooltip says the preview
goes blank until it is started again and the files stay as they are.

Stop is graceful and bounded (`electron/preview/ownedProcesses.ts`): SIGTERM to the process group Stacki spawned,
5 seconds, then SIGKILL to the same group, 3 seconds more. Only a process in the registry of processes Stacki
spawned is ever signalled; asking to stop any other is an assertion failure. On Windows the tree is ended with
`taskkill /T /F`.

## Studio

The Astro config, though, is Studio's concern too: Studio's own Astro process starts with its generated
`astro.studio.config.ts`, which imports the project's config, and Astro restarts by itself only for the config it was
started with. Studio's integration (`studio/src/server/integration.ts`, `watchProjectConfig`) registers the project's
config and the files it imports (the same list, `configImports.ts`, vendored) with `addWatchFile`, so Astro restarts in
place when one changes. That restart is enough there: Astro loads a TypeScript config through a new Vite server each
time, so the project's config and its imports are read afresh, and a config that does not load keeps the server on the
last one that did ("Continuing with previous valid configuration"). The Studio Desktop starts beside the preview
(`editing: 'source'`) skips this: it is restarted with the preview.

Studio's preview is served by Studio's own server (`studio/`), not by an Astro dev server Stacki starts per project,
and it has no `DevServers`, no project watcher and no preview supervisor. None of the rest is added there: the dot is
passed to Desktop's address bar only (`UrlGroup`'s `beside`), and every new renderer file sits outside
`studio/scripts/shared-source.json`. Shared files Studio vendors that changed: `shared/ipc/preferences.ts` and
`electron/app/mainValidation.ts` (a new preference, off by default) and the preview, menu and settings catalogs.
