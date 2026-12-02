// What the project's astro.config says about how pages are built, read the way Desktop's scan reads it
// (vendor/stacki/electron/project/rendering/renderingConfig.ts): as a syntax tree, never run.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readProjectRendering } from '../../../vendor/stacki/electron/project/rendering/renderingConfig';
import type { ProjectRendering } from '../../../vendor/stacki/shared/properties/pageRendering';
import { ASTRO_CONFIG_FILES } from '../../../vendor/stacki/shared/properties/astroSourceDirectory';
import { MAX_SOURCE } from '../../shared/validation';

export async function readProjectRenderingFrom(root: string): Promise<ProjectRendering> {
  for (const file of ASTRO_CONFIG_FILES) {
    let text: string;
    try {
      text = await readFile(path.join(root, file), 'utf8');
    } catch (error: unknown) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        continue;
      }
      // The first config that exists is the one Astro loads; unreadable, it says nothing plainly.
      return { output: 'code', adapter: 'code' };
    }
    return text.length > MAX_SOURCE ? { output: 'code', adapter: 'code' } : readProjectRendering(text);
  }
  return readProjectRendering(undefined);
}
