// An environment variable a setting reads (`process.env.SITE_URL`, `import.meta.env.SITE_URL`), looked up in the
// project's .env files the way Vite loads them for the dev server: the mode's local file wins over the local file,
// which wins over the mode's file, which wins over `.env`; the production files are looked at last. Only the line
// that sets the name is read. A name that looks secret never has its value sent anywhere, set or not: the screen
// learns that it is set and in which file, never what it holds.
import { assert } from '../../../shared/core/assert';
import { secretLooking } from '../../../shared/properties/settingTrace/secretNames';
import { type TraceHop, type TraceValue } from '../../../shared/properties/settingTrace/settingTraceContract';
import { SETTING_TRACE_LIMITS } from '../../../shared/properties/settingTrace/settingTraceLimits';
import type { TraceFiles } from './traceModules';

/** Vite's order for the dev server, then the production build's own files. */
export const ENV_FILES = ['.env.development.local', '.env.local', '.env.development', '.env', '.env.production.local', '.env.production'] as const;

const ENV_LINE = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(.*?)[ \t]*$/;

/** The value written after `NAME=` on one line: quoted, or bare up to a ` #` comment. */
export function envLineValue(written: string): string {
  const quote = written[0];
  if ((quote === '"' || quote === "'" || quote === '`') && written.length >= 2) {
    const close = written.indexOf(quote, 1);
    if (close > 0) {
      return written.slice(1, close);
    }
  }
  const comment = written.search(/[ \t]#/);
  return (comment < 0 ? written : written.slice(0, comment)).trim();
}

/** Where `name` is set in one .env text: the 1-based line and the value, or undefined. The last line wins, as dotenv reads it. */
export function envLineOf(text: string, name: string): { readonly line: number; readonly value: string } | undefined {
  assert(name.length > 0, 'An environment variable has a name');
  let found: { line: number; value: string } | undefined;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = ENV_LINE.exec(lines[index] ?? '');
    if (match !== null && match[1] === name) {
      found = { line: index + 1, value: envLineValue(match[2] ?? '') };
    }
  }
  assert(found === undefined || found.line <= lines.length, 'A found line is in the file');
  return found;
}

/** What the trace says about `name`: set or not, where, and its value only when the name does not look secret. */
export function traceEnv(files: TraceFiles, name: string): { readonly hop: TraceHop | undefined; readonly value: TraceValue } {
  assert(/^[A-Za-z_][A-Za-z0-9_]*$/.test(name), 'An environment variable has a plain name');
  assert(ENV_FILES.length <= SETTING_TRACE_LIMITS.envFilesMax, 'The environment files read are bounded');
  const masked = secretLooking(name);
  for (const file of ENV_FILES) {
    const read = files.read(file);
    if (read.kind !== 'text') {
      continue;
    }
    const found = envLineOf(read.text, name);
    if (found === undefined) {
      continue;
    }
    const shown = masked || found.value.length > SETTING_TRACE_LIMITS.valueCharsMax ? undefined : found.value;
    return {
      hop: { kind: 'env', label: name, span: { file, line: found.line, lineLast: found.line } },
      value: { kind: 'env', name, set: true, masked: masked || shown === undefined, value: shown },
    };
  }
  return { hop: undefined, value: { kind: 'env', name, set: false, masked, value: undefined } };
}
