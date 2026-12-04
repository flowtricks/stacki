// How a prop typed `Date` is written and read back: `startsAt={new Date("2025-01-15")}`.
// The date picker edits the words inside the call; any other expression (`post.data.date`,
// `new Date()`) is code the picker does not own, and PropField leaves it to the code field.
// Pure, so every spelling is pinned by a table.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { calendarValue } from '../../ui/dateFieldModel';

// `new Date("2025-01-15")` or with single quotes; the words are a calendar value (dateFieldModel.ts).
const DATE_CALL = /^new\s+Date\s*\(\s*(['"])([^'"\\\n]*)\1\s*\)$/;

/** The calendar words a `new Date("…")` expression holds, or undefined for any other expression. */
export function dateOfExpression(expression: string): string | undefined {
  assert(expression.length <= LIMITS.attrCharsMax, 'dateOfExpression: an attribute value is bounded');
  const match = DATE_CALL.exec(expression.trim());
  const words = match?.[2];
  if (words === undefined) {
    return undefined;
  }
  return calendarValue(words) === undefined ? undefined : words;
}

/** The expression a date picker's words are written as. */
export function dateExpression(words: string): string {
  const trimmed = words.trim();
  assert(trimmed !== '', 'dateExpression: an empty date is no value, not a Date');
  assert(!/['"\\\n]/.test(trimmed), 'dateExpression: calendar words hold no quotes');
  const expression = `new Date(${JSON.stringify(trimmed)})`;
  assert(dateOfExpression(expression) === trimmed || calendarValue(trimmed) === undefined, 'dateExpression: the words read back');
  return expression;
}
