import './lib/compileCache';
import { registerPublishHandlers } from './handlers/publishHandlers';
import { registerCmsConnectionHandlers } from './handlers/cmsConnectionHandlers';
import { CmsConnectionStore } from './content/cmsConnectionStore';
import { MediaConnectionStore } from './content/media/mediaConnectionStore';
import { registerMediaHostingHandlers } from './handlers/mediaHostingHandlers';
import { APP_SCHEME, APP_SCHEME_PRIVILEGES, registerAppsHandlers, serveAppRequest } from './handlers/appsHandlers';
import { desktopLocalStorageDirectory, registerAppDataHandlers } from './handlers/appDataHandlers';
import { keepAppFramesHome } from './app/appFrameNavigation';
import { SanityLogin } from './content/sanityLogin';
import { cmsPreviewEnvironment } from './content/cmsPreviewEnvironment';
import { registerProjectMetadataHandlers } from './handlers/projectMetadataHandlers';
import { registerImageConversionHandler } from './handlers/imageConversionHandler';
import { registerGitRepositoryHandlers } from './handlers/gitRepositoryHandlers';
import { listenForPreviewFailures } from './preview/previewFailure';
import { attachWindowRecovery, type WindowRecovery } from './app/windowRecovery';
import { installProcessGuards } from './app/processGuards';
import type { CrashRecord } from './app/crashLog';
import { keepPreviewsOnSite } from './app/previewNavigation';
import { registerStudioHandlers } from './handlers/studioHandlers';
import { registerDictationHandlers } from './handlers/dictationHandlers';
import { registerFileExplorerHandlers } from './handlers/fileExplorerHandlers';
import { registerCodeIntelHandlers } from './handlers/codeIntelHandlers';
import { registerFormattingHandlers } from './handlers/formattingHandlers';
import { registerLintAuditsHandlers } from './handlers/lintAuditsHandlers';
import { intelligenceProcess } from './lib/codeIntel/utilityChild';
import { MODEL_SCHEME, MODEL_SCHEME_PRIVILEGES, serveModelRequest } from './app/dictationProtocol';
import { whisperRoot } from './app/dictationStore';
import { createIpcRegistrar } from './lib/ipcRegistrar';
import { guardIpcSenders, isAppWindowSender } from './lib/ipcSenders';
import { RUNTIME_PATHS, resourcePath } from './lib/runtimePaths';
import { readSource } from './lib/mainLimits';
import { isAtomicTemporary } from './documents/atomicWrite';
import { createNodeDocumentActors } from './documents/documentActors';
import { documentHost, installDocumentHost } from './documents/documentWrites';
import { sameFilesystemPath } from './lib/platform';
import { isInsideProject, projectRootsOf, type ContainmentSystem, type ProjectRoots } from './project/projectContainment';
import type { BrowserWindow as Window, MessageBoxOptions, OpenDialogOptions } from 'electron';
import { toRecord } from '../shared/core/record';
import { parseOptionalString, parseRecents, parseSettings } from './app/mainValidation';
import { HTTP_CACHE_CLEANUP_WAIT_MS_MAX, cleanUpHttpCacheOnce } from './app/httpCacheCleanup';
import type { AppSettings } from './app/mainValidation';
import { sendUsageCount, shouldCountUsage, usageDay, USAGE_NOTICE_VERSION } from './app/usageCounts';
import type { RecentProject } from './lib/mainTypes';
import {
  app,
  BrowserWindow,
  screen,
  ipcMain as nativeIpcMain,
  dialog,
  shell,
  Menu,
  protocol,
  net as enet,
  nativeImage,
  clipboard,
  session,
  safeStorage,
  systemPreferences,
  utilityProcess,
} from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { pathToFileURL } from 'url';
import { stopAllServices, stopService } from './content/contentConfig';
import * as thumbs from './project/thumbs';
import { HEIGHT_PX_MIN, WIDTH_PX_MIN, openingBounds } from './app/windowBounds';
import { fitWindowState, type FittedWindowState } from './app/windowState';
import { readWindowState, toWindowDisplay, trackWindowState } from './app/windowStateStore';
import { createFirstFrameSignal, revealOnFirstFrame } from './app/windowReveal';
import { createBootStore, type BootStore } from './boot/bootStore';
import { registerBootChannels } from './boot/bootChannels';
import { describeStartup, markStartup } from './app/startupTiming';
import { guardSessionPermissions, isBrowserLink } from './app/windowSecurity';
import { keepOnAppPage } from './app/appPageNavigation';
import type { CustomShortcuts } from '../shared/properties/editorShortcuts';
import { buildApplicationMenuTemplate, type ReloadCommand } from './app/applicationMenu';
import { routeReload } from './app/reloadRouting';
import { activeMainLocale, loadMainLocale, setMainLocale, translateMain } from './lib/mainLocale';
import { openMicrophoneSettings, microphoneStatus, requestMicrophone, type MicrophoneSystem } from './app/microphoneAccess';
import { LOCALE_PREFERENCE_DEFAULT } from '../shared/core/i18n/locales';
import { resolveLocale } from '../shared/core/i18n/parseLocale';
import { registerTerminalHandlers, cleanupTerminals } from './terminal/terminal';
import { watchProject } from './project/projectWatcher';
import { watchInstructions } from './project/instructionsWatcher';
import { watchRestartTriggers } from './preview/restartWatcher';
import { setInstallActivityListener } from './preview/installActivity';
import { registerInstructionHandlers } from './handlers/instructionHandlers';
import { registerAgentHandlers } from './handlers/agentHandlers';
import { registerSecretsHandlers } from './handlers/secretsHandlers';
import { registerRestSourceHandlers } from './handlers/restSourceHandlers';
import { registerMcpHandlers } from './handlers/mcpHandlers';
import { registerSeoHandlers } from './handlers/seoHandlers';
import { registerFontHandlers } from './handlers/fontHandlers';
import { desktopFontServices } from './project/fonts/fontDesktop';
import { registerRedirectsHandlers } from './handlers/redirectsHandlers';
import { registerConfigOptionsHandlers } from './handlers/configOptionsHandlers';
import { registerSettingTraceHandlers } from './handlers/settingTraceHandlers';
import { registerPackagesHandlers } from './handlers/packagesHandlers';
import { autoUpdater } from 'electron-updater';
import { AutoUpdates } from './app/autoUpdate';
import { isWin } from './lib/mainHelpers';
import { setToolPathHome } from './lib/nodeTools';
import { isAstroProject, hasDependencies } from './project/projectFiles';
import { MEDIA_EXT } from './project/assetFiles';
import { stopAllPreviews } from './preview/previewServers';
import type { MainHost } from './handlers/mainHost';
import { DevServers, registerDevServerHandlers, startProjectPreview } from './handlers/devServers';
import { Thumbnails, registerThumbnailHandlers } from './handlers/thumbnails';
import { removeLegacyComponentShots } from './project/legacyComponentShots';
import { registerAssetHandlers } from './handlers/assetHandlers';
import { registerCmsHandlers } from './handlers/cmsHandlers';
import { registerCmsConstantHandlers } from './handlers/cmsConstantHandlers';
import { registerDynamicComponentHandlers } from './handlers/dynamicComponentHandlers';
import { registerComponentHandlers } from './handlers/componentHandlers';
import { registerStyleMoveHandlers } from './handlers/styleMoveHandlers';
import { StyleMoveJournals } from './content/styleMoveJournals';
import { projectFoldersFor } from './lib/projectFolders';
import { registerContentHandlers } from './handlers/contentHandlers';
import { desktopFeedNetwork } from './content/sources/feed/feedNetwork';
import { safeFetch } from './lib/safeFetch/safeFetch';
import { registerCssVariableHandlers } from './handlers/cssVariableHandlers';
import { registerBreakpointSyncHandlers } from './handlers/breakpointSyncHandlers';
import { registerGitHandlers } from './handlers/gitHandlers';
import { registerPageHandlers } from './handlers/pageHandlers';
import { registerDesignModeHandlers } from './handlers/designMode/designModeHandlers'; // Design mode (experimental): docs/design-mode/REMOVE.md
import { designFenceState } from './lib/designMode/designFence'; // Design mode (experimental): docs/design-mode/REMOVE.md
import { allowLoopbackFraming } from './app/previewFraming';
import { registerPageTemplateHandlers } from './handlers/pageTemplateHandlers';
import { registerPreviewHandlers } from './handlers/previewHandlers';
import { registerProjectHandlers } from './handlers/projectHandlers';
import { dependencyAwareSend, registerDependencyHandlers } from './handlers/dependencyHandlers';
import { registerGitHubStartHandlers } from './handlers/githubStartHandlers';
import { dependencyInstalls } from './project/dependencies/dependencyInstalls';
import { registerProjectScanHandlers } from './handlers/projectScanHandlers';
import { registerStyleSourceHandlers } from './handlers/styleSourceHandlers';
import { registerAppPageFilesHandlers } from './handlers/appPageFilesHandlers';
import { registerSelectorHandlers } from './handlers/selectorHandlers';
import { registerAuditHandlers } from './handlers/auditHandlers';
import { registerAiHandlers, registerAiSendChannels } from './handlers/ai/aiHandlers';
import { attachmentThumbnail } from './handlers/ai/attachmentThumbnail';
import { DeployLinkStore } from './project/deployLinkStore';
import { ClaudeBillingStore } from './handlers/ai/claudeBillingStore';
import { createGitHubIdentity, registerRoleHandlers } from './handlers/roleAccess';
import { createFolderOpenQueue, folderOpenChoice, launchFolderArguments } from './project/folderOpen';
import { createSerialQueue } from './lib/serialQueue';
import { randomBytes } from 'crypto';
import { git } from './lib/nodeTools';
import { createDeepLinkService } from './project/deepLink/deepLinkService';
import { PRODUCTION_TRANSPORT } from './project/deepLink/deepLinkClone';
import { deepLinkArguments, installDeepLinks, wantsSingleInstance, type DeepLinkRun } from './project/deepLink/deepLinkInstall';
import { registerDeepLinkHandlers } from './handlers/deepLinkHandlers';

