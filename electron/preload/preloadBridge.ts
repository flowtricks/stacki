// The app's API on window.avb: every call the renderer makes to the main
// process, exposed to the app's own frame only — a previewed site never sees
// it. Each section returns its part of the API; exposeBridge joins them, and
// `satisfies PreloadBridge` holds the whole to the shared contract.
import type { PreloadBridge } from '../../shared/ipc/preloadApi';
import type { IpcChannel, IpcPayloads } from '../../shared/ipc/ipcPayloads';
import { contextBridge, ipcRenderer, webUtils } from 'electron';

// Types erase here: sandboxed preload cannot require arbitrary local modules.
// Main parses every payload before it reaches a handler.
const invoke =
  <K extends IpcChannel>(channel: K) =>
  (...args: undefined extends IpcPayloads[K] ? [payload?: IpcPayloads[K]] : [payload: IpcPayloads[K]]): Promise<unknown> =>
    ipcRenderer.invoke(channel, args[0]);

// The boot path (electron/boot/bootChannels.ts): the seed for the first render, read synchronously here so it is
// already in the page before any script runs, a save for the snapshot, and the report that the real shell painted.
// The seed stays `unknown` until src/lib/bootSeed.ts parses it.
function exposeBoot(): void {
  const seed: unknown = ipcRenderer.sendSync('boot:read');
  contextBridge.exposeInMainWorld('stackiBoot', {
    seed,
    save: (text: string): void => ipcRenderer.send('boot:save', text),
    firstFrame: (): void => ipcRenderer.send('boot:first-frame'),
  });
}

export function exposeBridge(): void {
  exposeBoot();
  contextBridge.exposeInMainWorld('avb', {
    ...projectBridge(),
    ...cmsBridge(),
    ...dataBridge(),
    ...pageBridge(),
    ...terminalBridge(),
    ...aiBridge(),
    ...eventBridge(),
  } satisfies PreloadBridge);
}

// CMS connections and the CMS panel's connected-CMS calls.
function cmsBridge() {
  return {
    cmsConnections: invoke('cmsConnections:list'),
    saveCmsConnection: invoke('cmsConnections:save'),
    removeCmsConnection: invoke('cmsConnections:remove'),
    checkCmsConnection: invoke('cmsConnections:check'),
    sanityLogin: invoke('cmsConnections:sanityLogin'),
    sanitySite: invoke('cmsConnections:sanitySite'),
    remoteCollections: invoke('cmsRemote:collections'),
    remoteDocuments: invoke('cmsRemote:documents'),
    remoteDocument: invoke('cmsRemote:document'),
    remoteTemplate: invoke('cmsRemote:template'),
    writeRemoteDocument: invoke('cmsRemote:write'),
    remoteReferenceOptions: invoke('cmsRemote:references'),
    actOnRemoteDocument: invoke('cmsRemote:act'),
    remoteHistory: invoke('cmsRemote:history'),
    restoreRemoteRevision: invoke('cmsRemote:restore'),
    uploadRemoteAsset: invoke('cmsRemote:upload'),
    linkPreview: invoke('cmsRemote:linkPreview'),
    createRemoteDocument: invoke('cmsRemote:create'),
    deleteRemoteDocuments: invoke('cmsRemote:delete'),
    moveRemoteDocument: invoke('cmsRemote:move'),
    listApps: invoke('apps:list'),
    pickAppFile: invoke('apps:pickFile'),
    stageGitHubApp: invoke('apps:stageGitHub'),
    appRepositories: invoke('apps:githubRepositories'),
    appReleases: invoke('apps:githubReleases'),
    commitApp: invoke('apps:commit'),
    discardApp: invoke('apps:discard'),
    uninstallApp: invoke('apps:uninstall'),
    checkAppUpdates: invoke('apps:checkUpdates'),
    applyAppUpdate: invoke('apps:applyUpdate'),
    appFolders: invoke('apps:folders'),
    revealAppFolder: invoke('apps:revealFolder'),
    appMarketplace: invoke('apps:marketplace'),
    installMarketplaceApp: invoke('apps:installMarketplace'),
    setAppAutoUpdate: invoke('apps:setAutoUpdate'),
    appRepositoryVisibility: invoke('apps:repositoryVisibility'),
    scanAppSecrets: invoke('apps:scanSecrets'),
    appRepositoryStatus: invoke('apps:repositoryStatus'),
    makeAppRepositoryPublic: invoke('apps:makePublic'),
    addAppLicense: invoke('apps:addLicense'),
    shareApp: invoke('apps:share'),
    switchAppSource: invoke('apps:switchSource'),
    checkMarketplaceApp: invoke('apps:checkMarketplace'),
    submitMarketplaceApp: invoke('apps:submitMarketplace'),
    readAppSettings: invoke('apps:readSettings'),
    writeAppSettings: invoke('apps:writeSettings'),
    appFileStamps: invoke('apps:fileStamps'),
    appStorageGet: invoke('apps:storageGet'),
    appStorageSet: invoke('apps:storageSet'),
    appStorageKeys: invoke('apps:storageKeys'),
    watchAppStorage: invoke('apps:storageWatch'),
    appPerson: invoke('apps:person'),
    appPeople: invoke('apps:people'),
    appHostVersion: invoke('apps:hostVersion'),
    appCanvasSnapshot: invoke('apps:canvasSnapshot'),
    appFiles: invoke('apps:files'),
    connectAppAuth: invoke('apps:authConnect'),
    appAuthStatus: invoke('apps:authStatus'),
    appAuthToken: invoke('apps:authToken'),
    disconnectAppAuth: invoke('apps:authDisconnect'),
    appNetFetch: invoke('apps:netFetch'),
    mediaConnections: invoke('mediaHosting:connections'),
    saveMediaConnection: invoke('mediaHosting:save'),
    removeMediaConnection: invoke('mediaHosting:remove'),
    discoverMediaAccounts: invoke('mediaHosting:discover'),
    connectMediaAccount: invoke('mediaHosting:connectAccount'),
    listHostedMedia: invoke('mediaHosting:list'),
    startVideoUpload: invoke('mediaHosting:videoUpload'),
    pickUploadHostedMedia: invoke('mediaHosting:pickUpload'),
    uploadHostedMedia: invoke('mediaHosting:upload'),
    createHostedFolder: invoke('mediaHosting:createFolder'),
    renameHostedMedia: invoke('mediaHosting:rename'),
    deleteHostedMedia: invoke('mediaHosting:delete'),
    reorderHostedMedia: invoke('mediaHosting:reorder'),
    replaceHostedMedia: invoke('mediaHosting:replace'),
    replaceAsset: invoke('assets:replace'),
  };
}

