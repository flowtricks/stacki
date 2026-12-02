// Redirect rules other hosting files hold, read only so the Redirects screen can show them beside its own list
// and say they may apply too: vercel.json's `redirects`, netlify.toml's `[[redirects]]` tables and an Apache
// `.htaccess` (`Redirect`, `RedirectMatch`, `RewriteRule … [R=…]`). Each reader is tolerant and bounded: what it
// cannot read it skips, and a file it cannot read at all is reported as unreadable. Nothing here is written.
import { assert } from '../../core/assert';
import { toArray, toRecord } from '../../core/record';
import { REDIRECT_LIMITS } from './redirectLimits';

export interface HostRule {
  readonly from: string;
  readonly to: string;
  readonly status: number | undefined;
}

export interface HostRules {
  readonly rules: readonly HostRule[];
  readonly unreadable: boolean;
}

function clipped(value: string): string {
  return value.length > REDIRECT_LIMITS.addressCharsMax ? value.slice(0, REDIRECT_LIMITS.addressCharsMax) : value;
}

/** vercel.json: `{ "redirects": [{ "source", "destination", "permanent" | "statusCode" }] }`. */
export function vercelRules(text: string): HostRules {
  assert(text.length <= REDIRECT_LIMITS.fileCharsMax, 'A hosting file is read within its bound');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { rules: [], unreadable: true };
  }
  const list = toArray(toRecord(parsed)?.['redirects']);
  if (list === undefined) {
    return { rules: [], unreadable: false };
  }
  const rules = list.slice(0, REDIRECT_LIMITS.rulesMax).flatMap((item): HostRule[] => {
    const entry = toRecord(item);
    const from = entry?.['source'];
    const to = entry?.['destination'];
    if (typeof from !== 'string' || typeof to !== 'string') {
      return [];
    }
    const code = entry?.['statusCode'];
    const permanent = entry?.['permanent'];
    // Vercel's own defaults: permanent is 308, otherwise 307.
    const status = typeof code === 'number' ? code : permanent === false ? 307 : 308;
    return [{ from: clipped(from), to: clipped(to), status }];
  });
  return { rules, unreadable: false };
}

// A TOML string or number value on one line: `from = "/old"`, `status = 301`.
function tomlValue(line: string): { readonly key: string; readonly value: string | number | boolean } | undefined {
  const match = /^\s*([A-Za-z_][\w-]*)\s*=\s*(.+?)\s*(?:#.*)?$/.exec(line);
  const key = match?.[1];
  const raw = match?.[2];
  if (key === undefined || raw === undefined) {
    return undefined;
  }
  const quoted = /^"((?:[^"\\]|\\.)*)"$|^'([^']*)'$/.exec(raw);
  if (quoted !== null) {
    return { key, value: quoted[1] ?? quoted[2] ?? '' };
  }
  if (/^\d+$/.test(raw)) {
    return { key, value: Number(raw) };
  }
  if (raw === 'true' || raw === 'false') {
    return { key, value: raw === 'true' };
  }
  return undefined;
}

/** netlify.toml: each `[[redirects]]` table's `from`, `to` and `status`. */
export function netlifyRules(text: string): HostRules {
  assert(text.length <= REDIRECT_LIMITS.fileCharsMax, 'A hosting file is read within its bound');
  const rules: HostRule[] = [];
  let table: Map<string, string | number | boolean> | undefined;
  const finish = (): void => {
    const from = table?.get('from');
    const to = table?.get('to');
    const status = table?.get('status');
    if (typeof from === 'string' && typeof to === 'string' && rules.length < REDIRECT_LIMITS.rulesMax) {
      rules.push({ from: clipped(from), to: clipped(to), status: typeof status === 'number' ? status : 301 });
    }
    table = undefined;
  };
  for (const line of text.split(/\r?\n/).slice(0, REDIRECT_LIMITS.linesMax)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      finish();
      table = trimmed === '[[redirects]]' ? new Map() : undefined;
      continue;
    }
    const entry = table === undefined ? undefined : tomlValue(line);
    if (entry !== undefined) {
      table?.set(entry.key, entry.value);
    }
  }
  finish();
  return { rules, unreadable: false };
}

/** An Apache `.htaccess`: `Redirect`, `RedirectPermanent`, `RedirectMatch` and `RewriteRule` with an `R` flag. */
export function htaccessRules(text: string): HostRules {
  assert(text.length <= REDIRECT_LIMITS.fileCharsMax, 'A hosting file is read within its bound');
  const rules: HostRule[] = [];
  for (const line of text.split(/\r?\n/).slice(0, REDIRECT_LIMITS.linesMax)) {
    if (rules.length >= REDIRECT_LIMITS.rulesMax) {
      break;
    }
    const tokens = line.trim().split(/\s+/);
    const directive = tokens[0]?.toLowerCase();
    if (directive === 'redirect' || directive === 'redirectmatch') {
      const statusToken = tokens[1] ?? '';
      const named = /^\d{3}$/.test(statusToken) ? Number(statusToken) : statusToken === 'permanent' ? 301 : statusToken === 'temp' ? 302 : undefined;
      const rest = named === undefined && !['seeother', 'gone'].includes(statusToken) ? tokens.slice(1) : tokens.slice(2);
      const [from, to] = rest;
      if (from !== undefined && to !== undefined) {
        rules.push({ from: clipped(from), to: clipped(to), status: named ?? 302 });
      }
    } else if (directive === 'redirectpermanent') {
      const [, from, to] = tokens;
      if (from !== undefined && to !== undefined) {
        rules.push({ from: clipped(from), to: clipped(to), status: 301 });
      }
    } else if (directive === 'rewriterule') {
      const [, from, to, flags] = tokens;
      const redirect = flags === undefined ? undefined : /\bR(?:=(\d{3}))?\b/.exec(flags);
      if (from !== undefined && to !== undefined && redirect !== undefined && redirect !== null) {
        rules.push({ from: clipped(from), to: clipped(to), status: redirect[1] === undefined ? 302 : Number(redirect[1]) });
      }
    }
  }
  return { rules, unreadable: false };
}
