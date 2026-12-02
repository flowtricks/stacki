// The generated-result side of the robots.txt and sitemap editors, for both hosts: reading what code makes
// (generatedResult.ts) and, on Desktop, one build at a time into a temporary folder (seoBuild.ts), which the
// person can cancel. Reads change nothing in the project, so they need no permission beyond seeing the editor.
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import type { SeoTarget } from '../../../shared/properties/seo/seoContract';
import { assert } from '../../../shared/core/assert';
import { builtReader, gatherRobots, gatherSitemap } from './generatedFiles';
import { asResult, readGenerated, type GeneratedAccess } from './generatedResult';
import { buildInTemporary, type SeoBuildSeams } from './seoBuild';
import { describeSitemap } from './sitemapState';
import { readSiteModel, servedPath } from './siteModel';

export class SeoGenerated {
  private running: AbortController | undefined = undefined;

  read(root: string, target: SeoTarget, access: GeneratedAccess): Promise<GeneratedReply> {
    return readGenerated(readSiteModel(root), target, access);
  }

  /** Builds into a temporary folder and shows that build's file; one build at a time. */
  async build(root: string, target: SeoTarget, access: GeneratedAccess, seams: SeoBuildSeams | undefined): Promise<GeneratedReply> {
    const model = readSiteModel(root);
    const reply = await readGenerated(model, target, access);
    if (seams === undefined || !reply.buildable) {
      return { ...reply, problem: 'build-failed' };
    }
    if (this.running !== undefined) {
      return { ...reply, problem: 'busy' };
    }
    const controller = new AbortController();
    this.running = controller;
    try {
      const built = await buildInTemporary(model.root, model.outputDirectory, seams, controller.signal);
      if (!built.ok) {
        return { ...reply, problem: built.error };
      }
      try {
        const first = target === 'robots' ? servedPath(model, 'robots.txt') : servedPath(model, describeSitemap(model, undefined).served[0] ?? 'sitemap.xml');
        const read = builtReader({ kind: 'folder', folder: built.value.out }, model.base);
        const gathered = target === 'robots' ? await gatherRobots(first, read) : await gatherSitemap(first, read);
        const result = asResult(gathered, 'built', undefined);
        // A build that made no such file (or not one these parsers read) says so in its own words.
        return { ...reply, result: result ?? reply.result, problem: gathered.kind === 'problem' ? 'not-built' : undefined };
      } finally {
        await built.value.done();
      }
    } finally {
      assert(this.running === controller, 'Only the build that started clears itself');
      this.running = undefined;
    }
  }

  /** Stops the build under way, if any; its reply says it was cancelled. */
  cancel(): void {
    this.running?.abort();
  }
}
