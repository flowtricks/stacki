// Preserve strings and URLs while replacing the CSS dimensions that follow the
// viewport's height: vh and vb (block, in horizontal writing), and vmin and
// vmax, which read it too. Each takes the small, large and dynamic prefixes.
// The variable is set before any rewrite; omitting a vh fallback makes repeat
// passes idempotent, including inline styles updated by preview morphs.
const LITERALS = '"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|url\\([^)]*\\)';
const DIMENSION = '(?<![\\w-])([-+]?(?:\\d*\\.)?\\d+(?:e[-+]?\\d+)?)(?:s|l|d)?v(h|b|min|max)\\b';
const VIEWPORT_UNITS = new RegExp(`(${LITERALS})|${DIMENSION}`, 'gi');

export function freezeViewportValue(value: string): string {
  return value.replace(VIEWPORT_UNITS, (match: string, literal: string | undefined, amount: string | undefined, unit: string | undefined): string => {
    if (literal !== undefined || amount === undefined || unit === undefined) {
      return match;
    }
    return `calc(${amount} * ${frozenUnit(unit.toLowerCase())})`;
  });
}

// The frame's width is the breakpoint's own, so `1vw` stays live.
function frozenUnit(unit: string): string {
  if (unit === 'min') {
    return 'min(1vw, var(--avb-vh))';
  }
  if (unit === 'max') {
    return 'max(1vw, var(--avb-vh))';
  }
  return 'var(--avb-vh)';
}

// A declaration block's `name: value` entries: split at the semicolons outside
// strings and parentheses (a data URL holds its own).
export function splitDeclarations(cssText: string): readonly string[] {
  const declarations: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let index = 0; index < cssText.length; index++) {
    const character = cssText[index];
    if (character === '\\') {
      index += 1;
    } else if (quote !== '') {
      quote = character === quote ? '' : quote;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
    } else if (character === ';' && depth === 0) {
      declarations.push(cssText.slice(start, index).trim());
      start = index + 1;
    }
  }
  declarations.push(cssText.slice(start).trim());
  return declarations.filter((declaration) => declaration !== '');
}

export function parseViewportHeight(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return value > 0 && value <= 30_000 ? value : undefined;
}
