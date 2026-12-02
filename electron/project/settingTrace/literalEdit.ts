// Changes one literal a trace found, and nothing else: the token at the offsets the screen was shown, only while
// the file still holds the same text and that token is still a literal of the same kind. The new token keeps the
// old one's quote character (`'`, `"` or a backtick), escaped as that quote needs; JSON keeps double quotes. The
// result is parsed back and must hold the new value at the same place, with no new syntax errors, or nothing is
// written. Every other byte of the file stays as it was.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { LiteralSite, TraceErrorCode, TraceLiteral } from '../../../shared/properties/settingTrace/settingTraceContract';
import { syntaxErrorsIn } from '../astroConfig/configAst';
import { literalToken } from './traceResolve';
import { parseModule, traceableFile, type TraceModule } from './traceModules';

/** The literal whose token is exactly `start`..`end` in a module, or undefined. */
function literalAt(module: TraceModule, start: number, end: number): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const pending: ts.Node[] = [module.source];
  for (let index = 0; index < pending.length && found === undefined; index += 1) {
    const node = pending[index];
    assert(node !== undefined, 'The walk reads inside its queue');
    if (node.getEnd() < start || node.pos > end) {
      continue;
    }
    if (ts.isExpression(node) && node.getStart(module.source) === start && node.getEnd() === end && literalToken(node) !== undefined) {
      found = node;
      break;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return found;
}

/** A string as a token between `quote`s, in the escapes that quote needs. */
export function quotedAs(value: string, quote: '"' | "'" | '`'): string {
  const json = JSON.stringify(value).slice(1, -1);
  let body: string;
  if (quote === '"') {
    body = json;
  } else if (quote === "'") {
    body = json.replaceAll('\\"', '"').replaceAll("'", "\\'");
  } else {
    body = json.replaceAll('\\"', '"').replaceAll('`', '\\`').replaceAll('${', '\\${');
  }
  return `${quote}${body}${quote}`;
}

/** The token that writes `value` where `original` was: same kind, same quote. */
function tokenFor(original: ts.Expression, written: string, value: TraceLiteral): Result<string, TraceErrorCode> {
  if (ts.isStringLiteral(original) || ts.isNoSubstitutionTemplateLiteral(original)) {
    if (typeof value !== 'string') {
      return err('invalid');
    }
    const quote = written[0];
    assert(quote === '"' || quote === "'" || quote === '`', 'A string token starts with its quote');
    return ok(quotedAs(value, quote));
  }
  if (ts.isNumericLiteral(original)) {
    // A negative number is two tokens; this edit replaces one.
    return typeof value === 'number' && value >= 0 && Number.isFinite(value) ? ok(String(value)) : err('invalid');
  }
  return typeof value === 'boolean' ? ok(String(value)) : err('invalid');
}

/**
 * The file's text with the literal at `site` replaced by `value`. `changed` when the text or the token is not
 * what the screen was shown, `not-literal` when the token is no longer one literal, `invalid` when the value is
 * of another kind or the result would not read back.
 */
export function replacedLiteral(text: string, site: LiteralSite, value: TraceLiteral, digestOf: (text: string) => string): Result<string, TraceErrorCode> {
  if (!traceableFile(site.file)) {
    return err('not-literal');
  }
  if (digestOf(text) !== site.revision || site.end > text.length || text.slice(site.start, site.end) !== site.original) {
    return err('changed');
  }
  const before = parseModule(site.file, text);
  const token = before === undefined ? undefined : literalAt(before, site.start, site.end);
  if (before === undefined || token === undefined) {
    return err('not-literal');
  }
  const replacement = tokenFor(token, site.original, value);
  if (!replacement.ok) {
    return replacement;
  }
  const after = `${text.slice(0, site.start)}${replacement.value}${text.slice(site.end)}`;
  assert(after.startsWith(text.slice(0, site.start)), 'Everything before the token stays');
  assert(after.endsWith(text.slice(site.end)), 'Everything after the token stays');
  const reread = parseModule(site.file, after);
  const written = reread === undefined ? undefined : literalAt(reread, site.start, site.start + replacement.value.length);
  if (reread === undefined || written === undefined || literalToken(written)?.value !== value || (syntaxErrors(reread) && !syntaxErrors(before))) {
    return err('invalid');
  }
  return ok(after);
}

// Whether a script's text has syntax errors; JSON that parsed has none.
function syntaxErrors(module: TraceModule): boolean {
  return module.json === undefined && syntaxErrorsIn(module.text, module.file);
}