// The facade keeps native Electron registration behind a parsed payload boundary.
// Desktop does not enforce project roles (.stacki/roles.json): it previews them, and only Studio enforces
// them (docs/contracts.md, "Project roles"). So no IPC gate refuses a write here.
const githubIdentity = createGitHubIdentity();
// Whether a message is the app window's own: every channel below answers no other sender (lib/ipcSenders.ts).
const fromAppWindow = (event: Parameters<typeof isAppWindowSender>[0]) =>
  isAppWindowSender(event, mainWindow === undefined || mainWindow.isDestroyed() ? undefined : mainWindow.webContents);
const appIpc = guardIpcSenders(nativeIpcMain, fromAppWindow);
const ipcMain = { handle: createIpcRegistrar(appIpc) };
setToolPathHome(app.getPath('home'));

// One Stacki per person, packaged: a second launch (a folder dropped on the program or a shortcut on
// Windows and Linux, `stacki <folder>` in a terminal, a `stacki://` link on Windows and Linux) hands its
// arguments to this one (`second-instance` below) and quits. Development runs skip the lock, so a dev window
// and an installed Stacki can run side by side; the arguments of the dev launch itself are still read. A
// development run that registered itself for `stacki://` links (STACKI_DEV_PROTOCOL=1, docs/deep-links.md)
// takes the lock too, or every link would start another development window.
const deepLinkRun: DeepLinkRun = {
  packaged: app.isPackaged,
  platform: process.platform,
  environment: process.env,
  executable: process.execPath,
  appPath: process.defaultApp ? process.argv[1] : undefined,
};
if (wantsSingleInstance(deepLinkRun) && !app.requestSingleInstanceLock()) {
  app.exit(0);
}

let mainWindow: Window | undefined = undefined;
// The project's dev server and its home-page pictures: state of this process,
// kept by the objects that own it (handlers/devServers.ts, thumbnails.ts).
// CMS keys are encrypted by the operating system (cms/cmsConnectionStore.ts).
const cmsConnections = new CmsConnectionStore(
  {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data),
  },
  () => app.getPath('userData'),
);
// Media hosting keys are kept the same way (content/media/mediaConnectionStore.ts).
const mediaConnections = new MediaConnectionStore(
  {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data),
  },
  () => app.getPath('userData'),
);
// A custom host's deploy link is a secret too (project/deployLinkStore.ts). Linux's `basic_text` backend is not
// encryption, so a link is refused there rather than kept readable.
const deployLinks = new DeployLinkStore(
  {
    available: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data),
  },
  () => app.getPath('userData'),
);
// Whether Claude is billed per use is the person's own choice, sealed the same way (handlers/ai/claudeBillingStore.ts).
// Linux's `basic_text` backend is not encryption, so a key is refused there rather than kept readable.
const claudeBilling = new ClaudeBillingStore(
  {
    available: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data),
  },
  () => app.getPath('userData'),
);
const devServers = new DevServers({ send }, (projectRoot) => cmsPreviewEnvironment(cmsConnections, projectRoot));
const thumbnails = new Thumbnails({
  devServers,
  userDataPath: () => app.getPath('userData'),
});
const autoUpdates = new AutoUpdates({
  app,
  autoUpdater,
  beforeInstall: () => devServers.stop(),
  send: (event) => send('update:state', event),
});
ipcMain.handle('update:read', () => autoUpdates.current());
ipcMain.handle('update:act', (_event, { action }) => {
  autoUpdates.act(action);
  return { ok: true as const };
});

// --- Dev reload ------------------------------------------------------------
// Only the renderer hot-reloads on its own (Vite). preload.js is re-read from
// disk on a window reload, but main.js and astroParser.js are bound into this
// process at require time and can only be picked up by starting over — which
// is what "Reload All Code" does. So the app relaunches itself, leaving the
// open project in a file for the next process to pick up (the supervisor
// re-spawns us with the same argv, so there's nothing to hand forward there),
// landing back where you were instead of on the welcome screen.
const isDev = !!process.env['VITE_DEV_SERVER_URL'];
// Exiting with this asks scripts/build/devElectron.ts to start us again. Not
// app.relaunch(): `npm run dev` runs us under `concurrently -k`, so quitting
// would take the Vite server down with us and the new process would load a
// dead localhost:5173.
const RELAUNCH_CODE = 42;
const reopenFile = () => path.join(app.getPath('userData'), 'dev-reopen.json');

function relaunchApp() {
  try {
    // openProjectRoot is set whenever a project's watcher starts, i.e. on open.
    if (openProjectRoot) {
      const fence = designFenceState(); // Design mode (experimental): docs/design-mode/REMOVE.md
      fs.writeFileSync(reopenFile(), JSON.stringify({ path: fence.kind === 'on' ? fence.realRoot : openProjectRoot }), 'utf8'); // Design mode (experimental): docs/design-mode/REMOVE.md
    }
  } catch {
    /* worst case the reload lands on the welcome screen */
  }
  // app.exit skips before-quit, so take the Astro dev server down by hand —
  // otherwise it keeps the port and the next process adopts a server still
  // running the previously generated config.
  devServers.stop();
  app.exit(RELAUNCH_CODE);
}

// ---------------------------------------------------------------------------
// Asset previews
//
// Thumbnails (Assets panel, the props panel's image field) read straight off
// disk. A bare file:// URL only loads when the document itself came from
// file://, which is true of a packaged build (loadFile) but not of `npm run
// dev`, where the renderer is served over http — Chromium blocks file://
// subresources from an http document, so every preview fell back to its
// extension badge. Serving them over our own scheme behaves the same in both.
// ---------------------------------------------------------------------------

const ASSET_SCHEME = 'stacki-asset';
let openProjectRoot: string | undefined = undefined; // set when a project's watcher starts

// The project's root as opened and as it really is on disk (project/projectContainment.ts): a project opened through
// a symbolic link (macOS's /var is /private/var) is inside both spellings, so a handler that resolved links first
// still finds its files inside. Set with openProjectRoot, cleared with it.
let openProjectRoots: ProjectRoots | undefined = undefined;
const CONTAINMENT: ContainmentSystem = { realpath: (target) => fs.realpathSync(target) };

// The project the app has open: the asset protocol, the style panel and the
// terminal touch files only inside it. The root keeps the spelling it was opened
// by (what the person sees, and what a reload reopens); its real path is resolved
// once, here.
function noteProjectRoot(projectPath: string): void {
  openProjectRoots = projectRootsOf(projectPath, CONTAINMENT);
  openProjectRoot = openProjectRoots.opened;
}

function forgetProjectRoot(): void {
  openProjectRoot = undefined;
  openProjectRoots = undefined;
}

// Inside the open project, by its opened or its real root.
function inOpenProject(filePath: string): boolean {
  return openProjectRoots !== undefined && isInsideProject(openProjectRoots, filePath, CONTAINMENT);
}

// Same containment rule the asset protocol uses: the style panel writes only
// inside the project that is currently open.
function assertInProject(filePath: string) {
  const abs = path.resolve(String(filePath || ''));
  if (!inOpenProject(abs)) {
    throw new Error('Refusing to touch a file outside the open project.');
  }
  return abs;
}

