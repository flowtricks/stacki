// Hosted Studio's door for the robots.txt and sitemap editors (src/lib/seoHost.ts in Desktop's tree): each
// reply is parsed before use, and the person's role decides what the screens offer. The server enforces it.
import { parseGeneratedReply } from '../../../vendor/stacki/shared/properties/seo/seoGenerated';
import {
  parseSeoChanged,
  parseSeoResult,
  parseSeoSourceText,
  parseSeoState,
  type SeoChanged,
  type SeoResult,
} from '../../../vendor/stacki/shared/properties/seo/seoContract';
import { SeoRefusal, type SeoHost, type SeoUndo } from '../../../vendor/stacki/src/lib/seoHost';
import { StudioRequestError } from '../project/responseError';
import { requestSettingsSection } from '../../../vendor/stacki/src/lib/settingsSections';
import { onWindowReturn } from '../../../vendor/stacki/src/lib/windowReturn';
import { request } from '../project/projectClient';

const CHANGED_EVENT = 'studio:source-updated';

function send(path: string, body: unknown): Promise<unknown> {
  return request(`/studio/api/seo${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

async function write(path: string, body: unknown): Promise<SeoResult<SeoChanged>> {
  const result = parseSeoResult(await send(path, body), parseSeoChanged);
  // Other panels showing the project's files read them again.
  if (result.ok && result.value.undo !== undefined) {
    window.dispatchEvent(new Event(CHANGED_EVENT));
  }
  return result;
}

export function studioSeoHost(options: { readonly write: boolean; readonly code: boolean; readonly record: (step: SeoUndo) => void }): SeoHost {
  return {
    project: 'studio',
    write: options.write,
    code: options.code,
    record: options.record,
    read: async ({ target, file }) => {
      const query = new URLSearchParams({ target, ...(file === undefined ? {} : { file }) });
      try {
        return parseSeoState(await request(`/studio/api/seo?${query.toString()}`));
      } catch (error: unknown) {
        // A refusal (a role, the demo) says why in a sentence of its own.
        if (error instanceof StudioRequestError && error.status === 403) {
          throw new SeoRefusal(error.message);
        }
        throw error;
      }
    },
    change: (input) => write('/change', input),
    setUp: (input) => write('/setup', input),
    revert: (input) => write('/revert', input),
    readSource: async (input) => parseSeoResult(await send('/source', input), parseSeoSourceText),
    saveSource: (input) => write('/source/save', input),
    generated: async (input) => parseGeneratedReply(await send('/generated', input)),
    // Hosted Studio builds nothing and runs no preview of the site, and has no Files panel to open source in.
    build: undefined,
    cancelBuild: undefined,
    preview: undefined,
    openFile: undefined,
    openCode: undefined,
    // Hosted Studio lists the Sitemap screen beside this one, and has no Site screen.
    openSitemapSettings: () => requestSettingsSection('sitemap'),
    openRobotsSettings: () => requestSettingsSection('robots'),
    openSiteSettings: undefined,
    // Another panel's save, or coming back to the window, reads the project again.
    watch: (changed) => {
      const stop = onWindowReturn(changed);
      window.addEventListener(CHANGED_EVENT, changed);
      return () => {
        stop();
        window.removeEventListener(CHANGED_EVENT, changed);
      };
    },
  };
}
