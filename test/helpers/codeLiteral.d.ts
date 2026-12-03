// What a TypeScript suite uses of the source-text escaping helpers (codeLiteral.js).
export function escapeRegExp(text: string): string;
export function jsLiteral(value: unknown): string;
export function removeAll(markup: string, pattern: RegExp): string;
export function stripTags(markup: string): string;
export function markupText(markup: string): string;