// The project, its assets and files, and the canvas selection.
function projectBridge() {
  return {
    platform: process.platform,
    createDefaultsCanvas: invoke('project:createDefaultsCanvas'),
    removeDefaultsCanvas: invoke('project:removeDefaultsCanvas'),

    publishStart: invoke('publish:start'),
    publishState: invoke('publish:state'),
    publishAvailability: invoke('publish:availability'),
    publishedSiteURL: invoke('publish:siteURL'),
    publishingRepositories: invoke('publish:repository'),
    discoverPublishing: invoke('publish:discover'),
    publishingAccount: invoke('publish:account'),
    setUpPublishWorker: invoke('publish:workerSetup'),
    createNetlifySite: invoke('publish:netlifySite'),
    publishingCustomHost: invoke('publish:custom'),
    listInstructions: invoke('instructions:list'),
    readInstruction: invoke('instructions:read'),
    writeInstruction: invoke('instructions:write'),
    createInstruction: invoke('instructions:create'),
    createInstructionFolder: invoke('instructions:createFolder'),
    revealInstruction: invoke('instructions:reveal'),
    listAgents: invoke('agents:list'),
    saveAgent: invoke('agents:save'),
    deleteAgent: invoke('agents:delete'),
    projectMetadata: invoke('project:metadata'),
    writeProjectMetadata: invoke('project:writeMetadata'),
    pickProjectFolder: invoke('project:pickFolder'),
    rolesIdentity: invoke('roles:identity'),
    githubSearchUsers: invoke('github:searchUsers'),
    studioStatus: invoke('studio:status'),
    installStudio: invoke('studio:install'),
    setStudioAuth: invoke('studio:setAuth'),
    upgradeStudio: invoke('studio:upgrade'),
    studioUpgradeCheck: invoke('studio:upgradeCheck'),
    restoreStudio: invoke('studio:restore'),

    // Project:
    createAstroProject: invoke('project:createAstro'),
    parentDialog: invoke('project:parentDialog'),
    openSiteDialog: invoke('project:openSiteDialog'),
    checkAstroCopy: invoke('project:checkAstroCopy'),
    createAstroCopy: invoke('project:createAstroCopy'),
    inspectFolder: invoke('project:inspectFolder'),
    takeOpenedFolders: invoke('project:takeOpenedFolders'),
    takeDeepLinks: invoke('deepLink:take'),
    answerDeepLink: invoke('deepLink:answer'),
    projectOpenLink: invoke('deepLink:projectLink'),
    designSession: invoke('design:session'), // Design mode (experimental): docs/design-mode/REMOVE.md
    createStarter: invoke('project:createStarter'),
    scanProject: invoke('project:scan'),
    listProjectClasses: invoke('project:classes'),
    watchProject: invoke('watch:start'),

    // Assets (public/)
    listAssets: invoke('assets:list'),
    pickUploadAssets: invoke('assets:pickUpload'),
    uploadAssets: invoke('assets:upload'),
    importPastedImages: invoke('assets:importPasted'),
    moveAsset: invoke('assets:move'),
    convertAsset: invoke('assets:convert'),
    renameAsset: invoke('assets:rename'),
    deleteAsset: invoke('assets:delete'),
    mkdirAssets: invoke('assets:mkdir'),
    readAssetText: invoke('assets:readText'),
    writeAssetText: invoke('assets:writeText'),
    // The source file an imported symbol is defined in — data files, consts,
    // anything the page pulls values from.
    readSymbolSource: invoke('src:readSymbol'),
    resolveSourcePath: invoke('src:resolvePath'),
    assetDimensions: invoke('assets:dimensions'),
    readSourceText: invoke('src:readText'),
    writeSourceText: invoke('src:writeText'),
    // OS drag-and-drop: resolve a DOM File to its filesystem path.
    getFilePath: (file: File) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        // Ourselves before Electron 29: the file carried its path as a
        // non-standard property that the shipped typings never declare.
        return 'path' in file && typeof file['path'] === 'string' ? file['path'] : undefined;
      }
    },
    onAssetsChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('assets:changed', listener);
      return () => ipcRenderer.removeListener('assets:changed', listener);
    },

    // ⇧⌘C — the canvas selection as file:line pointers, for an AI chat.
    copySelection: invoke('selection:copy'),
  } satisfies Partial<PreloadBridge>;
}

