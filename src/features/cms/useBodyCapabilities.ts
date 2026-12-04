// What a content entry's body can hold (src/ui/richTextFormat.ts): its format from the entry file's extension, and what
// the project's astro.config adds (Markdoc's `allowHTML`, a heading id plugin, whether the integration is there). The
// config is read once per project and held, so every field of every entry asks it for nothing; until it is read, and
// where it cannot be, the extension is trusted alone, which is what Astro itself goes by when it loads the entry.
import { useEffect, useMemo, useState } from 'react';
import { readText } from '../../ipc/bridge';
import { capabilitiesFor, NO_PROJECT_FACTS, projectFactsFrom, richFormatOf, type RichCapabilities, type RichProjectFacts } from '../../ui/richTextFormat';

/** The names Astro looks for its config under, in its own order. */
const CONFIG_FILES = ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts', 'astro.config.cjs', 'astro.config.cts'] as const;

export const BODY_CAPABILITY_LIMITS = {
  /** The most projects whose facts are held at once; the oldest is read again when it is next asked. */
  projectsMax: 8,
} as const;

const held = new Map<string, Promise<RichProjectFacts>>();

async function readFacts(projectPath: string): Promise<RichProjectFacts> {
  for (const file of CONFIG_FILES) {
    try {
      return projectFactsFrom(await readText(projectPath, file));
    } catch {
      // Not this name: the next one Astro would try.
    }
  }
  return NO_PROJECT_FACTS;
}

function factsOf(projectPath: string): Promise<RichProjectFacts> {
  const known = held.get(projectPath);
  if (known !== undefined) {
    return known;
  }
  if (held.size >= BODY_CAPABILITY_LIMITS.projectsMax) {
    const oldest = held.keys().next().value;
    if (oldest !== undefined) {
      held.delete(oldest);
    }
  }
  const reading = readFacts(projectPath);
  held.set(projectPath, reading);
  return reading;
}

/** The capabilities of a body stored in `file` of the project; plain Markdown where the file is not known. */
export function useBodyCapabilities(projectPath: string, file: string | undefined): RichCapabilities {
  const [facts, setFacts] = useState<RichProjectFacts>(NO_PROJECT_FACTS);
  useEffect(() => {
    let live = true;
    void factsOf(projectPath).then((read) => {
      if (live) {
        setFacts(read);
      }
    });
    return () => {
      live = false;
    };
  }, [projectPath]);
  return useMemo(() => capabilitiesFor((file === undefined ? undefined : richFormatOf(file)) ?? 'md', facts), [file, facts]);
}
