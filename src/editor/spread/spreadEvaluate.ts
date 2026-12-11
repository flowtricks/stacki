// An expression's value, read from its syntax and the names in scope. Nothing
// is run: literals, references, member reads, object and array literals and
// the conditions between them are followed; calls and everything else are
// unknown.

import { assert } from '../../../shared/core/assert';
import { parseExpression, type Js, type JsEntry } from '../loopSyntax';
import { SPREAD_LIMITS, UNKNOWN, either, memberOf, objectValue, primitive, truthiness, type Member, type Value } from './spreadValue';

/** What the names in an expression hold. */
export type NameReader = (name: string) => Value;

interface Walk {
  readonly source: string;
  readonly read: NameReader;
  /** Counts one value read; false once this evaluation's bound is spent. */
  readonly spend: () => boolean;
}

function walkOf(source: string, read: NameReader): Walk {
  // One reading visits each node of its own code once, and a node is at least one character of it.
  let left: number = source.length + 1;
  return {
    source,
    read,
    spend: () => {
      left -= 1;
      return left >= 0;
    },
  };
}

export function evaluateCode(code: string, read: NameReader): Value {
  const parsed = parseExpression(code);
  if (parsed === undefined) {
    return UNKNOWN;
  }
  return evaluate(parsed.expression, walkOf(parsed.source, read), 0);
}

/** A node of already parsed code (a frontmatter declaration's value). */
export function evaluateNode(node: Js, source: string, read: NameReader): Value {
  return evaluate(node, walkOf(source, read), 0);
}

function evaluate(node: Js, walk: Walk, depth: number): Value {
  if (!walk.spend() || depth > SPREAD_LIMITS.depthMax) {
    return UNKNOWN;
  }
  const below = (child: Js): Value => evaluate(child, walk, depth + 1);
  switch (node.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      return primitive(node.value);
    case 'null':
      return primitive(undefined);
    case 'name':
      return node.name === 'undefined' ? primitive(undefined) : walk.read(node.name);
    case 'member': {
      const object = below(node.object);
      if (node.optional && object.kind === 'primitive' && object.value === undefined) {
        return object;
      }
      return memberOf(object, node.property);
    }
    case 'index': {
      const index = below(node.index);
      const key = index.kind === 'primitive' && !index.varies ? index.value : undefined;
      return typeof key === 'string' || typeof key === 'number' ? memberOf(below(node.object), String(key)) : UNKNOWN;
    }
    case 'object':
      return evaluateObject(node.entries, walk, depth);
    case 'array':
      return node.items.length >= SPREAD_LIMITS.entriesMax ? UNKNOWN : { kind: 'array', items: node.items.map(below), complete: true, varies: false };
    case 'conditional': {
      const decided = truthiness(below(node.test));
      if (decided === undefined) {
        return either(below(node.consequent), below(node.alternate));
      }
      return below(decided ? node.consequent : node.alternate);
    }
    case 'binary':
      return evaluateBinary(node, walk, depth);
    case 'unary': {
      const decided = node.operator === '!' ? truthiness(below(node.value)) : undefined;
      return decided === undefined ? UNKNOWN : primitive(!decided);
    }
    case 'call':
    case 'new':
    case 'await':
    case 'function':
    case 'other':
      return UNKNOWN;
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

function evaluateBinary(node: Extract<Js, { readonly kind: 'binary' }>, walk: Walk, depth: number): Value {
  const left = evaluate(node.left, walk, depth + 1);
  const right = (): Value => evaluate(node.right, walk, depth + 1);
  switch (node.operator) {
    case '&&': {
      const decided = truthiness(left);
      if (decided === undefined) {
        return either(primitive(false), right());
      }
      return decided ? right() : left;
    }
    case '||': {
      const decided = truthiness(left);
      if (decided === undefined) {
        return either(left, right());
      }
      return decided ? left : right();
    }
    case '??': {
      if (left.kind === 'unknown') {
        return either(left, right());
      }
      if (left.kind === 'primitive' && left.value === undefined) {
        return right();
      }
      return left;
    }
    case '===':
    case '!==': {
      const other = right();
      if (left.kind !== 'primitive' || other.kind !== 'primitive' || left.varies || other.varies) {
        return UNKNOWN;
      }
      if (left.value === undefined || other.value === undefined) {
        // `null` and `undefined` are read as one, so a strict comparison of either is not decided.
        return UNKNOWN;
      }
      return primitive((left.value === other.value) === (node.operator === '==='));
    }
    default:
      return UNKNOWN;
  }
}

// `{ a: 1, ...base, [key]: 2 }`. A part that may write any key (an unknown
// spread, a computed key, a method) leaves the keys before it present but of
// unknown value, since it may have written over them.
function evaluateObject(entries: readonly JsEntry[], walk: Walk, depth: number): Value {
  const members = new Map<string, Member>();
  let open = entries.length >= SPREAD_LIMITS.entriesMax;
  let varies = false;
  const overshadow = (): void => {
    open = true;
    for (const [key, member] of members) {
      members.set(key, { presence: member.presence, value: UNKNOWN });
    }
  };
  for (const entry of entries) {
    if (entry.key !== undefined) {
      members.delete(entry.key);
      members.set(entry.key, { presence: 'always', value: evaluate(entry.value, walk, depth + 1) });
      continue;
    }
    // The syntax tree gives a spread and a computed key the same keyless entry: only a spread follows `...`.
    if (!walk.source.slice(0, entry.value.from).trimEnd().endsWith('...')) {
      overshadow();
      continue;
    }
    const spread = evaluate(entry.value, walk, depth + 1);
    if (spread.kind === 'unknown') {
      overshadow();
    } else if (spread.kind === 'object') {
      if (spread.open) {
        overshadow();
      }
      varies = varies || spread.varies;
      for (const [key, member] of spread.members) {
        const before = members.get(key);
        if (member.presence === 'always' || before === undefined) {
          members.set(key, member);
        } else {
          members.set(key, { presence: before.presence, value: UNKNOWN });
        }
      }
    }
  }
  assert(members.size <= SPREAD_LIMITS.entriesMax, 'evaluateObject: keys stay bounded');
  return objectValue(members, { open, varies });
}
