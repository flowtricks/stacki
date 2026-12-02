# Open links (`stacki://`)

A `stacki://open?…` link opens a project in Stacki Desktop from anywhere: a button in your own tool, a web page, a
README, or a terminal (`open 'stacki://open?…'` on macOS, `xdg-open` on Linux, `start "" "stacki://open?…"` on
Windows). Stacki always asks first. Nothing is downloaded, installed or run until the person clicks **Open**.

Hosted Studio is a web app and has no `stacki://` scheme; these links are Desktop only.

## Grammar (version 1)

```text
stacki://open?repo=<remote>[&branch=<name>][&path=<subfolder>][&page=<page>][&v=1]
stacki://open?folder=<absolute path>[&page=<page>][&v=1]
```

The scheme and action are exactly `stacki://open?`, lowercase. Parameters may come in any order. Each value is
percent-encoded (`encodeURIComponent`); `+` is a plus sign, never a space (write a space as `%20`).

| Parameter | Required | What it may hold |
|---|---|---|
| `repo` | one of `repo` / `folder` | A git remote: `https://host/owner/name[.git]`, `ssh://git@host/owner/name[.git]` or `git@host:owner/name[.git]`. 2 to 6 path segments (GitLab subgroups), each starting with a letter, digit or `_`. Lowercase host, no port, no user or password, no query. |
| `folder` | one of `repo` / `folder` | An absolute path on this computer: `/Users/me/Sites/blog`, `C:\Users\me\blog` or `C:/Users/me/blog`. Spaces and letters of any language are fine. Never a network path (`\\server\share`, `//server/share`), never `.` or `..` segments. |
| `branch` | no (with `repo`) | A branch to download: ASCII letters, digits and `._/+-`, as `git check-ref-format` allows, never starting with `-`, `.` or `/`, no `..`, not ending in `.lock`. |
| `path` | no (with `repo`) | The site's folder inside the repository (a monorepo): relative, `/`-separated, at most 16 segments, each starting with a letter, digit or `_` (so no `.`, `..` or hidden folders). |
| `page` | no | The page to land on: a route (`/`, `/about`, `/blog/post/`) or a file under the pages folder (`about.astro`, `blog/[slug].md`; `.astro`, `.md`, `.mdx` or `.html`). A page the project does not have opens the home page, with a toast. |
| `v` | no | The grammar version, `1`. A link with a later version is refused ("made for a newer Stacki"), never guessed at. |

Limits: the whole link is at most **2,048 characters**, at most **8 parameters**, each parameter at most once.

Refused, with a toast that says why (never silently ignored):

- anything that is not exactly `stacki://open?…`, including `STACKI://` and other actions;
- an unknown parameter: a link never does less than it says. Future features come with a new `v=` value;
- a raw space, control character, `#` or non-ASCII character in the link (a browser sends these encoded);
- after decoding: a control character anywhere; in `repo`, `branch`, `path`, `page` and `v`, anything but printable
  ASCII, so a lookalike letter can never reach a host or a branch; a `%` left after decoding (a value encoded twice);
  in `folder`, invisible or text-reordering characters (zero-width, bidi overrides);
- malformed percent-encoding (`%zz`, a cut-off `%E2%82`);
- remotes with `file:`, `ext::`, `http:`, `git://`, any other scheme, a scheme in capitals, a leading `-`
  (`--upload-pack=…`), a user or password (`https://user:token@…`), a port, an IP address or `localhost`;
- `repo` and `folder` together; `branch` or `path` with `folder`; neither `repo` nor `folder`.

The parser is `shared/ipc/deepLink.ts` (`parseStackiLink`); its test, `test/shared/ipc/deepLink.test.ts`, lists every
refused shape. `stacki://schema/…` and `stacki://state/…` in `docs/stacki-cli.md` are MCP resource names, not links;
the app refuses them as an unknown action.

### Which hosts

