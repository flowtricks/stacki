// The disable comments a run's files hold for its tool (docs/lint-audits.md, "Silencing"), read beside each ESLint,
// Oxlint and Stylelint run so the panel's Silenced list follows the files as they are: comments Stacki wrote and
// comments a person or an AI wrote by hand alike. A project run reads every file of the tool's kinds in the project,
// skipping the generated folders the tools skip (lintGenerated.ts) and hidden folders; a file run reads that file.
// The walk visits each folder once (symbolic links are not followed), so its bound is the project's own size.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LintRunScope, LintSilence, LintSilenceTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { lintGeneratedFile } from '../../../shared/properties/lintAudits/lintGenerated';
import { silencesIn } from '../../../shared/properties/lintAudits/lintSilences';

const SCRIPT_KINDS = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx', '.astro'] as const;

/** The files each tool reads disable comments in. */
const TOOL_EXTENSIONS: Readonly<Record<LintSilenceTool, ReadonlySet<string>>> = {
  eslint: new Set(SCRIPT_KINDS),
  oxlint: new Set(SCRIPT_KINDS),
  stylelint: new Set(['.css', '.scss', '.less', '.pcss', '.postcss', '.astro']),
};

/** Every silence of `tool` in the files `scope` names, in file order. A file that cannot be read is passed over. */
export async function scanSilences(root: string, tool: LintSilenceTool, scope: LintRunScope): Promise<readonly LintSilence[]> {
  const files = scope.kind === 'file' ? [scope.file] : projectFiles(root, TOOL_EXTENSIONS[tool]);
  const silences: LintSilence[] = [];
  for (const file of files) {
    if (!TOOL_EXTENSIONS[tool].has(path.posix.extname(file).toLowerCase())) {
      continue;
    }
    let text: string;
    try {
      text = await fs.promises.readFile(path.join(root, file), 'utf8');
    } catch {
      continue;
    }
    if (text.includes(`${tool}-disable`)) {
      silences.push(...silencesIn(text, file, tool));
    }
  }
  return silences;
}

/** The project's files with one of `extensions`, project-relative and `/`-separated, sorted. */
function projectFiles(root: string, extensions: ReadonlySet<string>): readonly string[] {
  const found: string[] = [];
  const pending: string[] = [''];
  // Each pass takes one folder off the list and adds only its subfolders, so every folder is visited once.
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const relative = folder === '' ? entry.name : `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && entry.name !== 'node_modules' && !lintGeneratedFile(`${relative}/`)) {
          pending.push(relative);
        }
      } else if (entry.isFile() && extensions.has(path.posix.extname(entry.name).toLowerCase())) {
        found.push(relative);
      }
    }
  }
  return found.sort();
}
