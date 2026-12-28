// A live rule preview of a rule the page does not have yet (liveRules.ts, op `set` with `create`).
//
// The first edit of an element often has no declaration to change: its class has no rule, the open
// breakpoint has none for it, the page has no `<style>` at all, or the picked selector is one member
// of a grouped rule the save will split. Only an existing rule could be previewed, so the canvas stood
// still for the whole drag and moved once the save had rendered. The panel now says where the save will
// put the rule, and the frame (electron/preload/frameCreatedRules.ts) puts the same rule there: same
// selector, same scope, same at-rules, same place. It is a rule and not an inline style because the
// cascade must answer as it will for the saved page: a new rule that loses to a stronger one shows no
// change now, exactly as it will show none later.

import { assert } from '../core/assert';
import { PLATFORM_LIMITS } from '../core/limits';

export interface LiveRuleCreation {
  /** Which `<style>` of the source file takes the rule, by position; `new` when the save adds a tag. A stylesheet file is its own block 0. */
  readonly block: number | 'new';
  /** Whether that block's selectors are compiled with Astro's scope. */
  readonly compiled: 'scoped' | 'global';
  /**
   * `selector`: the elements the rule names carry what it names. `element`: the save also puts the rule's
   * class on the selected element, so until then the element is found by its path, at a class's weight.
   */
  readonly subject: 'selector' | 'element';
  /** The selected node's rendered path (the frame's `data-avb-p` tags). */
  readonly path: string;
  /** The grouped rule the save splits the selector out of; the new rule goes right after it. */
  readonly after?: string | undefined;
}

const PATH = /^[^\s"\\]+$/;
const SELECTOR = /^[^{};]+$/;

/** A creation from a message, or undefined when it is malformed. */
export function parseLiveRuleCreation(input: unknown): LiveRuleCreation | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const block = 'block' in input ? blockOf(input.block) : undefined;
  const compiled = 'compiled' in input ? input.compiled : undefined;
  const subject = 'subject' in input ? input.subject : undefined;
  const path = 'path' in input ? boundedText(input.path, PATH) : undefined;
  if (block === undefined || path === undefined) {
    return undefined;
  }
  if (compiled !== 'scoped' && compiled !== 'global') {
    return undefined;
  }
  if (subject !== 'selector' && subject !== 'element') {
    return undefined;
  }
  if (!('after' in input) || input.after === undefined) {
    return { block, compiled, subject, path };
  }
  const after = boundedText(input.after, SELECTOR);
  return after === undefined ? undefined : { block, compiled, subject, path, after };
}

function blockOf(input: unknown): number | 'new' | undefined {
  if (input === 'new') {
    return input;
  }
  if (typeof input !== 'number') {
    return undefined;
  }
  return Number.isSafeInteger(input) && input >= 0 ? input : undefined;
}

function boundedText(input: unknown, shape: RegExp): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  if (input.length > PLATFORM_LIMITS.stringUnitsMax) {
    return undefined;
  }
  return shape.test(input) ? input : undefined;
}

/** What scoping adds to a selector's compounds: `subject` to the last of each member, `other` to the ones before it. */
export interface ScopeText {
  readonly subject: string;
  readonly other: string;
}

/**
 * `selector` as Astro compiles it in a scoped block: `scope` added to every compound, before its first
 * pseudo-class or pseudo-element; `:global(…)` unwrapped and left alone; `html`, `body` and `:root`,
 * which Astro never scopes, left alone.
 */
export function scopedSelector(selector: string, scope: ScopeText): string {
  const parts = splitCompounds(selector);
  const text = parts
    .map((part, index) => {
      if (part.kind === 'separator') {
        return part.text;
      }
      const next = parts.slice(index + 1).find((later) => later.kind === 'compound' || later.text.includes(','));
      return scopedCompound(part.text, next?.kind === 'compound' ? scope.other : scope.subject);
    })
    .join('');
  assert(!text.includes(':global('), 'scopedSelector: :global is unwrapped');
  return text;
}

type SelectorPart = { readonly kind: 'compound' | 'separator'; readonly text: string };

// The selector cut at its top-level combinators and commas. One pass over its characters.
function splitCompounds(selector: string): readonly SelectorPart[] {
  const parts: SelectorPart[] = [];
  let start = 0;
  let kind: SelectorPart['kind'] = 'compound';
  const close = (end: number): void => {
    if (end > start) {
      parts.push({ kind, text: selector.slice(start, end) });
    }
    start = end;
  };
  for (const { at, character, depth } of topLevel(selector)) {
    const here = depth === 0 && /[\s>+~,]/.test(character) ? 'separator' : 'compound';
    if (here !== kind) {
      close(at);
      kind = here;
    }
  }
  close(selector.length);
  assert(parts.map((part) => part.text).join('') === selector, 'splitCompounds: nothing is lost');
  return parts;
}

// Every unescaped, unquoted character with how many brackets are open around it (its own bracket counted).
function topLevel(selector: string): readonly { readonly at: number; readonly character: string; readonly depth: number }[] {
  const characters: { at: number; character: string; depth: number }[] = [];
  let depth = 0;
  let quote = '';
  for (let at = 0; at < selector.length; at += 1) {
    const character = selector.charAt(at);
    if (character === '\\') {
      characters.push({ at, character, depth });
      at += 1; // The escaped character is part of a name, whatever it is.
      continue;
    }
    if (quote !== '') {
      quote = character === quote ? '' : quote;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '(' || character === '[') {
      depth += 1;
    }
    characters.push({ at, character, depth });
    if (character === ')' || character === ']') {
      depth = Math.max(0, depth - 1);
    }
  }
  return characters;
}

const GLOBAL_OPEN = ':global(';

function scopedCompound(compound: string, scope: string): string {
  const characters = topLevel(compound);
  const pseudo = characters.find((entry) => entry.depth === 0 && entry.character === ':')?.at ?? compound.length;
  const base = compound.slice(0, pseudo);
  const tail = compound.slice(pseudo).replace(/:global\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, '$1');
  if (base === '' && compound.startsWith(GLOBAL_OPEN)) {
    return tail;
  }
  if (/^(?:html|body)(?![\w-])/i.test(base) || (base === '' && /^:root(?![\w-])/i.test(compound))) {
    return base + tail;
  }
  return (base === '*' ? '' : base) + scope + tail;
}