// The CMS, the CSS variables and the recent projects.
function dataBridge() {
  return {
    // CMS (JSON data under src/)
    listCms: invoke('cms:list'),
    readCms: invoke('cms:read'),
    writeCms: invoke('cms:write'),
    createCms: invoke('cms:create'),
    deleteCms: invoke('cms:delete'),
    cmsUsage: invoke('cms:usage'),
    cmsAssetRef: invoke('cms:assetRef'),
    cmsConstants: invoke('cms:constants'),
    editCmsConstants: invoke('cms:editConstants'),
    resolveImport: invoke('project:resolveImport'),
    cmsMeta: invoke('cms:meta'),
    contentConfig: invoke('content:config'),
    // Variables (CSS custom properties)
    cssVariables: invoke('css:variables'),
    setCssVariable: invoke('css:setVariable'),
    moveCssVariables: invoke('css:moveVariables'),
    addCssVariables: invoke('css:addVariables'),
    renameCssVariables: invoke('css:renameVariables'),
    scanBreakpointSync: invoke('breakpointSync:scan'),
    scanBreakpointUsage: invoke('breakpointSync:usage'),
    applyBreakpointSync: invoke('breakpointSync:apply'),
    restoreBreakpointSync: invoke('breakpointSync:restore'),
    setCssSectionTitle: invoke('css:setSectionTitle'),
    removeCssSection: invoke('css:removeSection'),
    addCssSection: invoke('css:addSection'),
    moveCssHeading: invoke('css:moveHeading'),
    onCssChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('css:changed', listener);
      return () => ipcRenderer.removeListener('css:changed', listener);
    },

    contentCollections: invoke('content:collections'),
    contentEntries: invoke('content:entries'),
    writeContentEntry: invoke('content:writeEntry'),
    validateContentEntry: invoke('content:validate'),
    contentTargets: invoke('content:targets'),
    contentRenamePlan: invoke('content:renamePlan'),
    renameContentEntry: invoke('content:rename'),
    contentRemoteRead: invoke('content:remoteRead'),
    contentRemoteEdit: invoke('content:remoteEdit'),
    restSourceRequest: invoke('cmsRest:request'),
    setCmsMeta: invoke('cms:setMeta'),
    onCmsChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('cms:changed', listener);
      return () => ipcRenderer.removeListener('cms:changed', listener);
    },

    // Recent projects:
    listRecents: invoke('recents:list'),
    addRecent: invoke('recents:add'),
    removeRecent: invoke('recents:remove'),
    refreshThumb: invoke('recents:refreshThumb'),
  } satisfies Partial<PreloadBridge>;
}

