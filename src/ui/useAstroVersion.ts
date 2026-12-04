// The Astro version a project has installed, read from its own `node_modules/astro/package.json`, which decides the
// `<Image />` settings the image popover offers (astroImageSettings.ts).
import { useEffect, useState } from 'react';
import { readProjectAsset } from '../ipc/appBridge';

// Read once per project.
const versions = new Map<string, Promise<string | undefined>>();

/** The project's installed Astro version; undefined until it is read, and when it cannot be. */
export function useAstroVersion(projectPath: string | undefined): string | undefined {
  const [version, setVersion] = useState<string>();
  useEffect(() => {
    if (projectPath === undefined || projectPath === '') {
      return undefined;
    }
    let live = true;
    let read = versions.get(projectPath);
    if (read === undefined) {
      read = readProjectAsset(projectPath, 'node_modules/astro/package.json').then(parseVersion, () => undefined);
      versions.set(projectPath, read);
    }
    void read.then((found) => {
      if (live) {
        setVersion(found);
      }
    });
    return () => {
      live = false;
    };
  }, [projectPath]);
  return version;
}

function parseVersion(text: string): string | undefined {
  let input: unknown;
  try {
    const parsed: unknown = JSON.parse(text);
    input = parsed;
  } catch {
    return undefined;
  }
  if (typeof input !== 'object' || input === null || !('version' in input)) {
    return undefined;
  }
  const { version } = input;
  return typeof version === 'string' && /^\d+\.\d+/.test(version) && version.length < 64 ? version : undefined;
}