// Must run before the app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_SCHEME,
    // corsEnabled lets the renderer's FontFace loads (CORS-checked, unlike
    // <img>) reach this scheme; serveFile adds the allow-origin header.
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
  {
    // Stacki Apps: one origin per installed app (stacki-app://<id>/), served
    // from the open project's .stacki/apps only. Each document arrives with a
    // sandboxing content security policy (handlers/appsHandlers.ts). corsEnabled lets
    // an app's opaque-origin frame fetch its own files (`fetch('config.json')`);
    // serveAppRequest answers them with Access-Control-Allow-Origin: *.
    scheme: APP_SCHEME,
    privileges: APP_SCHEME_PRIVILEGES,
  },
  {
    // Dictation's downloaded Whisper model, read by its worker (app/dictationProtocol.ts):
    // the manifest's files of an installed model only, never any other path.
    scheme: MODEL_SCHEME,
    privileges: MODEL_SCHEME_PRIVILEGES,
  },
]);

function registerAssetProtocol() {
  protocol.handle(ASSET_SCHEME, (request) => {
    let abs;
    try {
      abs = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response(undefined, { status: 400 });
    }
    // The URL's path is stacki-asset://local/Users/… on POSIX, /C:/… for a
    // Windows drive, and ///server/share/… for a Windows UNC path.
    if (isWin) {
      abs = abs.replace(/^\//, '');
    }
    abs = path.resolve(abs);
    // Preview iframes run the user's own site; keep the scheme from being a
    // general-purpose file reader by serving only the open project's files.
    if (!inOpenProject(abs)) {
      return new Response(undefined, { status: 403 });
    }
    return serveFile(abs, request);
  });
}

// The app's window and its previews share the default session; a window that keeps its own (the audits'
// measuring window, handlers/auditMeasure.ts) is guarded as its session is made.
function guardPermissions() {
  const appUrl = appPageUrl();
  guardSessionPermissions(session.defaultSession, { appUrl, pages: 'seen' });
  app.on('session-created', (created) => guardSessionPermissions(created, { appUrl, pages: 'unseen' }));
}

// The page the main window shows: the dev server in development, the built file when packaged.
function appPageUrl(): string {
  return process.env['VITE_DEV_SERVER_URL'] ?? pathToFileURL(RUNTIME_PATHS.rendererIndex).toString();
}

// The microphone as the system sees it. In development the application is Electron itself,
// listed under "Electron" in System Settings; installed, it is "Stacki" (app.getName()).
function microphoneSystem(): MicrophoneSystem {
  return {
    platform: process.platform,
    appName: app.isPackaged ? app.getName() : 'Electron', // i18n-ignore: the development host's real name.
    mediaAccessStatus: () => systemPreferences.getMediaAccessStatus('microphone'),
    askForAccess: () => systemPreferences.askForMediaAccess('microphone'),
    openExternal: (url) => shell.openExternal(url),
  };
}

async function serveFile(abs: string, request: Request) {
  const response = await enet.fetch(pathToFileURL(abs).toString(), { headers: request.headers });
  // The renderer is a different origin from this scheme, and font loading is
  // CORS-checked (unlike <img>/<video>), so the Assets panel's "Aa" preview
  // needs this to fetch the face at all. Reach is already limited to the open
  // project by the check above.
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

const resource = resourcePath;

// electron-builder stamps the icon onto packaged builds (build.mac.icon), but
// `npm run dev` runs the bare Electron binary, which shows its own icon in the
// Dock. Set it explicitly so dev looks like the real app. macOS takes the
// padded icon-dock.png; elsewhere the Dock isn't a thing and the window icon
// below covers it.
function setApplicationIcon() {
  if (process.platform !== 'darwin') {
    return;
  }
  const img = nativeImage.createFromPath(resource('icon-dock.png'));
  if (!img.isEmpty()) {
    app.dock?.setIcon(img);
  }
}

// The saved window state fitted to the displays connected now, or undefined when there is none to use.
function restoredWindow(): FittedWindowState | undefined {
  const saved = readWindowState(app.getPath('userData'));
  if (!saved.ok) {
    return undefined;
  }
  try {
    const displays = screen.getAllDisplays().map(toWindowDisplay);
    if (displays.length === 0) {
      return undefined;
    }
    return fitWindowState(saved.value, displays, toWindowDisplay(screen.getPrimaryDisplay()));
  } catch {
    // No displays to ask: open as on a first launch.
    return undefined;
  }
}

// The renderer's report that its real shell has painted (boot:first-frame), which is what shows the window.
const firstFrame = createFirstFrameSignal();
let bootStore: BootStore | undefined;

function createWindow() {
  // Where the last window was (its windowed size and place, maximized or full screen), fitted to the
  // displays connected now (windowState.ts). Read before the window exists, so it is created at its final
  // rectangle and never resizes in front of the person. With nothing saved (a first launch, a damaged
  // file) it opens filled: the display the pointer is on, minus what the OS keeps (windowBounds.ts).
  const restored = restoredWindow();
  let bounds;
  try {
    bounds = restored?.bounds ?? openingBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
  } catch {
    // No display to ask about (a headless run, an unusual session): a laptop
    // sized window is a fine thing to fall back to.
    bounds = openingBounds({ width: 1480, height: 940 });
  }
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: WIDTH_PX_MIN,
    minHeight: HEIGHT_PX_MIN,
    ...(restored?.fullScreen === true ? { fullscreen: true } : {}),
    title: 'Stacki', // i18n-ignore: the product name.
    // The app's panel surface (--bg-panel), so the window is never white or another black before the page paints.
    backgroundColor: '#111111',
    // Shown on its first painted frame (windowReveal.ts), which is the skeleton in index.html.
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : isWin ? 'hidden' : 'default',
    ...(isWin
      ? {
          titleBarOverlay: {
            color: '#171717',
            symbolColor: '#a8a8a8',
            height: 40,
          },
        }
      : {}),
    // Windows/Linux taskbar + window chrome; macOS uses the Dock icon above.
    icon: resource(process.platform === 'darwin' ? 'icon.icns' : isWin ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: RUNTIME_PATHS.preload,
      contextIsolation: true,
      nodeIntegration: false,
      // Run the preload in preview iframes too, so they can report their
      // page height for the canvas view (the preload guards what each
      // frame type gets).
      nodeIntegrationInSubFrames: true,
    },
  });

  // Maximized is applied while the window is still hidden, so the first thing shown is the final size.
  if (restored?.maximized === true && !restored.fullScreen) {
    mainWindow.maximize();
  }
  trackWindowState(mainWindow, screen, app.getPath('userData'), { now: Date.now, setTimer: setTimeout, clearTimer: (timer) => clearTimeout(timer) });
  markStartup('windowCreated');
  revealOnFirstFrame(mainWindow, firstFrame, () => markStartup('windowShown'));
  mainWindow.webContents.once('did-start-loading', () => markStartup('rendererLoading'));
  mainWindow.webContents.once('did-finish-load', () => {
    markStartup('rendererLoaded');
    console.debug(describeStartup());
  });
  listenForPreviewFailures(mainWindow.webContents, () => devServers.current()?.url);
  keepPreviewsOnSite(mainWindow.webContents, openExternalLink);
  keepAppFramesHome(mainWindow.webContents, openExternalLink);

  watchWindowHealth(mainWindow);
  // A new page (a reload, leaving one project for another) is not listening yet: folders wait for its take.
  mainWindow.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      folderQueue.hold();
      deepLinks.hold();
    }
  });
  mainWindow.webContents.on('render-process-gone', () => {
    folderQueue.hold();
    deepLinks.hold();
  });
  // A renderer that does not load leaves an empty window; the log says why, and the health watch above shows the recovery screen.
  loadApp(mainWindow).catch((error: unknown) => {
    console.error('[window] the renderer did not load:', error);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isBrowserLink(url)) {
      openExternalLink(url);
    }
    return { action: 'deny' };
  });
  keepOnAppPage(mainWindow.webContents, appPageUrl(), openExternalLink);

  // Somebody closed the window. Whatever was open is over: the next window is a
  // fresh start and belongs on the welcome screen, not back in the project this
  // one had. (A reload doesn't come through here, which is the difference the
  // reopen above is asking about.)
  mainWindow.on('close', (event) => {
    // The Files editor's unsaved text is settled first (save, discard or stay); the renderer answers files:allowClose.
    if (fileExplorer.holdClose()) {
      event.preventDefault();
      return;
    }
    bootStore?.flush();
  });
  mainWindow.on('closed', () => {
    forgetProjectRoot();
    folderQueue.hold();
    deepLinks.hold();
    stopWatchingProject();
    fileExplorer.stopWatching();
    codeIntel.stop();
    devServers.stop();
    stopAllServices();
    stopAllPreviews();
    cleanupTerminals();
  });
}

// Settled once the one-time cache cleanup has finished or been given up on; the first load waits for
// it, so no preview is drawn from what it removes. The window itself is not held back.
let httpCacheCleanup: Promise<unknown> = Promise.resolve();