// Pages, the dev server, the style panel's targets and git.
function pageBridge() {
  return {
    // Pages:
    readPage: invoke('page:read'),
    parsePageSource: invoke('page:parse'),
    editPage: invoke('page:edit'),
    editPageBatch: invoke('page:editBatch'),
    previewPageEdit: invoke('page:previewEdit'),
    createPage: invoke('page:create'),
    createPageTemplate: invoke('pageTemplate:create'),
    planPageTemplate: invoke('pageTemplate:plan'),
    sampleDataSource: invoke('pageTemplate:sample'),
    setProjectEnv: invoke('project:setEnv'),
    listSecrets: invoke('secrets:list'),
    readSecret: invoke('secrets:read'),
    applySecretsChange: invoke('secrets:apply'),
    ignoreSecretsFile: invoke('secrets:ignore'),
    readMcp: invoke('mcp:read'),
    readMcpText: invoke('mcp:readText'),
    revealMcpServer: invoke('mcp:reveal'),
    applyMcpChange: invoke('mcp:apply'),
    saveMcpText: invoke('mcp:saveText'),
    readMcpCodex: invoke('mcp:readCodex'),
    revealMcpCodexServer: invoke('mcp:revealCodex'),
    applyMcpCodexChange: invoke('mcp:applyCodex'),
    deletePage: invoke('page:delete'),
    movePage: invoke('page:move'),
    planPageSettings: invoke('page:planSettings'),
    applyPageSettings: invoke('page:applySettings'),
    revertPageSettings: invoke('page:revertSettings'),
    planRemovePages: invoke('page:planRemoveMany'),
    removePages: invoke('page:removeMany'),
    readPageTemplate: invoke('page:readTemplate'),
    retargetPageTemplate: invoke('page:retargetTemplate'),
    setPageRendering: invoke('page:setRendering'),
    planRenderingAdapter: invoke('page:planAdapter'),
    readSiteHosting: invoke('site:readHosting'),
    planSiteHosting: invoke('site:planHosting'),
    applySiteHosting: invoke('site:applyHosting'),
    readSiteIntegrations: invoke('site:readIntegrations'),
    planSiteIntegration: invoke('site:planIntegration'),
    applySiteIntegration: invoke('site:applyIntegration'),
    addRenderingAdapter: invoke('page:addAdapter'),
    createPageFolder: invoke('pagefolder:create'),
    renamePageFolder: invoke('pagefolder:rename'),
    deletePageFolder: invoke('pagefolder:delete'),
    importPathFor: invoke('page:importPathFor'),
    rebaseImport: invoke('page:rebaseImport'),
    createComponent: invoke('component:create'),
    discardComponent: invoke('component:discard'),
    duplicateComponent: invoke('component:duplicate'),
    planComponentRename: invoke('component:planRename'),
    renameComponent: invoke('component:rename'),
    revertComponentRename: invoke('component:revertRename'),
    planComponentRemoval: invoke('component:planRemove'),
    removeComponent: invoke('component:remove'),
    restoreRemovedComponent: invoke('component:restoreRemoved'),
    componentProperties: invoke('component:properties'),
    editComponentProperties: invoke('component:editProperties'),
    revertComponentProperties: invoke('component:revertProperties'),
    previewPropertyRemoval: invoke('component:previewPropertyRemoval'),
    componentUsage: invoke('component:usage'),
    componentClassUsage: invoke('component:classUsage'),
    recordStyleMove: invoke('styleMove:record'),
    clearStyleMove: invoke('styleMove:clear'),
    pendingStyleMove: invoke('styleMove:pending'),
    resolveStyleMove: invoke('styleMove:resolve'),
    dynamicPaths: invoke('page:dynamicPaths'),
    dynamicComponents: invoke('page:dynamicComponents'),
    emDashProject: invoke('emdash:project'),
    readSeo: invoke('seo:read'),
    changeSeo: invoke('seo:change'),
    setUpSeo: invoke('seo:setUp'),
    revertSeo: invoke('seo:revert'),
    readSeoSource: invoke('seo:readSource'),
    saveSeoSource: invoke('seo:saveSource'),
    readFonts: invoke('fonts:read'),
    inspectFonts: invoke('fonts:inspect'),
    chooseFonts: invoke('fonts:choose'),
    previewFontSetup: invoke('fonts:preview'),
    setUpFont: invoke('fonts:setUp'),
    revertFonts: invoke('fonts:revert'),
    previewFontChange: invoke('fonts:previewChange'),
    changeFont: invoke('fonts:change'),
    recoverFonts: invoke('fonts:recover'),
    fontCatalog: invoke('fonts:catalog'),
    fontPackages: invoke('fonts:packageFonts'),
    previewOnlineFont: invoke('fonts:onlinePreview'),
    fontSample: invoke('fonts:sample'),
    fontCapabilities: invoke('fonts:capabilities'),
    fontFileSample: invoke('fonts:fileSample'),
    readRedirects: invoke('redirects:read'),
    previewRedirects: invoke('redirects:preview'),
    changeRedirects: invoke('redirects:change'),
    revertRedirects: invoke('redirects:revert'),
    readRedirectsSource: invoke('redirects:readSource'),
    saveRedirectsSource: invoke('redirects:saveSource'),
    traceSetting: invoke('trace:read'),
    previewTracedLiteral: invoke('trace:preview'),
    changeTracedLiteral: invoke('trace:change'),
    revertTracedLiteral: invoke('trace:revert'),
    readConfigOptions: invoke('config:read'),
    previewConfigOptions: invoke('config:preview'),
    changeConfigOptions: invoke('config:change'),
    revertConfigOptions: invoke('config:revert'),
    readConfigSource: invoke('config:readSource'),
    saveConfigSource: invoke('config:saveSource'),
    readPackages: invoke('packages:read'),
    consentPackages: invoke('packages:consent'),
    checkPackages: invoke('packages:check'),
    searchPackages: invoke('packages:search'),
    packageDetails: invoke('packages:details'),
    packageFlags: invoke('packages:flags'),
    planPackageChange: invoke('packages:plan'),
    startPackageChange: invoke('packages:start'),
    packageJob: invoke('packages:job'),
    cancelPackageChange: invoke('packages:cancel'),
    readSeoGenerated: invoke('seo:generated'),
    buildSeo: invoke('seo:build'),
    cancelSeoBuild: invoke('seo:cancelBuild'),
    emDashInstallPlan: invoke('emdash:installPlan'),
    emDashInstall: invoke('emdash:install'),
    emDashInstallCancel: invoke('emdash:installCancel'),
    emDashAdminUrl: invoke('emdash:adminUrl'),
    injectedRoutes: invoke('project:injectedRoutes'),
    sampleEntry: invoke('content:sampleEntry'),
    sampleValue: invoke('content:sampleValue'),
    renderAuditPage: invoke('audit:render'),
    measureAuditPage: invoke('audit:measure'),

    // Dev server:
    startDevServer: invoke('dev:start'),
    stopDevServer: invoke('dev:stop'),
    diagnoseDev: invoke('dev:diagnose'),
    inspectDevPage: invoke('dev:inspect'),
    probeDevPage: invoke('dev:probe'),
    devNetwork: invoke('dev:network'),
    setDevNetwork: invoke('dev:setNetwork'),
    restartDevServer: invoke('dev:restartServer'),

    // Style panel targets:
    listStyleFiles: invoke('style:listFiles'),
    listAstroStyleFiles: invoke('style:listAstroStyles'),
    readStyleFile: invoke('style:readFile'),
    writeStyleFile: invoke('style:writeFile'),
    selectorUsage: invoke('style:selectorUsage'),
    removeSelectors: invoke('style:removeSelectors'),
    restoreSelectors: invoke('style:restoreSelectors'),

    // Git:
    gitInfo: invoke('git:info'),
    ghStatus: invoke('git:ghStatus'),
    gitInit: invoke('git:init'),
    gitCheckout: invoke('git:checkout'),
    previewAtCommit: invoke('preview:atCommit'),
    previewStop: invoke('preview:stop'),
    checkPreview: invoke('preview:check'),
    gitLog: invoke('git:log'),
    gitCommitDiff: invoke('git:commitDiff'),
    gitAvatars: invoke('git:avatars'),
    gitAllFiles: invoke('git:allFiles'),
    gitStatus: invoke('git:status'),
    gitWorktrees: invoke('git:worktrees'),
    gitPark: invoke('git:park'),
    gitUnpark: invoke('git:unpark'),
    gitMerge: invoke('git:merge'),
    gitResolveMerge: invoke('git:resolveMerge'),
    gitDeleteBranch: invoke('git:deleteBranch'),
    gitCommit: invoke('git:commit'),
    gitRestoreFile: invoke('git:restoreFile'),
    gitRestoreProject: invoke('git:restoreProject'),
    gitPush: invoke('git:push'),
    gitPull: invoke('git:pull'),
    gitIncoming: invoke('git:incoming'),
    gitRepositories: invoke('git:repositories'),
    gitClone: invoke('git:clone'),
    gitConnect: invoke('git:connect'),
    githubStartStatus: invoke('github:startStatus'),
    githubStartRepositories: invoke('github:startRepositories'),
    githubStartInspect: invoke('github:startInspect'),
    githubStartCreate: invoke('github:startCreate'),
    ensureDependencies: invoke('deps:ensure'),
    retryDependencies: invoke('deps:retry'),
    dependencyOutput: invoke('deps:output'),
    gitPublish: invoke('git:publish'),

    openExternal: invoke('shell:openExternal'),

    // Dev only: the project to reopen after a "Reload All Code" relaunch.
    pendingProject: invoke('project:pending'),
    closeProject: invoke('project:close'),
  } satisfies Partial<PreloadBridge>;
}