GitHub (`github.com`), GitLab (`gitlab.com`), Bitbucket (`bitbucket.org`), and any host the person's recent projects
already come from (a company's own GitLab, say). A link to any other host is refused with a toast naming the host. An
international host name only works in its ASCII form (`xn--…`), and the dialog shows that form.

## Making links

Copy-paste (any language that can percent-encode):

```text
stacki://open?repo=https%3A%2F%2Fgithub.com%2Fowner%2Fsite&branch=main&page=%2Fabout
```

A small JavaScript builder for your own tool:

```js
/** A Stacki open link. `repo` is a git remote (https or ssh); or pass `folder`, an absolute local path. */
function stackiOpenLink({ repo, folder, branch, path, page }) {
  const parameters = [];
  if (repo) parameters.push(['repo', repo]);
  if (folder) parameters.push(['folder', folder]);
  if (branch) parameters.push(['branch', branch]);
  if (path) parameters.push(['path', path]);
  if (page) parameters.push(['page', page]);
  return 'stacki://open?' + parameters.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
}

stackiOpenLink({ repo: 'https://github.com/owner/site', page: '/about' });
// stacki://open?repo=https%3A%2F%2Fgithub.com%2Fowner%2Fsite&page=%2Fabout
```

Never put a token in `repo`: the link is refused. Private projects use the person's own sign-in (below).

In the app, **Git panel → ⋯ → Copy open link** copies the link for the project that is open: its remote (any
credential in it dropped), its branch, its folder inside the repository and the page on screen. The item shows only
when the project has a remote. It is built by the same code the app reads links with (`buildStackiLink`), and a test
holds that every built link reads back as the same inputs.

## Security model

A URL scheme can be fired by any web page, so a link is treated as hostile from the moment it arrives.

1. **Parse strictly** (above). A bad link is a toast and nothing else.
2. **One question at a time.** One link is asked about at a time; one more may wait, and a newer one replaces it
   (with a toast). A link the person just canceled is answered with a toast, not the dialog, for 30 seconds (at most
   16 remembered). An offer left unanswered for 10 minutes no longer blocks the next link.
3. **Look, don't touch.** Before asking, main works out what Open would do without writing anything: whether the host
   is allowed, whether the person already has the project (a recent project, or an earlier download, with the same
   remote in any form: https or ssh, `.git` or not, any letter case), and where a download would go. A `folder` link
   is offered only for a folder that exists and is an Astro project of its own; a link never creates, copies or
   searches a folder.
4. **Ask in the app's own dialog**, never a system box: "Open fernlow from github.com/owner/fernlow? Stacki will
   download this project to ~/Documents/Stacki/fernlow and open it." The host is the parsed, lowercase ASCII host, so
   `github.com.evil.example` or a Cyrillic `і` cannot pass for GitHub. Cancel has the focus; Open is the blue primary
   button. A project the person already has says "Open the project you already have", with no download. The (i) tip
   says that opening a project starts its site.
5. **The page only answers.** The renderer is handed an offer under a random id and can only answer that id with
   Open or Cancel. It never names a remote, a folder or a command. Cancel does nothing at all: no process, no
   folder. The tests assert both.
6. **Download safely.** git, with an argument array (no shell), every value rebuilt from the parsed parts and placed
   after `--`; `GIT_ALLOW_PROTOCOL=https:ssh`; `--no-recurse-submodules`; no prompts (`GIT_TERMINAL_PROMPT=0`,
   `SSH_ASKPASS_REQUIRE=never`); `GIT_LFS_SKIP_SMUDGE=1` and `core.fsmonitor=false` so no helper program runs; the
   existing clone time limit (180 seconds). A clone copies no hooks from the project. git has no size limit; the time
   limit is what bounds a download. Into `~/Documents/Stacki/<name>` (or `<name>-2` … `<name>-20`), made only after
   Open; a folder that exists is never cloned over.
7. **Credentials** come only from the person's existing sign-ins: GitHub through the GitHub CLI sign-in Stacki already
   uses for publishing (`gh auth git-credential`), other hosts through the person's own git credential helper or SSH
   agent. A private GitHub project that fails for want of a sign-in says so, and in a project window offers the app's
   GitHub sign-in; the link is then opened again.
8. **Nothing is navigated.** No window or webview ever loads an address from a link. `page=` only picks one of the
   opened project's own pages, after validation.
9. **Logs** name the reason a link was refused, never the link.

### What Open does

Open downloads the project (for a `repo` link) and then opens it exactly as **Open from folder** opens the same
folder; nothing about the link path adds or removes a step. Stacki has no separate "untrusted project" mode: opening
any project in Desktop starts its preview, which installs the project's dependencies when they are missing and runs
`astro dev`, which runs the project's own code. The link path itself runs no install, script, dev server, hook or AI
agent; those start only when the project opens, as they would for a project cloned from the welcome screen. That is
why the dialog's tip says to open only projects you trust. AI agents keep their own question when the
AI setting **Ask before allowing agents in a new project** is on.

## Platforms

| Platform | Registration | How a link arrives |
|---|---|---|
| macOS | `CFBundleURLTypes` in Info.plist, written by electron-builder from `package.json` `build.protocols`; `setAsDefaultProtocolClient` on a packaged launch | `open-url`, also before the app is ready on a cold start |
| Windows | `setAsDefaultProtocolClient` on a packaged launch (registry, current user). The NSIS installer does not write protocols | an argument of a new launch, handed to the running app by the single-instance lock (`second-instance`) |
| Linux | `MimeType=x-scheme-handler/stacki` in the desktop file (electron-builder, `build.protocols`), plus `setAsDefaultProtocolClient` for an AppImage | an argument, as on Windows |

If the app is closed, the link launches it straight to the dialog. A development run (`npm run dev`) never registers
itself, so it never takes the scheme from an installed Stacki. To try links against a development run, start it with
`STACKI_DEV_PROTOCOL=1 npm run dev`: it registers Electron with the app's folder as the handler and takes the
single-instance lock. Remove the registration afterwards by launching the installed Stacki once (it registers itself
again) or, on Linux, `xdg-mime default stacki.desktop x-scheme-handler/stacki`.

Code: `electron/project/deepLink/` (`deepLinkInstall.ts` registration and arrival, `deepLinkGate.ts` order,
`deepLinkPlan.ts` what Open would do, `deepLinkClone.ts` the download, `deepLinkService.ts` the flow),
`electron/handlers/deepLinkHandlers.ts`, `src/features/deepLink/`.

## Testing

Automated (`env -u ELECTRON_RUN_AS_NODE npm test -- <suite>`):

- `shared/ipc/deepLink` — every known-good and known-bad link, the builder round trip, a project's remote read
  without its token.
- `shared/ipc/deepLinkChannelContract` — the IPC shapes.
- `electron/project/deepLink/deepLinkGate`, `deepLinkInstall` — order, cooldown, bounds; cold start, `open-url`,
  Windows and Linux argument shapes; registration with a stand-in `app` (never the real system).
- `electron/project/deepLink/deepLinkService` — the whole flow over temporary folders, cloning a local bare
  repository through a test-only transport (`file:`, which the parser can never produce): Cancel spawns nothing and
  creates nothing; Open runs one git process and no install script; an existing project opens without a download; a
  private project asks for sign-in; a monorepo folder that leads out of the download is refused.
- `electron/handlers/deepLinkHandlers` — "Copy open link" from real repositories.
- `electron/project/deepLink/deepLinkBundle` — the packaged configuration declares the scheme for macOS and Linux and
  main wires Windows' registration.
- `renderer/deepLink/deepLinkChromium` — the dialog and the menu item in real Chromium; with
  `STACKI_DEEP_LINK_SHOTS=<folder>` it keeps its screenshots.

By hand, on an installed build (these cannot run in the test gate):

1. Quit Stacki. Run `open 'stacki://open?repo=https%3A%2F%2Fgithub.com%2Fwithastro%2Fastro&path=examples%2Fbasics'`
   (macOS). Stacki starts on the dialog; Cancel leaves no folder in `~/Documents/Stacki`.
2. With Stacki running, open the same link from a browser page. The dialog comes up over the open window; Open
   downloads and opens `examples/basics`.
3. Open it again: "Open the project you already have", no download.
4. Fire the same link five times quickly: one dialog, then "replaced" toasts; Cancel, then the link again within 30
   seconds: a toast only.
5. Windows: `start "" "stacki://open?folder=C%3A%5CUsers%5Cme%5Csite"` with Stacki running and closed. Linux:
   `xdg-open 'stacki://open?folder=%2Fhome%2Fme%2Fsite'` for the .deb and the AppImage.