// The app's own page, in `window`.
async function loadApp(window: Window): Promise<void> {
  await httpCacheCleanup;
  const devServerUrl = process.env['VITE_DEV_SERVER_URL'];
  await (devServerUrl ? window.loadURL(devServerUrl) : window.loadFile(RUNTIME_PATHS.rendererIndex));
}

// Images older versions let into the disk cache for a year are still there (electron/app/httpCacheCleanup.ts).
function startHttpCacheCleanup(): Promise<unknown> {
  return cleanUpHttpCacheOnce({
    doneVersion: settings.httpCacheCleanupVersion,
    clearCache: () => session.defaultSession.clearCache(),
    waitMsMax: HTTP_CACHE_CLEANUP_WAIT_MS_MAX,
    remember: (version) => {
      settings = { ...settings, httpCacheCleanupVersion: version };
      if (!writeSettings()) {
        console.warn('[startup] the HTTP cache cleanup was not remembered; it runs again next launch');
      }
    },
  });
}

// Errors from before the window exists, and ones that arrive while it is being made, wait here until the recovery
// watch can keep them with the rest of the crash log (electron/app/windowRecovery.ts).
const pendingCrashNotes: Array<Pick<CrashRecord, 'source' | 'reason' | 'detail'>> = [];
let windowRecovery: WindowRecovery | undefined;

function noteCrash(entry: Pick<CrashRecord, 'source' | 'reason' | 'detail'>): void {
  if (windowRecovery) {
    windowRecovery.note(entry);
  } else if (pendingCrashNotes.length < 50) {
    pendingCrashNotes.push(entry);
  }
}

// A window that fails to load, loses its renderer or hangs is reloaded a bounded number of times and then replaced by the
// recovery screen, never left black (electron/app/windowHealth.ts holds the decision, windowRecovery.ts the actions).
function watchWindowHealth(window: Window): void {
  const { webContents } = window;
  const recovery = attachWindowRecovery({
    contents: webContents,
    directory: app.getPath('userData'),
    homeDirectory: app.getPath('home'),
    now: Date.now,
    setTimer: (action, delayMs) => {
      const handle = setTimeout(action, delayMs);
      return { cancel: () => clearTimeout(handle) };
    },
    translate: () => translateMain,
    locale: () => activeMainLocale(),
    loadApp: () => loadApp(window),
    // A window still waiting for its first frame would stay hidden behind the recovery page.
    onRecoveryShown: firstFrame.fire,
    openProject: () => {
      void pickProjectFromRecovery(window);
    },
    copyText: (text) => {
      clipboard.writeText(text).catch((error: unknown) => console.error('[recovery] could not copy the details:', error));
    },
    log: (message) => console.error(message),
  });
  windowRecovery = recovery;
  for (const entry of pendingCrashNotes.splice(0)) {
    recovery.note(entry);
  }
  webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    // A failed subframe is the preview's business (preview/previewFailure.ts), not the app window's.
    if (isMainFrame) {
      recovery.handle({ kind: 'load-failed', code, description, url });
    }
  });
  webContents.on('render-process-gone', (_event, details) => recovery.handle({ kind: 'renderer-gone', reason: details.reason, exitCode: details.exitCode }));
  webContents.on('unresponsive', () => recovery.handle({ kind: 'unresponsive' }));
  webContents.on('responsive', () => recovery.handle({ kind: 'responsive' }));
  // Before keepOnAppPage's own listener cancels every address that is not the app's page.
  webContents.on('will-navigate', (event) => {
    if (recovery.handleNavigation(event.url)) {
      event.preventDefault();
    }
  });
}

// The recovery screen's "Open another project": the person picks a folder, and the window loads the app with it.
async function pickProjectFromRecovery(window: Window): Promise<void> {
  const picked = await dialog.showOpenDialog(window, { title: translateMain('dialog.open.project.title'), properties: ['openDirectory'] });
  const directory = picked.filePaths[0];
  if (picked.canceled || directory === undefined) {
    return;
  }
  pendingProject = directory;
  await loadApp(window);
}

// An error nobody caught goes to the crash log instead of a native box or nowhere (electron/app/processGuards.ts), and a
// helper process that died (the GPU, a utility) is recorded as the window's health sees it.
installProcessGuards({
  onUncaughtException: (listener) => process.on('uncaughtException', listener),
  onUnhandledRejection: (listener) => process.on('unhandledRejection', listener),
  note: noteCrash,
  log: (message) => console.error(message),
});
app.on('child-process-gone', (_event, details) => {
  windowRecovery?.handle({ kind: 'child-gone', processType: details.type, reason: details.reason, exitCode: details.exitCode });
});

// Links open in the user's browser. There is no one to tell when the browser
// cannot be started, so the failure goes to the log.
function openExternalLink(url: string) {
  shell.openExternal(url).catch((error: unknown) => {
    console.error(`[shell] could not open ${url}:`, error);
  });
}

ipcMain.handle('microphone:status', () => microphoneStatus(microphoneSystem()));
ipcMain.handle('microphone:request', () => requestMicrophone(microphoneSystem()));
// No payload: the address is fixed in shared/properties/microphone.ts, never a renderer's.
ipcMain.handle('microphone:openSettings', async () => {
  const system = microphoneSystem();
  if (system.platform === 'darwin') {
    await openMicrophoneSettings(system).catch((error: unknown) => {
      console.error('[microphone] could not open System Settings:', error);
    });
  }
  return { ok: true as const };
});

ipcMain.handle('shell:openExternal', async (_event, url) => {
  if (isBrowserLink(url)) {
    openExternalLink(url);
  }
  return { ok: true as const };
});