// The terminal.
function terminalBridge() {
  return {
    // Terminal (node-pty). Keystrokes and render acks are `send`, not `invoke`:
    // they're high-frequency and one-way, so they shouldn't pay for a round trip.
    startTerminal: invoke('terminal:start'),
    resizeTerminal: invoke('terminal:resize'),
    closeTerminal: invoke('terminal:close'),
    terminalInput: (id: string, data: string) => ipcRenderer.send('terminal:input', { id, data }),
    terminalAck: (id: string, count: number) => ipcRenderer.send('terminal:ack', { id, count }),
    terminalClipboardImage: (bytes: Uint8Array, mime: string) => ipcRenderer.invoke('terminal:clipboardImage', { bytes, mime }),
    onTerminalData: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('terminal:data', listener);
      return () => ipcRenderer.removeListener('terminal:data', listener);
    },
    onTerminalExit: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('terminal:exit', listener);
      return () => ipcRenderer.removeListener('terminal:exit', listener);
    },
    onTerminalProcess: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('terminal:process', listener);
      return () => ipcRenderer.removeListener('terminal:process', listener);
    },
  } satisfies Partial<PreloadBridge>;
}

// What main pushes to the app, and its preferences and menu.
// The AI chat panel. Acks are `send`: they are frequent, one-way flow-control
// signals, as the terminal's are.
function aiBridge() {
  return {
    aiAgents: invoke('ai:agents'),
    aiInstallAgent: invoke('ai:installAgent'),
    aiTrust: invoke('ai:trust'),
    aiPrewarm: invoke('ai:prewarm'),
    aiChats: invoke('ai:chats'),
    aiChatCreate: invoke('ai:chatCreate'),
    aiChatUpdate: invoke('ai:chatUpdate'),
    aiChatDelete: invoke('ai:chatDelete'),
    aiChatRead: invoke('ai:chatRead'),
    aiChatImage: invoke('ai:chatImage'),
    aiPrompt: invoke('ai:prompt'),
    aiSteer: invoke('ai:steer'),
    aiCompact: invoke('ai:compact'),
    aiPinsRead: invoke('ai:pinsRead'),
    aiPinsWrite: invoke('ai:pinsWrite'),
    aiAutoCompactGet: invoke('ai:autoCompactGet'),
    aiAutoCompactSet: invoke('ai:autoCompactSet'),
    aiChatFork: invoke('ai:chatFork'),
    aiExternalSessions: invoke('ai:externalSessions'),
    aiChatImport: invoke('ai:chatImport'),
    aiChatMove: invoke('ai:chatMove'),
    aiSections: invoke('ai:sections'),
    aiDiff: invoke('ai:diff'),
    aiMentions: invoke('ai:mentions'),
    aiScreenshot: invoke('ai:screenshot'),
    aiRecord: invoke('ai:record'),
    aiCancel: invoke('ai:cancel'),
    aiElicitation: invoke('ai:elicitation'),
    aiChatCatchUp: invoke('ai:chatCatchUp'),
    aiPermission: invoke('ai:permission'),
    aiSetOption: invoke('ai:setOption'),
    aiRemember: invoke('ai:remember'),
    aiReview: invoke('ai:review'),
    aiSetup: invoke('ai:setup'),
    aiMcpAuth: invoke('ai:mcpAuth'),
    aiBilling: invoke('ai:billing'),
    onAiMcpAuth: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown): void => callback(data);
      ipcRenderer.on('ai:mcpAuthState', listener);
      return () => ipcRenderer.removeListener('ai:mcpAuthState', listener);
    },
    onAiSetup: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('ai:setupState', listener);
      return () => ipcRenderer.removeListener('ai:setupState', listener);
    },
    aiAck: (chars: number) => ipcRenderer.send('ai:ack', { chars }),
    onAiEvents: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('ai:events', listener);
      return () => ipcRenderer.removeListener('ai:events', listener);
    },
    onAiAgentStatus: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('ai:agentStatus', listener);
      return () => ipcRenderer.removeListener('ai:agentStatus', listener);
    },
  };
}

