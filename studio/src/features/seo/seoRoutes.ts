// i18n-ignore-file: HTTP API refusals on the Studio server: it has no language, and the editor words each error code itself.
// Hosted Studio's routes for the robots.txt and sitemap editors, over the same service Desktop runs. This is
// where their permissions hold: every request, reads included, needs `panel:searchFiles`; source, config and
// package steps also need `code:edit`, which the service checks against what a request would write. A request
// can only name a structured change, a setup step, an undo step the server recorded, or (with code
// permission) one of the files the server itself listed.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { SeoService } from '../../../vendor/stacki/electron/project/seo/seoService';
import { readGenerated } from '../../../vendor/stacki/electron/project/seo/generatedResult';
import { readSiteModel } from '../../../vendor/stacki/electron/project/seo/siteModel';
import { parseGeneratedRequest } from '../../../vendor/stacki/shared/properties/seo/seoGenerated';
import {
  parseSeoChangeRequest,
  parseSeoReadRequest,
  parseSeoRevertRequest,
  parseSeoSaveRequest,
  parseSeoSetupRequest,
  parseSeoSourceRequest,
} from '../../../vendor/stacki/shared/properties/seo/seoContract';
import { can, type RoleView } from '../../../vendor/stacki/shared/properties/projectRoles';
import type { createRooms } from '../collaboration/rooms';
import { requestRole } from '../roles/serverAccess';
import { roleRefusal } from '../roles/documentAccess';
import { studioCanSave, studioSeoPort } from './seoStudioFiles';

type Rooms = ReturnType<typeof createRooms>;
const PREFIX = '/studio/api/seo';

function respond(response: ServerResponse, status: number, value: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(value));
}

async function post(service: SeoService, root: string, action: string, input: unknown, role: RoleView): Promise<unknown> {
  const caller = { code: can(role, 'code:edit') };
  switch (action) {
    case '/change':
      return service.change(root, parseSeoChangeRequest(input), caller);
    case '/setup':
      return service.setUp(root, parseSeoSetupRequest(input), caller);
    case '/revert':
      return service.revert(root, parseSeoRevertRequest(input), caller);
    case '/source':
      return service.readSource(root, parseSeoSourceRequest(input), caller);
    case '/source/save':
      return service.saveSource(root, parseSeoSaveRequest(input), caller);
    case '/generated':
      // Hosted Studio runs no preview of the site and builds nothing: what can be worked out from the files is shown.
      return readGenerated(readSiteModel(root), parseGeneratedRequest(input).target, { previewOrigin: undefined, ask: {}, canBuild: false });
    default:
      return undefined;
  }
}

export function seoRoutes(root: string, rooms: Rooms) {
  // One service per workspace: it holds the undo steps. It installs nothing: publishing from the browser
  // leaves package.json and astro.config out, so those changes are made in the desktop app.
  const service = new SeoService({ canSave: studioCanSave, port: (project) => studioSeoPort(project, rooms) });
  return async (request: IncomingMessage, response: ServerResponse, pathname: string, readBody: () => Promise<string>): Promise<boolean> => {
    if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) {
      return false;
    }
    const role = await requestRole(root, request);
    if (!can(role, 'panel:searchFiles')) {
      respond(response, 403, { error: roleRefusal(role).message });
      return true;
    }
    const url = new URL(request.url ?? '/', 'http://studio');
    const input: unknown =
      request.method === 'POST' ? JSON.parse(await readBody()) : { target: url.searchParams.get('target'), file: url.searchParams.get('file') ?? undefined };
    const value = await rooms.coordinator.run(async () => {
      // Edits still waiting in a shared room reach the disk before the project is read.
      await rooms.persist();
      if (request.method === 'GET') {
        return pathname === PREFIX ? service.read(root, parseSeoReadRequest(input)) : undefined;
      }
      return request.method === 'POST' ? post(service, root, pathname.slice(PREFIX.length), input, role) : undefined;
    });
    if (value === undefined) {
      respond(response, 404, { error: 'Not found' });
    } else {
      respond(response, 200, value);
    }
    return true;
  };
}
