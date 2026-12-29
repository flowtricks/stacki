// The robots.txt and sitemap editors' channels on Desktop. The work is electron/project/seo/seoService.ts;
// this resolves the open project and gives the service Desktop's way of writing and installing. Desktop does
// not enforce project roles (electron/handlers/roleAccess.ts): the person owns the files, so their calls have
// code permission here, and the screens decide what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { DevServer } from '../lib/mainTypes';
import { ensureToolPath, spawnAstroServer } from '../lib/nodeTools';
import { resolveAstroBin } from '../project/projectFiles';
import { loopbackOrigin } from '../project/seo/previewText';
import { DEFAULT_TEMPORARY_ROOT, type SeoBuildSeams } from '../project/seo/seoBuild';
import { writeProjectFile } from '../project/seo/seoFiles';
import { SeoGenerated } from '../project/seo/seoGeneratedService';
import type { GeneratedAccess } from '../project/seo/generatedResult';
import { SEO_LIMITS } from '../../shared/properties/seo/seoLimits';
import { installPackage } from '../project/seo/seoInstall';
import { trackInstall } from '../preview/installActivity';
import { projectFilePort, SeoService } from '../project/seo/seoService';
import { runCreateCommand } from '../project/starter';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite'>;

const DESKTOP_CALLER = { code: true } as const;

// The project's own `astro build`, of a copy of it, into a temporary folder (project/seo/seoBuild.ts).
const BUILD_SEAMS: SeoBuildSeams = {
  temporaryRoot: DEFAULT_TEMPORARY_ROOT,
  start: (site, out, project) => {
    const bin = resolveAstroBin(project);
    if (bin === undefined) {
      return undefined;
    }
    ensureToolPath();
    return spawnAstroServer(site, bin, ['build', '--outDir', out], { ASTRO_TELEMETRY_DISABLED: '1' });
  },
  timeoutMs: SEO_LIMITS.buildMsMax,
};

// The preview as this computer reaches it. Open on the local network it listens on every address, so it is
// asked on 127.0.0.1 at its port: never at the network address, which another device could answer.
function previewOnThisComputer(address: string): string | undefined {
  const own = loopbackOrigin(address);
  if (own !== undefined) {
    return own;
  }
  try {
    const url = new URL(address);
    return url.port === '' ? undefined : loopbackOrigin(`${url.protocol}//127.0.0.1:${url.port}`);
  } catch {
    return undefined;
  }
}

export interface SeoHandlerOptions {
  /** The dev server the canvas shows, while one runs: the only preview a generated file is asked of. */
  readonly devServer: () => DevServer | undefined;
}

export function registerSeoHandlers(host: Host, options: SeoHandlerOptions): void {
  const generated = new SeoGenerated();
  // The running preview is this project's, and on this computer, or it is not asked at all.
  const access = (root: string): GeneratedAccess => {
    const server = options.devServer();
    let origin: string | undefined;
    try {
      origin = server !== undefined && fs.realpathSync(server.projectPath) === root ? previewOnThisComputer(server.url) : undefined;
    } catch {
      origin = undefined;
    }
    return { previewOrigin: origin, ask: {}, canBuild: true };
  };
  const service = new SeoService({
    canSave: () => true,
    port: (root) => ({
      read: projectFilePort(root).read,
      write: (file, text) => {
        writeProjectFile(root, file, text);
        host.noteAppWrite(path.join(root, ...file.split('/')));
        return Promise.resolve();
      },
    }),
    // The one safe installer the Packages screen uses too: scripts blocked, everything put back on failure.
    install: (root, name) =>
      trackInstall(() =>
        installPackage(root, { name, version: undefined }, (program, args, cwd, onLog, options) => {
          // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
          ensureToolPath();
          return runCreateCommand(program, args, cwd, onLog, options);
        }),
      ),
  });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('seo:read', (_event, input) => service.read(root(input.projectPath), input.request));
  host.ipcMain.handle('seo:change', (_event, input) => service.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:setUp', (_event, input) => service.setUp(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:revert', (_event, input) => service.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:readSource', (_event, input) => service.readSource(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:saveSource', (_event, input) => service.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:generated', (_event, input) => {
    const project = root(input.projectPath);
    return generated.read(project, input.request.target, access(project));
  });
  host.ipcMain.handle('seo:build', (_event, input) => {
    const project = root(input.projectPath);
    return generated.build(project, input.request.target, access(project), BUILD_SEAMS);
  });
  host.ipcMain.handle('seo:cancelBuild', (_event, input) => {
    root(input.projectPath);
    generated.cancel();
    return { ok: true as const };
  });
}