function eventBridge() {
  return {
    onAppShareProgress: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('apps:shareProgress', listener);
      return () => ipcRenderer.removeListener('apps:shareProgress', listener);
    },
    onAppFoldersChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('apps:foldersChanged', listener);
      return () => ipcRenderer.removeListener('apps:foldersChanged', listener);
    },
    onAppStorageChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('apps:storageChanged', listener);
      return () => ipcRenderer.removeListener('apps:storageChanged', listener);
    },
    onAppAuthChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('apps:authChanged', listener);
      return () => ipcRenderer.removeListener('apps:authChanged', listener);
    },
    onAppPersonChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('apps:personChanged', listener);
      return () => ipcRenderer.removeListener('apps:personChanged', listener);
    },
    onDictationProgress: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dictation:progress', listener);
      return () => ipcRenderer.removeListener('dictation:progress', listener);
    },
    onStudioProgress: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('studio:progress', listener);
      return () => ipcRenderer.removeListener('studio:progress', listener);
    },
    onUpdateState: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('update:state', listener);
      return () => ipcRenderer.removeListener('update:state', listener);
    },
    // Events:
    onPageMaybeChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('page:maybe-changed', listener);
      return () => ipcRenderer.removeListener('page:maybe-changed', listener);
    },
    onDevLog: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:log', listener);
      return () => ipcRenderer.removeListener('dev:log', listener);
    },
    onPreviewFailed: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:preview-failed', listener);
      return () => ipcRenderer.removeListener('dev:preview-failed', listener);
    },
    onDevExit: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:exit', listener);
      return () => ipcRenderer.removeListener('dev:exit', listener);
    },
    onDevRestart: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:restart', listener);
      return () => ipcRenderer.removeListener('dev:restart', listener);
    },
    onDevContentChange: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:contentChange', listener);
      return () => ipcRenderer.removeListener('dev:contentChange', listener);
    },
    onDevProjectChange: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('dev:projectChange', listener);
      return () => ipcRenderer.removeListener('dev:projectChange', listener);
    },
    onProgress: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('progress', listener);
      return () => ipcRenderer.removeListener('progress', listener);
    },
    onDependencyState: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('deps:state', listener);
      return () => ipcRenderer.removeListener('deps:state', listener);
    },
    // Live output from `npm create astro@latest`, shown in the new-project wizard.
    onCreateLog: (callback: (chunk: unknown) => void) => {
      const listener = (_event: unknown, chunk: unknown) => callback(chunk);
      ipcRenderer.on('create:log', listener);
      return () => ipcRenderer.removeListener('create:log', listener);
    },
    // A folder the app's icon, the command line or a second launch handed over (electron/project/folderOpen.ts).
    onFolderOpened: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('project:folderOpened', listener);
      return () => ipcRenderer.removeListener('project:folderOpened', listener);
    },
    // An offer or a notice about a `stacki://` link (electron/project/deepLink/deepLinkService.ts).
    onDeepLink: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('deepLink:message', listener);
      return () => ipcRenderer.removeListener('deepLink:message', listener);
    },
    // Live output of the command that adds EmDash to the open project, shown in its dialog.
    onEmDashInstallLog: (callback: (chunk: unknown) => void) => {
      const listener = (_event: unknown, chunk: unknown) => callback(chunk);
      ipcRenderer.on('emdash:installLog', listener);
      return () => ipcRenderer.removeListener('emdash:installLog', listener);
    },
    onFsChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('fs:changed', listener);
      return () => ipcRenderer.removeListener('fs:changed', listener);
    },
    onInstructionsChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('instructions:changed', listener);
      return () => ipcRenderer.removeListener('instructions:changed', listener);
    },

    // App preferences — read once on load; the menu pushes changes as they happen.
    settings: invoke('settings:get'),
    setPreference: invoke('settings:set'),
    setLocale: invoke('locale:set'),
    setShortcuts: invoke('shortcuts:set'),
    readUpdateState: invoke('update:read'),
    actOnUpdate: invoke('update:act'),

    // Application menu events (macOS menu accelerators never reach the DOM)
    onMenu: (channel: string, callback: (data?: unknown) => void) => {
      // The payload is forwarded: a checkbox item sends its new state, and the
      // items that send nothing simply call back with undefined as before.
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on(`menu:${channel}`, listener);
      return () => ipcRenderer.removeListener(`menu:${channel}`, listener);
    },
    dictationStatus: invoke('dictation:status'),
    dictationDownload: invoke('dictation:download'),
    dictationCancel: invoke('dictation:cancel'),
    dictationRemove: invoke('dictation:remove'),
    dictationReveal: invoke('dictation:reveal'),
    microphoneOpenSettings: invoke('microphone:openSettings'),
    microphoneRequest: invoke('microphone:request'),
    microphoneStatus: invoke('microphone:status'),
    nativeCopy: invoke('native:copy'),
    nativePaste: invoke('native:paste'),
    nativeUndo: invoke('native:undo'),
    nativeRedo: invoke('native:redo'),
    // The Files panel (shared/ipc/fileExplorer.ts).
    codeIntel: invoke('codeIntel:request'),
    codeFormat: invoke('code:format'),
    listFiles: invoke('files:list'),
    readFile: invoke('files:read'),
    writeFile: invoke('files:write'),
    createFileEntry: invoke('files:create'),
    renameFileEntry: invoke('files:rename'),
    transferFileEntries: invoke('files:transfer'),
    trashFileEntries: invoke('files:trash'),
    importFileEntries: invoke('files:import'),
    revealFileEntry: invoke('files:reveal'),
    findFiles: invoke('files:find'),
    watchFiles: invoke('files:watch'),
    fileGitStatus: invoke('files:gitStatus'),
    fileCommittedText: invoke('files:committedText'),
    guardFilesClose: invoke('files:guardClose'),
    allowFilesClose: invoke('files:allowClose'),
    // The project's formatter (shared/ipc/formatting.ts).
    formatInfo: invoke('format:info'),
    addAstroSupport: invoke('format:addAstroSupport'),
    // The project's own lint audits (shared/ipc/lintAuditsChannels.ts).
    lintAuditsStatus: invoke('lintAudits:status'),
    runLintAudits: invoke('lintAudits:run'),
    cancelLintAudits: invoke('lintAudits:cancel'),
    planLintAudits: invoke('lintAudits:plan'),
    applyLintAudits: invoke('lintAudits:apply'),
    revertLintAudits: invoke('lintAudits:revert'),
    onFilesChanged: (callback: (data: unknown) => void) => {
      const listener = (_event: unknown, data: unknown) => callback(data);
      ipcRenderer.on('files:changed', listener);
      return () => ipcRenderer.removeListener('files:changed', listener);
    },
    onFilesCloseRequested: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('files:closeRequested', listener);
      return () => ipcRenderer.removeListener('files:closeRequested', listener);
    },
  } satisfies Partial<PreloadBridge>;
}
