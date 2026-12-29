// The small results several channels share (a symbol read, a resolved path, a text, a plain ok) and their parsers.
// Apart from ipcContract.ts, which joins every channel's payload and result, so a bridge that only parses an answer,
// in Desktop or in Studio, does not carry the whole inventory (ipcResults.ts) with it.
import { count, pathText, record, text } from '../core/boundary';

/** What src:readSymbol / src:resolvePath return — a hand-rolled Result pair. */
export type SymbolReadResult =
  | { readonly ok: true; readonly rel: string; readonly text: string; readonly line: number }
  | { readonly ok: false; readonly reason?: 'not-found' | 'too-large' };

export type ResolvePathResult = { readonly ok: true; readonly rel: string } | { readonly ok: false };

// Built on the bounded boundary parsers, so a result's text, path and line obey
// the same wire limits as every payload.

export function parseSymbolReadResult(input: unknown): SymbolReadResult {
  const value = record(input);
  if (value['ok'] === false) {
    const reason = value['reason'];
    if (reason === undefined) {
      return { ok: false };
    }
    if (reason === 'not-found' || reason === 'too-large') {
      return { ok: false, reason };
    }
    throw new Error(`SymbolReadResult: unknown reason ${JSON.stringify(reason)}`);
  }
  if (value['ok'] !== true) {
    throw new Error('SymbolReadResult.ok: expected boolean');
  }
  return {
    ok: true,
    rel: pathText(value['rel']),
    text: text(value['text']),
    line: count(value['line']),
  };
}

export function parseResolvePathResult(input: unknown): ResolvePathResult {
  const value = record(input);
  if (value['ok'] === false) {
    return { ok: false };
  }
  if (value['ok'] !== true) {
    throw new Error('ResolvePathResult.ok: expected boolean');
  }
  return { ok: true, rel: pathText(value['rel']) };
}

export function parseTextResult(input: unknown): { readonly text: string } {
  return { text: text(record(input)['text']) };
}

export function parseOkResult(input: unknown): { readonly ok: true } {
  if (record(input)['ok'] !== true) {
    throw new Error('OkResult.ok: expected true');
  }
  return { ok: true };
}
