// A throwaway Astro project made from a list of files, for the robots.txt and sitemap service tests.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export function seoProject(files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-seo-')));
  for (const [file, text] of Object.entries({ 'package.json': '{ "dependencies": { "astro": "^7" } }\n', ...files })) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return root;
}

export function projectContents(root: string): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      found[path.relative(root, file).split(path.sep).join('/')] = fs.readFileSync(file, 'utf8');
    }
  }
  return found;
}