// Custom menu: on macOS the native menu consumes ⌘Z/⌘C/⌘V before the page
// sees them, so Undo/Redo/Copy/Paste forward to the renderer, which decides
// between app-level actions (nodes) and native ones (text fields). The items
// and their words are electron/app/applicationMenu.ts; this only supplies the actions.
let customShortcuts: CustomShortcuts = {};
function buildMenu() {
  const template = buildApplicationMenuTemplate({
    isMac: process.platform === 'darwin',
    isDev,
    shortcuts: customShortcuts,
    translate: translateMain,
    send: (channel) => send(channel),
    checkForUpdates: () => void autoUpdates.checkFromMenu(),
    reload: (command) => runReload(command),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ⌘R and ⇧⌘R refresh the site, the same function as the toolbar's refresh button (the renderer owns it), wherever focus is and
// only while a project is open. ⇧⌘R clears the HTTP cache first. The View menu's "Reload Stacki" reloads Stacki itself: a relaunch in
// dev, where the main side is bound in at require time and a window reload would keep running old code, and a window reload in a
// packaged build. electron/app/reloadRouting.ts holds the refresh decision.
function runReload(command: ReloadCommand): void {
  switch (command) {
    case 'refreshSite':
    case 'hardRefreshSite': {
      const action = routeReload({ previewOpen: openProjectRoot !== undefined, hard: command === 'hardRefreshSite' });
      if (action === 'refreshPreview') {
        send('menu:refreshPreview');
      } else if (action === 'clearCacheAndRefreshPreview') {
        // A failed clear still refreshes: the person asked for the site, and a soft refresh is the closest thing to it.
        void session.defaultSession
          .clearCache()
          .catch((error: unknown) => console.error('[reload] could not clear the HTTP cache:', error))
          .finally(() => send('menu:refreshPreview'));
      }
      return;
    }
    case 'reloadStacki':
      if (isDev) {
        relaunchApp();
      } else {
        mainWindow?.webContents.reload();
      }
      return;
    default: {
      const unreachable: never = command;
      throw new Error(`Assertion failed: unknown reload command ${String(unreachable)}`);
    }
  }
}

// The language of the menu and native dialogs: the stored choice (mirrored from the renderer over `locale:set`) or, for
// "System default", the operating system's languages. Loading is a dynamic import of two small files, never a reason to fail.
async function refreshMainLocale(): Promise<void> {
  const systemLanguages = typeof app.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : [app.getLocale()];
  setMainLocale(await loadMainLocale(resolveLocale(settings.localePreference, systemLanguages)));
}

ipcMain.handle('locale:set', async (_event, { preference }) => {
  if (preference === settings.localePreference) {
    return { saved: true };
  }
  settings = { ...settings, localePreference: preference };
  const saved = writeSettings();
  await refreshMainLocale();
  buildMenu();
  return { saved };
});

// The person's own keyboard shortcuts, sent by the renderer at start and at every change (src/ipc/shortcutsBridge.ts). Nothing is
// kept here: until the window has said, the menu holds the default keys.
ipcMain.handle('shortcuts:set', (_event, { custom }) => {
  if (JSON.stringify(custom) !== JSON.stringify(customShortcuts)) {
    customShortcuts = custom;
    buildMenu();
  }
  return { ok: true as const };
});

// A project the app has been asked to open in the window it is about to load —
// set by `project:close` when somebody picks a different project, since letting
// go of one is done by reloading the window and the choice has to outlive that.
// Consumed on read.
let pendingProject: string | undefined = undefined;

// The project the renderer should pick up as it mounts, or undefined — which is the
// welcome screen, and is what a cold start gets.
//
// Three ways a renderer can come up wanting a project:
//   - it was told to: somebody chose one from the menu, and the window was
//     reloaded to let go of the last one (`pendingProject`).
//   - it reloaded but this process didn't — a Vite full page reload, or
//     "Reload Window Only" in dev. openProjectRoot is still in memory, so use
//     it. A window that a PERSON closed clears that memory (see createWindow),
//     because closing a window is not reloading it: the next one is a fresh
//     start and must land on the welcome screen.
//   - the whole process restarted ("Reload All Code"), and memory is gone —
//     relaunchApp left the path in a file. Consumed on read, so a later cold
//     start doesn't silently skip the welcome screen.
// The project the renderer will pick up, without consuming it: what the boot channel seeds the first render with and
// what the early dev-server start works on. `project:pending` below is the consuming read.
function peekPendingProject(): string | undefined {
  if (pendingProject && fs.existsSync(pendingProject)) {
    return pendingProject;
  }
  if (!isDev) {
    return undefined;
  }
  if (openProjectRoot && fs.existsSync(openProjectRoot)) {
    return openProjectRoot;
  }
  try {
    const input: unknown = JSON.parse(readSource(reopenFile()));
    const reopenPath = parseOptionalString(toRecord(input)?.['path']) || undefined;
    return reopenPath && fs.existsSync(reopenPath) ? reopenPath : undefined;
  } catch {
    return undefined;
  }
}

ipcMain.handle('project:pending', () => {
  const found = peekPendingProject();
  pendingProject = undefined;
  try {
    // Consumed on read, so a later cold start doesn't silently skip the welcome screen.
    fs.rmSync(reopenFile(), { force: true });
  } catch {
    /* non-fatal */
  }
  return found;
});

// Native clipboard actions on the focused element, requested by the renderer
// when a menu Copy/Paste lands while a text field has focus.
ipcMain.handle('native:copy', () => {
  mainWindow?.webContents.copy();
  return { ok: true as const };
});
ipcMain.handle('native:paste', () => {
  mainWindow?.webContents.paste();
  return { ok: true as const };
});
// Undo INSIDE a field. ⌘Z is a menu accelerator, so the key never reaches the
// page and a text field's own undo never runs — this is the app handing it
// back when that is what the shortcut meant.
ipcMain.handle('native:undo', () => {
  mainWindow?.webContents.undo();
  return { ok: true as const };
});
ipcMain.handle('native:redo', () => {
  mainWindow?.webContents.redo();
  return { ok: true as const };
});

// How long after the window is on screen the first update check waits.
const UPDATE_CHECK_DELAY_MS = 5_000;

// Runs `task` once the main window is visible: now if it is, else on its first show.
function afterWindowShown(task: () => void): void {
  const window = mainWindow;
  if (window === undefined || window.isDestroyed()) {
    return;
  }
  if (window.isVisible()) {
    setTimeout(task, 0);
  } else {
    window.once('show', () => setTimeout(task, 0));
  }
}

// Electron resolves whenReady once; were it ever refused, there is no window
// to report that to, so the log says it.
app.whenReady().then(
  async () => {
    // Before the menu, which draws the sound item's tick from it.
    markStartup('appReady');
    settings = readSettings();
    markStartup('settingsRead');
    registerAssetProtocol();
    protocol.handle(APP_SCHEME, (request) => serveAppRequest(request.url, openProjectRoot));
    protocol.handle(MODEL_SCHEME, (request) => serveModelRequest(request.url, request.method, whisperRoot(app.getPath('userData'))));
    guardPermissions();
    // The canvas frames the project's own dev server; a site's own no-framing rule must not blank it (previewFraming.ts).
    allowLoopbackFraming(session.defaultSession);
    // The boot path before the window: the snapshot the first render is seeded with, and, for a project the window
    // will open, its dev server, started now so the canvas is not waiting for the renderer to ask (docs/startup.md).
    bootStore = createBootStore(app.getPath('userData'), { now: Date.now, setTimer: setTimeout, clearTimer: (timer) => clearTimeout(timer) }, (projectPath) =>
      fs.existsSync(projectPath),
    );
    registerBootChannels({
      ipcMain: nativeIpcMain,
      store: bootStore,
      pendingProject: peekPendingProject,
      isMainFrame: fromAppWindow,
      onFirstFrame: firstFrame.fire,
    });
    const earlyProject = peekPendingProject();
    if (earlyProject !== undefined) {
      // Same containment the renderer's watch:start would set; the renderer's own call follows and replaces it.
      noteProjectRoot(earlyProject);
      startProjectPreview(devServers, thumbnails, earlyProject).catch((error: unknown) => {
        console.warn('[startup] the early preview start failed; the renderer asks again:', error instanceof Error ? error.message : String(error));
      });
    }
    // The window first: it starts the renderer loading while this process does the rest of its
    // start (language, icon, menu), instead of the renderer waiting for all of it.
    httpCacheCleanup = startHttpCacheCleanup();
    createWindow();
    await refreshMainLocale();
    setApplicationIcon();
    buildMenu();
    markStartup('menuBuilt');
    // Neither belongs to the first frame: the notice is a sheet on the window, which must be on screen
    // first, and the update check is a network call that would compete with the renderer's load.
    afterWindowShown(() => void showUsageNotice());
    afterWindowShown(() => {
      const timer = setTimeout(() => autoUpdates.start(), UPDATE_CHECK_DELAY_MS);
      timer.unref();
    });
    // Version 1.0.22 kept photographs of components in userData; the palette now shows live frames.
    removeLegacyComponentShots(app.getPath('userData')).then(
      (removed) => {
        if (removed !== undefined) {
          console.info(
            `[component-shots] removed the old photograph cache: ${removed.filesRemoved} files, ${removed.foldersRemoved} folders; ${removed.foldersKept} folders kept`,
          );
        }
      },
      (error: unknown) => console.warn('[component-shots] the old photograph cache was not removed:', error instanceof Error ? error.message : String(error)),
    );
    app.on('browser-window-focus', () => {
      if (watcher) {
        noteUsageActivity();
      }
    });
    // Terminals open in the project the app has open — same reach as the asset
    // protocol, which is what `openProjectRoot` already scopes.
    registerTerminalHandlers({ ipcMain: appIpc, send, projectRoot: () => openProjectRoot });
    registerAiSendChannels(appIpc, aiServices.host);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  },
  (error: unknown) => {
    console.error('[app] Electron did not become ready:', error);
  },
);

// Everything a project had running, let go of. The window reloads after this,
// which is the only way to be sure nothing of the last project is still being
// held — a page half-loaded, an undo stack, a watcher, a shell — and none of
// this survives the reload on its own: a pty outlives the window that opened
// it, and the dev server outlives everything.
ipcMain.handle('project:close', async (_event, next) => {
  pendingProject = typeof next === 'string' && next ? next : undefined;
  codeIntel.stop();
  devServers.stop();
  stopAllServices();
  stopAllPreviews();
  cleanupTerminals();
  aiServices.stopAll();
  stopWatchingProject();
  // Nothing is open, so nothing is in reach: the asset protocol and the
  // terminals both scope themselves to this.
  forgetProjectRoot();
  // The window starts over. Done here rather than in the renderer because it
  // is the same act as the teardown above — the renderer holds a page, an undo
  // stack and forty pieces of state that belong to the project just closed, and
  // none of it should be in the window that opens the next one.
  mainWindow?.webContents.reload();
  return { ok: true as const };
});

app.on('window-all-closed', () => {
  // The hidden window a thumbnail is captured in is still a window, and
  // destroying it fires this. That is not the app being closed — and treating
  // it as one killed the dev server (and, off macOS, quit) in the middle of
  // taking a picture.
  if (mainWindow && !mainWindow.isDestroyed()) {
    return;
  }
  devServers.stop();
  // The pty ids are keyed to the window that opened them, so a surviving shell
  // could never be reached again — and on macOS the app stays running.
  cleanupTerminals();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  // A quit waits for the Files editor's unsaved text like a close does; nothing is stopped until it may go on.
  if (fileExplorer.holdClose()) {
    quitAfterSettle = true;
    event.preventDefault();
    return;
  }
  stopWatchingProject();
  devServers.stop();
  stopAllServices();
  stopAllPreviews();
  cleanupTerminals();
  aiServices.stopAll();
  fileExplorer.stopWatching();
  codeIntel.stop();
});

// ---------------------------------------------------------------------------
// The renderer's window: what the main process tells it, and its dialogs
// ---------------------------------------------------------------------------

function send(channel: string, payload?: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

// ---------------------------------------------------------------------------
// Folders from outside the app: the icon, the command line, a second launch (electron/project/folderOpen.ts)
// ---------------------------------------------------------------------------

// A folder with sites inside takes a search to answer, so answers go out one at a time, in the order the folders came.
const answerInTurn = createSerialQueue();
const folderQueue = createFolderOpenQueue((folder) => {
  bringWindowForward();
  answerInTurn(async () => {
    const choice = await folderOpenChoice(folder);
    if (folderQueue.listening()) {
      send('project:folderOpened', choice);
    } else {
      // The page went away while the folder was read: the next one takes it.
      folderQueue.add(folder);
    }
  }).catch((error: unknown) => console.error('[folder-open] the folder could not be read:', folder, error));
});

function receiveFolder(folder: string): void {
  const arrival = folderQueue.add(folder);
  if (arrival === 'full') {
    console.warn('[folder-open] too many folders are waiting for the window; this one was not opened:', folder);
  }
  if (arrival === 'delivered') {
    return;
  }
  // Held for the page to take as it mounts. macOS keeps the app running with no window: make one for it.
  if (app.isReady()) {
    if (mainWindow === undefined || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      bringWindowForward();
    }
  }
}

function bringWindowForward(): void {
  const window = mainWindow;
  if (window === undefined || window.isDestroyed()) {
    return;
  }
  if (window.isMinimized()) {
    window.restore();
  }
  window.focus();
}

// A drop on the Dock icon, before the app is ready when the drop launched it. Default prevented, so macOS
// knows the app took the folder.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  receiveFolder(filePath);
});
app.on('second-instance', (_event, argv, workingDirectory) => {
  bringWindowForward();
  for (const folder of launchFolderArguments(argv, { skip: 1, workingDirectory })) {
    receiveFolder(folder);
  }
  // A `stacki://` link on Windows and Linux arrives as an argument of the launch it started (deepLinkInstall.ts).
  for (const link of deepLinkArguments(argv, 1)) {
    deepLinks.receive(link);
  }
});
// This launch's own arguments: Electron and the app's folder lead them in development, the program alone packaged.
for (const folder of launchFolderArguments(process.argv, { skip: process.defaultApp ? 2 : 1, workingDirectory: process.cwd() })) {
  receiveFolder(folder);
}
ipcMain.handle('project:takeOpenedFolders', () => {
  const folders = folderQueue.take();
  return answerInTurn(() => Promise.all(folders.map((folder) => folderOpenChoice(folder))));
});

function showMessageBox(parent: Window | undefined, options: MessageBoxOptions) {
  return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
}
function showOpenDialog(options: OpenDialogOptions) {
  return mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options);
}

// ---------------------------------------------------------------------------
// Settings
//
// One file, read once at startup and written on every change. Only the app's
// own preferences live here — anything about a project belongs to the project.
// ---------------------------------------------------------------------------

// Sound is off. An editor that makes a noise the first time somebody touches it
// is an editor they turn off, so it is asked for rather than opted out of.
const SETTINGS_DEFAULTS: AppSettings = {
  sound: false,
  usageCountsEnabled: true,
  usageNoticeVersion: 0,
  appsPersonHidden: false,
  aiAskBeforeTrust: false,
  // On: the change ledger's snapshots are what the AI panel's Changes cards are made of, and what people had before this setting.
  aiTrackChanges: true,
  // Off: an AI edit is applied the moment it is made and shows "Applied" with Undo; on, the person Keeps or Undoes each file.
  aiReviewChanges: false,
  // On: CSS in code editors shows variables, easings, shadows, gradients and clip-paths as chips that open their editors.
  codeChips: true,
  // Off: the server status dot shows only while the preview starts slowly or has stopped.
  showServerStatus: false,
  // On: a save from a code editor is formatted first by the project's Prettier, so a project with a formatter gets it without
  // anyone finding a setting; a project without one saves as written either way.
  formatOnSave: true,
  localePreference: LOCALE_PREFERENCE_DEFAULT,
  httpCacheCleanupVersion: 0,
};
let settings: AppSettings = { ...SETTINGS_DEFAULTS };
let usageCountInFlight: AbortController | undefined;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  if (!fs.existsSync(settingsFile())) {
    return { ...SETTINGS_DEFAULTS };
  }
  try {
    const input: unknown = JSON.parse(readSource(settingsFile()));
    return parseSettings(input);
  } catch {
    // A damaged preference file must never silently re-enable usage counts.
    return { ...SETTINGS_DEFAULTS, usageCountsEnabled: false };
  }
}

