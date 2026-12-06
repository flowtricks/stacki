// Which project instruction files each agent reads, and how Stacki points Gemini CLI at AGENTS.md.
//
// Claude Code reads CLAUDE.md (a project's CLAUDE.md usually says `@AGENTS.md`), Codex reads AGENTS.md, Antigravity
// CLI reads both AGENTS.md and GEMINI.md (https://antigravity.google/docs/cli/gcli-migration/), and OpenCode reads
// AGENTS.md, falling back to CLAUDE.md (https://opencode.ai/docs/instructions/): none of them needs a file from
// Stacki. Gemini CLI reads only GEMINI.md unless its `context.fileName` setting names more
// (docs/reference/configuration.md, v0.72.0), so a project that keeps its rules in AGENTS.md would reach every agent
// but Gemini.
//
// How it is mapped without writing into the person's project or their own settings: Gemini CLI reads a "system
// defaults" file, the lowest layer of its settings (below the person's user and project settings), from the path
// in GEMINI_CLI_SYSTEM_DEFAULTS_PATH. Stacki keeps one such file in its own data folder that says
// `context.fileName: ["AGENTS.md", "GEMINI.md"]` and names it for the Gemini processes it starts. A `context.fileName`
// the person set in their own settings still wins, and a GEMINI_CLI_SYSTEM_DEFAULTS_PATH they set is left alone.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { AgentId } from '../../../shared/properties/ai/agentIds';

/** The variable Gemini CLI reads its system defaults file's path from. */
export const GEMINI_DEFAULTS_VARIABLE = 'GEMINI_CLI_SYSTEM_DEFAULTS_PATH';

/** The instruction files Gemini is told to read, in the order it loads them. */
export const GEMINI_CONTEXT_FILES: readonly string[] = ['AGENTS.md', 'GEMINI.md'];

/** The system defaults file's text: only the context files, so nothing else of Gemini's behaviour changes. */
export function geminiDefaultsText(): string {
  const text = `${JSON.stringify({ context: { fileName: GEMINI_CONTEXT_FILES } }, undefined, 2)}\n`;
  assert(text.includes('AGENTS.md'), 'geminiDefaultsText: names AGENTS.md');
  return text;
}

/** Where Stacki keeps Gemini's system defaults file: beside the installed adapters, in its own data folder. */
export function geminiDefaultsPath(userData: string): string {
  assert(path.isAbsolute(userData), 'geminiDefaultsPath: userData is absolute');
  return path.join(userData, 'agents', 'gemini-system-defaults.json');
}

/** How the defaults file reaches the disk; tests give a fake one. */
export interface DefaultsWriter {
  readonly read: (file: string) => string | undefined;
  readonly write: (file: string, text: string) => void;
}

export const realDefaultsWriter: DefaultsWriter = {
  read: (file) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  },
  write: (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
  },
};

/**
 * `environment` for `agent`'s process, with Gemini pointed at the defaults file (written when it is missing or
 * differs). Any other agent, and a Gemini whose person set the variable, get `environment` unchanged. A file that
 * cannot be written leaves the variable unset: Gemini then reads GEMINI.md alone, as it would on its own.
 */
export function withInstructionFiles(
  agent: AgentId,
  environment: Readonly<Record<string, string | undefined>>,
  userData: string,
  writer: DefaultsWriter = realDefaultsWriter,
): Readonly<Record<string, string | undefined>> {
  if (agent !== 'gemini' || (environment[GEMINI_DEFAULTS_VARIABLE] ?? '') !== '') {
    return environment;
  }
  const file = geminiDefaultsPath(userData);
  const text = geminiDefaultsText();
  try {
    if (writer.read(file) !== text) {
      writer.write(file, text);
    }
  } catch (error: unknown) {
    console.warn('[ai] gemini: the instruction-file defaults were not written:', error);
    return environment;
  }
  return { ...environment, [GEMINI_DEFAULTS_VARIABLE]: file };
}