/** The settings with the percentage set, or removed for the agent's default (an exact optional property is absent, never undefined). */
function withAutoCompactPercent(current: AppSettings, percent: number | undefined): AppSettings {
  const kept = Object.fromEntries(Object.entries(current).filter(([key]) => key !== 'aiAutoCompactPercent'));
  return parseSettings(percent === undefined ? kept : { ...kept, aiAutoCompactPercent: percent });
}

function writeSettings(): boolean {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

// Preferences apply immediately; replies distinguish session changes from saved ones.
const publicSettings = () => ({
  sound: settings.sound,
  usageCountsEnabled: settings.usageCountsEnabled,
  appsPersonHidden: settings.appsPersonHidden,
  aiAskBeforeTrust: settings.aiAskBeforeTrust,
  aiTrackChanges: settings.aiTrackChanges,
  aiReviewChanges: settings.aiReviewChanges,
  codeChips: settings.codeChips,
  showServerStatus: settings.showServerStatus,
  formatOnSave: settings.formatOnSave,
});
ipcMain.handle('settings:get', publicSettings);
ipcMain.handle('settings:set', (_event, { setting, enabled }) => {
  let saved: boolean;
  if (setting === 'sound') {
    settings = { ...settings, sound: enabled };
    saved = writeSettings();
    send('menu:sound', enabled);
  } else if (setting === 'aiAskBeforeTrust') {
    settings = { ...settings, aiAskBeforeTrust: enabled };
    saved = writeSettings();
  } else if (setting === 'aiTrackChanges') {
    settings = { ...settings, aiTrackChanges: enabled };
    saved = writeSettings();
  } else if (setting === 'aiReviewChanges') {
    settings = { ...settings, aiReviewChanges: enabled };
    saved = writeSettings();
  } else if (setting === 'codeChips') {
    settings = { ...settings, codeChips: enabled };
    saved = writeSettings();
  } else if (setting === 'showServerStatus') {
    settings = { ...settings, showServerStatus: enabled };
    saved = writeSettings();
  } else if (setting === 'formatOnSave') {
    settings = { ...settings, formatOnSave: enabled };
    saved = writeSettings();
  } else if (setting === 'appsPersonHidden') {
    settings = { ...settings, appsPersonHidden: enabled };
    saved = writeSettings();
    // Running apps hear what `person.get` answers now.
    send('apps:personChanged', {});
  } else {
    saved = setUsageCountsEnabled(enabled);
  }
  return { ...publicSettings(), saved };
});

function setUsageCountsEnabled(enabled: boolean): boolean {
  if (!enabled) {
    usageCountInFlight?.abort();
  }
  settings = { ...settings, usageCountsEnabled: enabled };
  const saved = writeSettings();
  if (!saved) {
    void showMessageBox(mainWindow, {
      type: 'warning',
      title: translateMain('dialog.privacy.notSaved.title'),
      message: translateMain('dialog.privacy.notSaved.message'),
      detail: translateMain('dialog.privacy.notSaved.detail'),
    });
  }
  if (enabled && watcher) {
    noteUsageActivity();
  }
  return saved;
}

function noteUsageActivity(): void {
  const day = usageDay(new Date());
  if (
    !shouldCountUsage(
      {
        packaged: app.isPackaged,
        enabled: settings.usageCountsEnabled,
        noticeVersion: settings.usageNoticeVersion,
        lastAttemptDay: settings.usageLastAttemptDay,
      },
      day,
    )
  ) {
    return;
  }
  if (usageCountInFlight) {
    return;
  }
  const controller = new AbortController();
  usageCountInFlight = controller;
  // Save the attempt before sending so reopening projects cannot produce
  // duplicate counts if the server accepted a request but its reply was lost.
  settings = { ...settings, usageLastAttemptDay: day };
  if (!writeSettings()) {
    usageCountInFlight = undefined;
    return;
  }
  void sendUsageCount({ signal: controller.signal }, fetch).finally(() => {
    if (usageCountInFlight === controller) {
      usageCountInFlight = undefined;
    }
  });
}

function usageNoticeOptions(): MessageBoxOptions {
  return {
    type: 'info',
    title: translateMain('dialog.usage.title'),
    message: translateMain('dialog.usage.message'),
    detail: translateMain('dialog.usage.detail'),
    buttons: [translateMain('dialog.usage.continue')],
    checkboxLabel: translateMain('dialog.usage.optOut'),
    checkboxChecked: !settings.usageCountsEnabled,
  };
}

async function showUsageNotice(): Promise<void> {
  if (!app.isPackaged || settings.usageNoticeVersion >= USAGE_NOTICE_VERSION) {
    return;
  }
  try {
    const answer = await showMessageBox(mainWindow, usageNoticeOptions());
    settings = {
      ...settings,
      usageCountsEnabled: !answer.checkboxChecked,
      usageNoticeVersion: USAGE_NOTICE_VERSION,
    };
    writeSettings();
    buildMenu();
    if (watcher) {
      noteUsageActivity();
    }
  } catch (error: unknown) {
    // If the notice could not be shown, the version stays old and no count is sent.
    console.warn('Could not show usage notice:', error);
  }
}

// ---------------------------------------------------------------------------
// Recent projects (their pictures: handlers/thumbnails.ts)
// ---------------------------------------------------------------------------

const recentsFile = () => path.join(app.getPath('userData'), 'recents.json');

function readRecents() {
  try {
    const input: unknown = JSON.parse(readSource(recentsFile()));
    return parseRecents(input);
  } catch {
    return [];
  }
}

function writeRecents(list: readonly RecentProject[]) {
  try {
    fs.writeFileSync(recentsFile(), JSON.stringify(list, null, 2), 'utf8');
  } catch {
    /* non-fatal */
  }
}

ipcMain.handle('recents:list', async () => {
  // Drop entries whose folder is gone or no longer looks like an Astro project.
  const list = readRecents().filter((recent) => {
    try {
      return fs.existsSync(recent.path) && isAstroProject(recent.path);
    } catch {
      return false;
    }
  });
  const userData = app.getPath('userData');
  return list.map((recent) => {
    // `stale` compares the picture against the files it was taken from, so a
    // project edited in another editor — or by a teammate, through git — says
    // so on the card instead of showing last month's homepage as if it were
    // today's.
    let stale = true;
    let thumb: string | undefined = undefined;
    try {
      thumb = thumbs.readThumb(userData, recent.path) ?? undefined;
      stale = thumbs.isStale(userData, recent.path);
    } catch {
      /* card renders a placeholder */
    }
    return { ...recent, thumb, stale: !!stale, canRefresh: hasDependencies(recent.path) };
  });
});

ipcMain.handle('recents:add', async (_event, projectPath) => {
  const list = readRecents().filter((recent) => !sameFilesystemPath(recent.path, projectPath));
  list.unshift({
    path: projectPath,
    name: path.basename(projectPath),
    openedAt: Date.now(),
  });
  writeRecents(list.slice(0, 12));
  // The Dock menu's and the taskbar's recent list; picking one comes back as `open-file` on macOS.
  app.addRecentDocument(projectPath);
  return { ok: true as const };
});

ipcMain.handle('recents:remove', async (_event, projectPath) => {
  writeRecents(readRecents().filter((recent) => !sameFilesystemPath(recent.path, projectPath)));
  // The picture and the note about when it was taken both go.
  thumbs.forget(app.getPath('userData'), projectPath);
  return { ok: true as const };
});

// ---------------------------------------------------------------------------
// File watching — reflect external edits back into the app
// ---------------------------------------------------------------------------

let watcher: ReturnType<typeof watchProject> | undefined;
// The Instructions panel's own watcher: root and dot-folder Markdown the source watcher never sees.
let instructionsWatcher: ReturnType<typeof watchInstructions> | undefined;
// The configs, lockfiles and install markers a running dev server never loads (preview/restartWatcher.ts).
let restartWatcher: ReturnType<typeof watchRestartTriggers> | undefined;
// Stacki's own installs hold the preview's restart back until they end (preview/installActivity.ts).
setInstallActivityListener((change) => send('dev:projectChange', change));

// A compile error replaces the site with the dev server's own error screen, and
// that screen carries no HMR client — so when the mistake is fixed, nothing in
// the preview hears about it and it sits on the error until someone presses
// refresh. The app's own writes are deliberately invisible to the watcher
// below, so this is the one place that sees every one of them: say that the
// site may have changed, and let the renderer go and ask (see `dev:probe`).
// `external` — the change came from outside the app: an editor, a script, a
// git checkout. The canvas hears about the app's own writes through the dev
// server's HMR socket and patches itself; an outside change reaches it the
// same way, when that socket is still listening. This flag is what lets the
// app tell the canvas directly as well, so a socket that has gone quiet is no
// longer the difference between seeing your edit and pressing refresh.
let pageChangeTimer: ReturnType<typeof setTimeout> | undefined;
let pageChangeExternal = false;
function notePageMayHaveChanged(external = false) {
  pageChangeExternal = pageChangeExternal || external;
  clearTimeout(pageChangeTimer);
  pageChangeTimer = setTimeout(() => {
    const wasExternal = pageChangeExternal;
    pageChangeExternal = false;
    send('page:maybe-changed', { external: wasExternal });
  }, 200);
}

// The app changed a project file: its own text write (through the file's
// actor), or a move, rename or delete. The canvas may need to hear of it.
function noteAppWrite(file?: string): void {
  notePageMayHaveChanged();
  if (file !== undefined) {
    devServers.touch(file);
  }
}

// The main process's document actors (plan §2 layer 2): from step 5 every
// write of project text goes through them (documentWrites.ts). Telemetry (plan
// §9a) is one structured line per outcome on stdout, with hashed paths.
installDocumentHost({
  documents: createNodeDocumentActors({
    log: (line) => console.info(line),
    schedule: (task) => setImmediate(task),
    created: (file) => watcher?.created(file),
  }),
  noteWrite: noteAppWrite,
});
const documents = documentHost().documents;

// Whether a watcher event is the app hearing its own write come back (plan
// §11.9): the file holds exactly the bytes its actor last wrote. That is a
// question about bytes, never about elapsed time — an editor's save a moment
// after the app's holds other bytes, and is heard. A save's temporary file and
// its lock file (atomicWrite.ts) are the app's own too: they exist only while
// the actor writes. A move, rename or delete is heard like an outside change;
// the one read each listener then makes finds what the app already has.
const isSelfWrite = (full: string): boolean => {
  if (isAtomicTemporary(full)) {
    return true;
  }
  return documents.echoes(path.resolve(full));
};

ipcMain.handle('watch:start', async (_event, projectPath) => {
  stopWatchingProject();
  noteProjectRoot(projectPath);
  if (!fs.existsSync(path.join(projectPath, 'src'))) {
    return { ok: false as const };
  }
  watcher = watchProject({
    projectPath,
    send,
    isSelfWrite,
    noteExternalChange: (changed) => documents.noteExternalChange(changed),
    notePageMayHaveChanged,
    scheduleThumb: (projectPath, delayMs) => thumbnails.schedule(projectPath, delayMs),
    mediaPattern: MEDIA_EXT,
  });
  try {
    instructionsWatcher = watchInstructions({
      projectPath,
      send,
      isSelfWrite,
      noteExternalChange: (changed) => documents.noteExternalChange(changed),
    });
  } catch (error: unknown) {
    // Without it the panel still lists on open and on focus; the editor keeps working.
    console.warn(`Instructions watcher unavailable: ${String(error)}`);
  }
  // Without it the preview is not restarted after a config or package change; Restart preview still is. A package
  // change also re-reads the content config (an install run in Stacki's terminal is picked up with no reload).
  restartWatcher = watchRestartTriggers({ projectPath: fs.realpathSync(projectPath), send: dependencyAwareSend(send, projectPath) });
  // An open (View › Reload Stacki included) reads the packages as they are now, never what a reader held before.
  stopService(projectPath);
  noteUsageActivity();
  return { ok: true as const };
});

function stopWatchingProject() {
  watcher?.close();
  watcher = undefined;
  instructionsWatcher?.close();
  instructionsWatcher = undefined;
  restartWatcher?.close();
  restartWatcher = undefined;
  clearTimeout(pageChangeTimer);
  pageChangeTimer = undefined;
  pageChangeExternal = false;
  thumbnails.stop();
  documents.clear();
}

// ---------------------------------------------------------------------------
// IPC handler modules
//
// Each module registers its channels with what it uses of this file, a Pick
// of one host (handlers/mainHost.ts). Registration runs when this file loads,
// before the window can invoke anything.
// ---------------------------------------------------------------------------

const host: MainHost = {
  ipcMain,
  assertInProject,
  clipboard,
  documents,
  noteAppWrite,
  noteProjectRoot,
  openProject: () => openProjectRoot,
  readTrailingSlash: (projectPath) => devServers.readTrailingSlash(projectPath),
  send,
  shell,
  showOpenDialog,
};
registerAssetHandlers(host);
// The AI chat panel: its agents start on a prompt, never at load.
const aiServices = registerAiHandlers(host, {
  userData: () => app.getPath('userData'),
  version: () => app.getVersion(),
  claudeBilling,
  askBeforeTrust: () => settings.aiAskBeforeTrust,
  trackChanges: () => settings.aiTrackChanges,
  autoCompact: {
    get: () => settings.aiAutoCompactPercent,
    set: (percent) => {
      settings = withAutoCompactPercent(settings, percent);
      return writeSettings();
    },
  },
  isForeground: () => mainWindow !== undefined && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized(),
  thumbnail: attachmentThumbnail,
});
registerAuditHandlers(host, { openMeasureWindow: (options) => new BrowserWindow(options) });
registerCmsHandlers(host);
registerCmsConstantHandlers(host);
registerDynamicComponentHandlers(host);
registerComponentHandlers(host);
registerStyleMoveHandlers(
  host,
  new StyleMoveJournals(
    () => app.getPath('userData'),
    (projectRoot) => projectFoldersFor(projectRoot, 'components'),
  ),
);
registerContentHandlers(host, {
  restartForNewContentConfig: (devUrl) => devServers.restartForNewContentConfig(devUrl),
  dependenciesInstalling: (projectPath) => dependencyInstalls()?.output(projectPath).running === true,
  sheetFetch: safeFetch,
  devUrlOf: (projectPath) => {
    const server = devServers.current();
    return server !== undefined && server.external !== true && sameFilesystemPath(server.projectPath, projectPath) ? server.url : undefined;
  },
  feedNetwork: (projectPath) =>
    desktopFeedNetwork(() => {
      const server = devServers.current();
      return server !== undefined && server.external !== true && sameFilesystemPath(server.projectPath, projectPath) ? server.url : undefined;
    }),
});
registerCssVariableHandlers(host);
registerBreakpointSyncHandlers(host);
registerGitHandlers(host);
registerGitRepositoryHandlers(host);
registerImageConversionHandler(host);
registerPageHandlers(host, { current: () => devServers.current(), restart: (projectPath) => devServers.restartForNewIntegration(projectPath) });
registerDesignModeHandlers(host, { appDataRoot: app.getPath('userData'), onQuit: (listener) => app.on('will-quit', listener), platform: process.platform }); // Design mode (experimental): docs/design-mode/REMOVE.md
registerPageTemplateHandlers(
  host,
  {
    restartForNewContentConfig: (devUrl) => devServers.restartForNewContentConfig(devUrl),
    restartForProjectEnv: (projectPath) => devServers.restartForProjectEnv(projectPath),
  },
  cmsConnections,
);
registerPreviewHandlers(host);
registerProjectHandlers(host);
registerDependencyHandlers(host);
registerGitHubStartHandlers(host);
registerProjectMetadataHandlers(host);
registerInstructionHandlers(host);
registerAgentHandlers(host);
registerSecretsHandlers(host);
registerRestSourceHandlers(host, (projectPath) => {
  const server = devServers.current();
  return server !== undefined && path.resolve(server.projectPath) === path.resolve(projectPath) ? server.url : undefined;
});
registerMcpHandlers(host);
registerSeoHandlers(host, { devServer: () => devServers.current() });
registerFontHandlers(host, desktopFontServices(utilityProcess, app.getPath('userData')));
registerRedirectsHandlers(host);
registerConfigOptionsHandlers(host);
registerSettingTraceHandlers(host);
registerPackagesHandlers(host, { userData: () => app.getPath('userData') });
registerPublishHandlers(host, deployLinks);
registerCmsConnectionHandlers(host, cmsConnections, new SanityLogin(cmsConnections));
registerMediaHostingHandlers(host, mediaConnections);
// App settings' secrets are sealed by the operating system too, in a folder of
// the user data, never in the project (electron/project/appSettingsStore.ts).
registerAppsHandlers(host, {
  build: app.isPackaged ? 'release' : 'development',
  localStorageDirectory: (project) => desktopLocalStorageDirectory(app.getPath('userData'), project),
  openBrowser: (url) => shell.openExternal(url),
  version: () => app.getVersion(),
  vault: {
    directory: () => path.join(app.getPath('userData'), 'app-secrets'),
    seal: {
      refusal: () => (safeStorage.isEncryptionAvailable() ? undefined : 'This computer cannot encrypt secrets, so Stacki will not keep them.'),
      seal: (value) => safeStorage.encryptString(value).toString('base64'),
      open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
    },
  },
});
registerStudioHandlers(host, app.isPackaged ? { kind: 'packaged' } : { kind: 'development', appPath: app.getAppPath() }, () => app.getVersion());
registerProjectScanHandlers(host);
registerStyleSourceHandlers(host);
registerAppPageFilesHandlers(host);
registerSelectorHandlers(host);
registerRoleHandlers(host, githubIdentity);
registerAppDataHandlers(host, {
  userData: () => app.getPath('userData'),
  identity: githubIdentity,
  personHidden: () => settings.appsPersonHidden,
  version: () => app.getVersion(),
});
registerDevServerHandlers({ ipcMain, devServers, thumbnails });
registerThumbnailHandlers({ ipcMain, thumbnails, userDataPath: () => app.getPath('userData') });
// Dictation's model lives in the app data folder, never in a project; the download runs only when the person agreed to it.
// The Files panel. Its guard holds a close or quit while the editor has unsaved text; once the renderer settles it,
// the window closes, or the app quits when a quit asked.
let quitAfterSettle = false;
const fileExplorer = registerFileExplorerHandlers(host, {
  closeAfterSettle: () => {
    if (quitAfterSettle) {
      app.quit();
      return;
    }
    mainWindow?.close();
  },
  keepOpen: () => {
    quitAfterSettle = false;
  },
});
// The code editor's intelligence: a separate process, started by the first question about a code file. Formatting with
// the project's Prettier starts its own short-lived process per request.
const codeIntel = registerCodeIntelHandlers(host, { spawn: () => intelligenceProcess(utilityProcess), utility: utilityProcess });
// The project's formatter and Prettier's Astro support (docs/formatting.md); formatting itself is `code:format`.
registerFormattingHandlers(host);
// The audits the project keeps in its own ESLint, Stylelint and Lighthouse CI (docs/lint-audits.md).
registerLintAuditsHandlers(host);
registerDictationHandlers(host, { root: () => whisperRoot(app.getPath('userData')), fetch: (url, init) => fetch(url, init) });

// ---------------------------------------------------------------------------
// `stacki://` links (docs/deep-links.md, electron/project/deepLink/). Wired last: `open-url` is heard from here on,
// which is still before the app is ready, so a link that launched the app is not missed. A link only ever shows the
// app's confirmation dialog; nothing is downloaded or opened before the person says Open.
// ---------------------------------------------------------------------------

const deepLinks = createDeepLinkService({
  now: Date.now,
  send: (message) => send('deepLink:message', message),
  showWindow: () => {
    // Before ready, the window the app is about to make shows the dialog. macOS keeps running with no window: make one.
    if (!app.isReady()) {
      return;
    }
    if (mainWindow === undefined || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      bringWindowForward();
    }
  },
  recentProjects: () => readRecents().map((recent) => recent.path),
  remoteOf: async (folder) => {
    try {
      return (await git(folder, ['config', '--get', 'remote.origin.url'], { timeout: 5_000 })).stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  },
  projectsRoot: () => path.join(app.getPath('documents'), 'Stacki'), // i18n-ignore: the product's folder name.
  exists: (target) => fs.existsSync(target),
  folderChoice: (folder) => folderOpenChoice(folder),
  newId: () => randomBytes(16).toString('hex'),
  makeFolder: (target) => fs.mkdirSync(target, { recursive: true }),
  realpath: (target) => fs.realpathSync.native(target),
  isDirectory: (target) => fs.statSync(target).isDirectory(),
  runGit: (cwd, args, options) => git(cwd, args, options),
  transport: PRODUCTION_TRANSPORT,
  environment: () => process.env,
  log: (message) => console.warn(message),
});
registerDeepLinkHandlers(host, deepLinks, (projectPath, args) => git(projectPath, args, { timeout: 5_000 }));
installDeepLinks(
  app,
  deepLinkRun,
  { argv: process.argv, skip: process.defaultApp ? 2 : 1 },
  (raw) => deepLinks.receive(raw),
  (message) => console.warn(message),
);
